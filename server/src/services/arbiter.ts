import { logger } from '../lib/logger.js';
import { RUNTIME_SERVICES, RUNTIME_SERVICE_IDS, baseUrlOf, type RuntimeServiceId } from './serviceCatalog.js';

/**
 * 资源仲裁：同一时刻只让**一个模型**留在本系统里，其余全部卸载并归还显存。
 *
 * ============================================================
 * 作用域的硬边界（这是本文件存在的第一前提）
 * ============================================================
 * 本系统 = 本项目自己拉起的六个 Python 服务：
 *   - GPT-SoVITS 本地服务（`config.sovits.baseUrl`，默认 127.0.0.1:9881）
 *   - 网易模块服务（`config.netease.baseUrl`，默认 127.0.0.1:9882）
 *   - IndexTTS 服务（`config.indextts.baseUrl`，默认 127.0.0.1:9883）
 *   - Irodori 服务（`config.irodori.baseUrl`，默认 127.0.0.1:9884）
 *   - GPT-SoVITS v5 服务（`config.gsv5.baseUrl`，默认 127.0.0.1:9885）
 *   - CosyVoice3 服务（`config.cosyvoice.baseUrl`，默认 127.0.0.1:9886）
 * 仲裁器**只向这几个地址发请求**，而且发之前会校验目标是回环地址（见 `assertOwnService`）。
 * 它不扫描进程、不 taskkill 任何 PID、不认识也不触碰电脑上其它任何程序 ——
 * 浏览器、安卓模拟器、游戏占的显存一概不管（那部分由界面提示用户自己处理）。
 *
 * ============================================================
 * 为什么需要它
 * ============================================================
 * 两个服务各自都有「引擎互斥」（trainer 的 EngineRegistry、netease 的 engine_lock），
 * 但**跨进程看不见对方**：网易 TTS 常驻 4.9 GB 时，GPT-SoVITS 那边照样认为显存够用，
 * 结果就是两套模型互相挤，任务跑到一半 OOM，或者慢到 RTF 4.88。
 * 网关是唯一同时知道两边的地方，所以仲裁放在这里。
 */

/** 本系统内的引擎标识 → 它属于哪个服务 */
export type FocusEngine =
  | 'netease-tts'
  | 'netease-asr'
  | 'indextts-tts'
  | 'irodori-tts'
  | 'irodori-training'
  | 'gpt-sovits-v5'
  | 'cosyvoice-tts'
  | 'sovits'
  | 'training'
  | 'rvc'
  | 'svc'
  | 'uvr5'
  | 'asr';

type ServiceName = RuntimeServiceId;

const ALL_SERVICES: ServiceName[] = RUNTIME_SERVICE_IDS;

function serviceOf(engine: FocusEngine): ServiceName {
  if (engine === 'netease-tts' || engine === 'netease-asr') return 'netease';
  if (engine === 'indextts-tts') return 'indextts';
  // 合成与训练共用一个 Irodori 服务；训练时它自己会卸掉本服务的推理模型（prepare/train 入队逻辑），
  // 仲裁负责的是「另一端」三个服务
  if (engine === 'irodori-tts' || engine === 'irodori-training') return 'irodori';
  if (engine === 'gpt-sovits-v5') return 'gsv5';
  if (engine === 'cosyvoice-tts') return 'cosyvoice';
  return 'sovits';
}

/**
 * 作用域校验：只允许**回环地址**上的自有服务。
 *
 * 这不是防御性编程的花架子 —— 用户明确要求「绝不触及本系统之外的进程」。
 * 若有人把 `SOVITS_URL` 配成了局域网里另一台机器，仲裁器会在启动阶段就拒绝，
 * 而不是去卸载一台陌生机器上的模型。
 */
function assertOwnService(service: ServiceName): string {
  const base = baseUrlOf(service);
  let host = '';
  try {
    host = new URL(base).hostname;
  } catch {
    throw new Error(`服务地址不合法：${base}`);
  }
  const loopback = host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1';
  if (!loopback) {
    throw new Error(
      `拒绝仲裁：${service} 服务地址 ${base} 不是本机回环地址。资源仲裁只作用于本项目自己拉起的服务。`,
    );
  }
  return base;
}

export interface FocusReport {
  engine: FocusEngine;
  service: ServiceName;
  /** 实际被卸载的服务（另一端） */
  released: string[];
  /** 卸载失败的项及原因（不抛出，交给调用方决定） */
  failed: { target: string; reason: string }[];
  /** 服务端是否可达 */
  targetReachable: boolean;
}

async function callRelease(base: string, path: string, timeoutMs = 30_000): Promise<void> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const response = await fetch(`${base}${path}`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    // 404 = 该服务没这个端点（例如 netease 没开 ASR），不算失败
    if (!response.ok && response.status !== 404) {
      const text = (await response.text()).slice(0, 200);
      throw new Error(`HTTP ${response.status} ${text}`);
    }
  } catch (error) {
    if (timedOut) {
      throw new Error(`ARBITER_TIMEOUT: 卸载超时（${timeoutMs}ms）`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** 卸载某个自有服务上的全部模型 */
async function releaseService(service: ServiceName): Promise<{ released: string[]; failed: FocusReport['failed'] }> {
  const base = assertOwnService(service);
  const released: string[] = [];
  const failed: FocusReport['failed'] = [];

  for (const path of RUNTIME_SERVICES[service].releasePaths) {
    try {
      await callRelease(base, path);
      released.push(`${service}${path}`);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      // 只有真正连不上才视为「服务未运行」；超时（ARBITER_TIMEOUT）必须如实记入 failed
      if (/fetch failed|ECONNREFUSED|EHOSTUNREACH/i.test(reason)) {
        logger.debug('仲裁：服务未运行，无需卸载', { service, path });
        continue;
      }
      logger.warn('仲裁：卸载失败', { service, path, reason });
      failed.push({ target: `${service}${path}`, reason });
    }
  }
  return { released, failed };
}

interface FocusHold {
  engine: FocusEngine;
  service: ServiceName;
  /** 持有到什么时候（毫秒时间戳） */
  until: number;
  timer: NodeJS.Timeout | null;
}

const HEARTBEAT_MS = 15_000;

class ResourceArbiter {
  private hold: FocusHold | null = null;
  private generation = 0;
  private opQueue: Promise<unknown> = Promise.resolve();

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.opQueue.then(task, task);
    this.opQueue = next.catch(() => undefined);
    return next;
  }

  /**
   * 把资源集中给某个引擎：卸载**另一端**服务上的全部模型，
   * 并在持有期内周期性复检（防止对面又被别的请求拉起来）。
   */
  focus(engine: FocusEngine, holdSeconds = 600): Promise<FocusReport> {
    return this.enqueue(async () => {
      // 先作废上一代心跳，杜绝新 focus 执行期间被旧心跳误卸载
      this.disarm();
      const service = serviceOf(engine);
      const others = ALL_SERVICES.filter((s) => s !== service);

      const released: string[] = [];
      const failed: FocusReport['failed'] = [];
      for (const other of others) {
        const result = await releaseService(other);
        released.push(...result.released);
        failed.push(...result.failed);
      }

      // 目标服务内部也要排他：网易的 TTS / ASR 二选一
      if (service === 'netease') {
        const inner = engine === 'netease-tts' ? '/v1/r2t2/unload' : '/v1/confucius/unload';
        try {
          await callRelease(assertOwnService('netease'), inner);
          released.push(`netease${inner}`);
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          if (!/fetch failed|ECONNREFUSED|EHOSTUNREACH/i.test(reason)) {
            failed.push({ target: `netease${inner}`, reason });
          }
        }
      }

      const targetReachable = await this.ping(assertOwnService(service));

      this.arm(engine, service, holdSeconds);

      logger.info('资源仲裁：已把资源集中给单一模型', {
        engine,
        service,
        released,
        holdSeconds,
      });

      return { engine, service, released, failed, targetReachable };
    });
  }

  /** 全停：所有自有服务的模型都卸掉（不留任何常驻） */
  releaseAll(): Promise<FocusReport> {
    return this.enqueue(async () => {
      this.disarm();
      const released: string[] = [];
      const failed: FocusReport['failed'] = [];
      for (const service of ALL_SERVICES) {
        const result = await releaseService(service);
        released.push(...result.released);
        failed.push(...result.failed);
      }
      logger.info('资源仲裁：已释放本系统内全部常驻模型', { released });
      return { engine: 'sovits', service: 'sovits', released, failed, targetReachable: false };
    });
  }

  status(): { engine: FocusEngine | null; service: ServiceName | null; remainSec: number } {
    if (!this.hold) return { engine: null, service: null, remainSec: 0 };
    return {
      engine: this.hold.engine,
      service: this.hold.service,
      remainSec: Math.max(0, Math.round((this.hold.until - Date.now()) / 1000)),
    };
  }

  // ------------------------------------------------------------------ 内部

  private arm(engine: FocusEngine, service: ServiceName, holdSeconds: number): void {
    this.disarm();
    if (holdSeconds <= 0) return;
    const myGen = this.generation;
    const until = Date.now() + holdSeconds * 1000;
    // 心跳：持有期内反复确认另一端没被重新拉起来；代际变化立即停手，避免反杀新目标
    const timer = setInterval(() => {
      if (myGen !== this.generation || Date.now() > until) {
        if (myGen === this.generation) this.disarm();
        return;
      }
      const others = ALL_SERVICES.filter((s) => s !== service);
      void (async () => {
        for (const other of others) {
          if (myGen !== this.generation) return;
          await releaseService(other).catch(() => undefined);
        }
      })();
    }, HEARTBEAT_MS);
    timer.unref?.();
    this.hold = { engine, service, until, timer };
  }

  private disarm(): void {
    this.generation += 1;
    if (!this.hold) return;
    if (this.hold.timer) clearInterval(this.hold.timer);
    this.hold = null;
  }

  private async ping(base: string): Promise<boolean> {
    try {
      const response = await fetch(`${base}/health`, { signal: AbortSignal.timeout(3_000) });
      return response.ok;
    } catch {
      return false;
    }
  }
}

export const resourceArbiter = new ResourceArbiter();
