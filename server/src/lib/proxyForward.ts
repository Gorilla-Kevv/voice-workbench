/**
 * 共享 HTTP 反向代理转发器（node:http + pipe）。
 *
 * 统一处理：
 * - RFC 7230 逐跳首部过滤（请求头重写 host，响应头绝不写回上游 host）；
 * - 完整的 error / timeout / aborted / close 监听（防止上游发完响应头后断流打崩 Node 进程）；
 * - 客户端提前断开时主动销毁上游请求，避免长推理浪费显存。
 */

import http from 'node:http';
import type { Request, Response } from 'express';
import { Router } from 'express';
import { logger } from './logger.js';

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

export function filterRequestHeaders(
  headers: http.IncomingHttpHeaders,
  targetHost: string,
): http.OutgoingHttpHeaders {
  const result: http.OutgoingHttpHeaders = {};
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    if (HOP_BY_HOP.has(key.toLowerCase())) continue;
    result[key] = value;
  }
  result.host = targetHost;
  return result;
}

export function filterResponseHeaders(headers: http.IncomingHttpHeaders): http.OutgoingHttpHeaders {
  const result: http.OutgoingHttpHeaders = {};
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower) || lower === 'host') continue;
    result[key] = value;
  }
  return result;
}

export interface ForwardOptions {
  baseUrl: string;
  label: string;
  timeoutMs?: number;
  onReachable?: () => void;
  onUnreachable?: (message: string) => void;
  onUnavailable: (res: Response, detail: string) => void;
}

export function forwardHttpRequest(req: Request, res: Response, opts: ForwardOptions): void {
  let target: URL;
  try {
    target = new URL(opts.baseUrl);
  } catch {
    opts.onUnavailable(res, `服务地址不合法：${opts.baseUrl}`);
    return;
  }

  // 挂载点已被 Express 剥离，req.url 就是 Python 侧的路径（含查询串）
  const reqPath = req.url && req.url !== '' ? req.url : '/';
  const timeoutMs = opts.timeoutMs ?? 0;

  const proxyReq = http.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || (target.protocol === 'https:' ? 443 : 80),
      method: req.method,
      path: reqPath,
      headers: filterRequestHeaders(req.headers, target.host),
      ...(timeoutMs > 0 ? { timeout: timeoutMs } : {}),
    },
    (proxyRes) => {
      opts.onReachable?.();
      proxyRes.on('error', (error: Error) => {
        logger.warn(`${opts.label}上游响应流中断`, { path: reqPath, message: error.message });
        if (!res.headersSent) {
          opts.onUnavailable(res, error.message);
        } else if (!res.destroyed) {
          res.destroy();
        }
      });

      if (!res.headersSent) {
        res.writeHead(proxyRes.statusCode ?? 502, filterResponseHeaders(proxyRes.headers));
      }
      proxyRes.pipe(res);
    },
  );

  if (timeoutMs > 0) {
    proxyReq.on('timeout', () => {
      proxyReq.destroy(new Error(`上游请求超时（${timeoutMs}ms）`));
    });
  }

  proxyReq.on('error', (error: Error) => {
    opts.onUnreachable?.(error.message);
    logger.warn(`${opts.label}代理失败`, { path: reqPath, message: error.message });
    if (!res.headersSent) {
      opts.onUnavailable(res, error.message);
    } else if (!res.destroyed) {
      res.destroy();
    }
  });

  req.on('error', (error: Error) => {
    logger.warn(`${opts.label}客户端请求流中断`, { path: reqPath, message: error.message });
    if (!proxyReq.destroyed) proxyReq.destroy(error);
  });

  req.on('aborted', () => {
    if (!proxyReq.destroyed) proxyReq.destroy();
  });

  res.on('close', () => {
    if (!res.writableEnded && !proxyReq.destroyed) proxyReq.destroy();
  });

  res.on('error', () => {
    if (!proxyReq.destroyed) proxyReq.destroy();
  });

  req.pipe(proxyReq);
}

export interface SatelliteProxySpec {
  /** 503 结构化错误码 */
  code: string;
  /** 错误消息前缀与日志标签，如「网易模块本地服务」「CosyVoice3 本地服务」 */
  serviceName: string;
  /** 代理日志短标签 */
  label: string;
  /** 不可用时的启动引导文案 */
  hint: string;
  /** 实时读取上游基地址（支持测试/动态 env） */
  getBaseUrl: () => string;
  /** 代理超时（毫秒），0 = 不超时 */
  getTimeoutMs: () => number;
  /** 设置页开关状态 */
  isEnabled: () => boolean;
}

export interface SatelliteProxyHandle {
  router: Router;
  summary: () => Promise<Record<string, unknown>>;
}

/**
 * 构建按需卫星 Python 运行时的透明反向代理 + 5 秒缓存探活汇总。
 * 统一收敛 netease / indextts / irodori / gsv5 / cosyvoice 五份重复实现。
 */
export function createSatelliteProxy(spec: SatelliteProxySpec): SatelliteProxyHandle {
  const router = Router();
  let cached = { reachable: false, checkedAt: 0, lastError: '' as string };

  const markReachable = (): void => {
    cached = { reachable: true, checkedAt: Date.now(), lastError: '' };
  };

  const markUnreachable = (message: string): void => {
    cached = { reachable: false, checkedAt: Date.now(), lastError: message };
  };

  const unavailable = (res: Response, detail: string): void => {
    res.status(503).json({
      ok: false,
      error: {
        code: spec.code,
        message: `${spec.serviceName}不可用：${detail}`,
        retryable: true,
        hint: spec.hint,
        details: {
          baseUrl: spec.getBaseUrl(),
        },
      },
    });
  };

  router.use((req: Request, res: Response) => {
    forwardHttpRequest(req, res, {
      baseUrl: spec.getBaseUrl(),
      label: spec.label,
      timeoutMs: spec.getTimeoutMs(),
      onReachable: markReachable,
      onUnreachable: markUnreachable,
      onUnavailable: unavailable,
    });
  });

  const probeReachable = (): Promise<boolean> =>
    new Promise((resolve) => {
      let target: URL;
      try {
        target = new URL(spec.getBaseUrl());
      } catch {
        resolve(false);
        return;
      }
      const req = http.request(
        {
          protocol: target.protocol,
          hostname: target.hostname,
          port: target.port || (target.protocol === 'https:' ? 443 : 80),
          path: '/health',
          method: 'GET',
          timeout: 800,
        },
        (res) => {
          res.resume();
          resolve(Boolean(res.statusCode && res.statusCode >= 200 && res.statusCode < 400));
        },
      );
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
      req.on('error', () => resolve(false));
      req.end();
    });

  const summary = async (): Promise<Record<string, unknown>> => {
    const fresh = Date.now() - cached.checkedAt < 5_000;
    if (!fresh) {
      const reachable = await probeReachable();
      if (reachable) markReachable();
      else markUnreachable(cached.lastError || '探活无响应');
    }
    return {
      baseUrl: spec.getBaseUrl(),
      reachable: cached.reachable,
      optional: true,
      enabled: spec.isEnabled(),
      lastError: cached.lastError || undefined,
    };
  };

  return { router, summary };
}
