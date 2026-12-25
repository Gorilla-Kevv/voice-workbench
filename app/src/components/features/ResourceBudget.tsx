import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Gauge, HardDrive, Loader2, MonitorDot, RefreshCw, Sparkles } from 'lucide-react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { GpuMonitorWindow } from '@/components/features/GpuMonitorWindow';
import { cn } from '@/lib/utils';
import { localServiceApi, notifyServiceEnabledChanged } from '@/lib/localService';
import { arbiterApi, type FocusEngine } from '@/lib/arbiter';
import { sovitsApi } from '@/lib/sovits';
import {
  RESOURCE_TASK_LABEL,
  estimateTask,
  fetchGpuProcesses,
  fetchResourceSnapshot,
  releaseVram,
  type GpuProcessGroup,
  type ResourceSnapshot,
  type ResourceTask,
} from '@/lib/resources';

/**
 * 资源预估卡：跑之前把「这一发要吃多少、还剩多少」摆在明面上。
 *
 * 三条设计约束：
 * 1. **先给数字再给结论** —— 用户要的是「训练要 6 GB，你现在只有 2 GB」，
 *    而不是一句「资源可能不足」；
 * 2. **建议必须能动手** —— 「释放显存」是真能点的按钮，「降低配置」给具体参数，
 *    不给「请优化配置」这种废话；
 * 3. **拿不到数据就说不知道**（unknown），不编一个乐观结论骗人。
 */

function gb(mb: number | null | undefined): string {
  if (mb == null) return '未知';
  return `${(mb / 1024).toFixed(1)} GB`;
}

/** 这些任务本身就跑在 GPT-SoVITS 服务（:9881）里，不能建议「关掉它」 */
const TRAINER_TASKS: ResourceTask[] = ['sovits', 'batch', 'training', 'rvc', 'svc', 'uvr5', 'asr'];

interface ResourceBudgetProps {
  task: ResourceTask;
  /** 网易引擎是否已加载（决定「释放显存」按钮要不要卸它） */
  neteaseTtsLoaded?: boolean;
  neteaseAsrLoaded?: boolean;
  indexttsLoaded?: boolean;
  /** Irodori 是否已常驻（30-7；它同样是「加载后不再扣需求」的一类） */
  irodoriLoaded?: boolean;
  className?: string;
}

export function ResourceBudget({
  task,
  neteaseTtsLoaded = false,
  neteaseAsrLoaded = false,
  indexttsLoaded = false,
  irodoriLoaded = false,
  className,
}: ResourceBudgetProps) {
  const [snapshot, setSnapshot] = useState<ResourceSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [focusing, setFocusing] = useState(false);
  const [monitorOpen, setMonitorOpen] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const next = await fetchResourceSnapshot();
      if (mounted.current) setSnapshot(next);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /**
   * 引擎加载态一变就重取快照。
   *
   * 为什么必须联动：判定「够不够」要区分「未加载」与「已加载」
   * （已加载时模型自己占的显存已经在账上，不能再扣一次需求 —— 否则会自己把自己
   * 检测成占用者，报出「还差 4.8 GB」这种荒谬结论）。
   * 而这两个状态是父组件异步拿到的：页面挂载时 `engine` 还是 null，预热完成后才变 true。
   * 只在挂载时取一次的话，界面上永远停在「未加载」的旧算式上（2026-10 用户实测）。
   */
  const loadedKey = `${neteaseTtsLoaded}|${neteaseAsrLoaded}|${indexttsLoaded}|${irodoriLoaded}`;
  const firstLoad = useRef(true);
  useEffect(() => {
    if (firstLoad.current) {
      // 挂载时那一次已经由上面的 effect 取了，避免开局打两次请求
      firstLoad.current = false;
      return;
    }
    void refresh();
  }, [loadedKey, refresh]);

  const estimate = useMemo(
    () => (snapshot ? estimateTask(task, snapshot) : null),
    [snapshot, task],
  );
  const usesTrainer = TRAINER_TASKS.includes(task);

  // 不够 / 勉强时才去问「谁在占 GPU」——够用的场景不打扰这条读数
  const [gpuProcs, setGpuProcs] = useState<GpuProcessGroup[]>([]);
  const needProcs = estimate?.verdict === 'insufficient' || estimate?.verdict === 'tight';
  useEffect(() => {
    if (!needProcs) {
      setGpuProcs([]);
      return;
    }
    let cancelled = false;
    void fetchGpuProcesses().then((list) => {
      if (!cancelled) setGpuProcs(list);
    });
    return () => {
      cancelled = true;
    };
  }, [needProcs, snapshot?.fetched_at]);

  const handleFocus = useCallback(async () => {
    setFocusing(true);
    try {
      // GPT-SoVITS / RVC / DDSP-SVC / ASR / UVR5 同属 :9881，网关 arbiter 只能按服务粒度让位；
      // 目标模型还没加载时，必须再把同进程里其它引擎卸掉（典型：GPT-SoVITS 占着 3GB 卡住 RVC）。
      if (usesTrainer && estimate && !estimate.engineLoaded) {
        try {
          await sovitsApi.unloadEngines();
        } catch {
          // 服务不在或本来就没有常驻引擎：不影响下一步
        }
      }
      // 批量走的是 GPT-SoVITS 引擎，仲裁器只认引擎名；
      // irodori-tts / irodori-training 已进两端的 FocusEngine（30-8 接入）
      const focusEngine: FocusEngine = task === 'batch' ? 'sovits' : task;
      const report = await arbiterApi.focus(focusEngine);
      toast.success('已把资源集中给这一个模型', {
        description: `${report.hint}${report.failed.length > 0 ? ` · ${report.failed.length} 项未成功` : ''}`,
      });
      await refresh();
    } catch (error) {
      const requestError = error as Error;
      toast.error('让出资源失败', { description: requestError.message });
    } finally {
      setFocusing(false);
    }
  }, [refresh, task, usesTrainer, estimate]);

  const handleStopSovits = useCallback(async () => {
    setStopping(true);
    try {
      const result = await localServiceApi.toggle(false);
      notifyServiceEnabledChanged();
      toast.success('已关闭 GPT-SoVITS 服务', { description: result.hint });
      await refresh();
    } catch (error) {
      const requestError = error as Error;
      toast.error('关闭失败', { description: requestError.message });
    } finally {
      setStopping(false);
    }
  }, [refresh]);

  const handleRelease = useCallback(async () => {
    setReleasing(true);
    try {
      const done = await releaseVram({
        neteaseTtsLoaded: neteaseTtsLoaded || snapshot?.loaded_engines['netease-tts'] === true,
        neteaseAsrLoaded: neteaseAsrLoaded || snapshot?.loaded_engines['netease-asr'] === true,
        indexttsLoaded: indexttsLoaded || snapshot?.loaded_engines['indextts-tts'] === true,
        irodoriLoaded: irodoriLoaded || snapshot?.loaded_engines['irodori-tts'] === true,
        gsv5Loaded: snapshot?.loaded_engines['gpt-sovits-v5'] === true,
        cosyvoiceLoaded: snapshot?.loaded_engines['cosyvoice-tts'] === true,
      });
      // 同进程的 trainer 引擎也要能释放：RVC/SVC/ASR 与 GPT-SoVITS 共用一个服务，
      // 当前任务对应模型还没加载时，卸掉 GPT-SoVITS 才是真正的“释放常驻显存”。
      if (usesTrainer && estimate && !estimate.engineLoaded) {
        try {
          await sovitsApi.unloadEngines();
          done.push('本地推理引擎已卸载');
        } catch {
          // 服务不在/没有常驻引擎：忽略
        }
      }
      if (done.length > 0) {
        toast.success('已释放显存', { description: done.join(' · ') });
      } else {
        toast.info('没有可释放的常驻引擎', { description: '显存多半是被别的程序占着（浏览器 / 模拟器）。' });
      }
      await refresh();
    } finally {
      setReleasing(false);
    }
  }, [neteaseAsrLoaded, neteaseTtsLoaded, indexttsLoaded, irodoriLoaded, snapshot?.loaded_engines, refresh, usesTrainer, estimate]);

  if (!snapshot && loading) {
    return (
      <div className={cn('flex items-center gap-2 rounded-lg border p-3 text-xs text-muted-foreground', className)}>
        <Loader2 className="size-3.5 animate-spin" />
        正在评估资源占用…
      </div>
    );
  }

  if (!estimate) return null;

  const taskModelLabel =
    task === 'rvc'
      ? 'RVC 变声模型'
      : task === 'svc'
        ? 'DDSP-SVC 模型'
        : task === 'asr'
          ? 'ASR 模型'
          : task === 'training'
            ? '训练模型'
            : 'GPT-SoVITS 推理模型';

  const tone =
    estimate.verdict === 'insufficient'
      ? 'border-destructive/40 bg-destructive/5 text-destructive'
      : estimate.verdict === 'tight'
        ? 'border-amber-500/40 bg-amber-500/5 text-amber-700 dark:text-amber-400'
        : 'border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-400';

  const Icon =
    estimate.verdict === 'insufficient' ? AlertTriangle : estimate.verdict === 'tight' ? Gauge : CheckCircle2;

  return (
    <div className={cn('space-y-2 rounded-lg border p-3 text-xs', className)}>
      {/* 第一行：账本。数字先出来，结论后出来 */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <span className="flex items-center gap-1.5 font-medium">
          <Sparkles className="size-3.5" />
          {RESOURCE_TASK_LABEL[task]}资源预估
        </span>
        <span className="flex items-center gap-1 text-muted-foreground">
          <Gauge className="size-3.5" />
          <span className="font-mono">显存
            需要 {gb(estimate.vram_need_mb)} · 空闲 {gb(estimate.vram_free_mb)}
            {snapshot?.vram_total_mb ? ` / 共 ${gb(snapshot.vram_total_mb)}` : ''}
          </span>
        </span>
        <span className="flex items-center gap-1 text-muted-foreground">
          <HardDrive className="size-3.5" />
          <span className="font-mono">
            内存约 {gb(estimate.ram_need_mb)} · 空闲 {gb(estimate.ram_free_mb)}
          </span>
        </span>
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto h-6 px-1.5 text-[11px]"
          onClick={() => setMonitorOpen(true)}
          title="看谁在占显存，右键可停掉选中的进程"
        >
          <MonitorDot className="size-3" />
          显存监控
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-6 px-1.5 text-[11px]"
          onClick={() => void refresh()}
          disabled={loading}
        >
          {loading ? <Loader2 className="size-3 animate-spin" /> : <RefreshCw className="size-3" />}
          重新评估
        </Button>
      </div>

      {/* 第二行：结论 */}
      <div className={cn('flex items-start gap-2 rounded-md border px-2 py-1.5', tone)}>
        <Icon className="mt-0.5 size-3.5 shrink-0" />
        <div className="min-w-0">
          {estimate.engineLoaded ? (
            // 引擎已在显存里：不再用「空闲 − 需求」判（那会把它自己算成占用者）
            <p className="font-medium">
              模型已常驻显存，可以直接跑
              {estimate.verdict === 'tight' ? '（但余量很少，同时跑别的任务会把它挤掉）' : ''}
            </p>
          ) : estimate.verdict === 'insufficient' ? (
            <p className="font-medium">
              显存不足：还差约 {gb(estimate.gap_mb)}，直接跑大概率中途 OOM
            </p>
          ) : estimate.verdict === 'tight' ? (
            <p className="font-medium">勉强够用：余量不到 1 GB，跑长任务可能被挤到很慢或失败</p>
          ) : estimate.verdict === 'unknown' ? (
            <p className="font-medium">拿不到显存读数（服务没起？），无法判断够不够</p>
          ) : (
            <p className="font-medium">资源充足，可以直接跑</p>
          )}

          {estimate.engineLoaded ? (
            <p className="mt-0.5 opacity-80">
              「空闲 {gb(estimate.vram_free_mb)}」里已经扣掉了本模型的常驻占用（约 {gb(estimate.vram_need_mb)}），
              所以不再重复计算需求 —— 这是「已加载」与「未加载」判定的区别。
            </p>
          ) : usesTrainer && snapshot?.sovits_enabled ? (
            <p className="mt-0.5 opacity-80">
              本地推理服务已启动，但{taskModelLabel}尚未加载 —— 「需要 {gb(estimate.vram_need_mb)}」是首次加载门槛，
              不是当前占用；空闲读数来自 nvidia-smi（含桌面程序）。
              {task === 'rvc' || task === 'svc'
                ? ' 要跑这个任务，先点「只跑这一个模型」让 GPT-SoVITS 让出显存。'
                : ''}
            </p>
          ) : snapshot?.vram_source === 'nvidia-smi' && snapshot.vram_free_mb != null && snapshot.vram_total_mb ? (
            <p className="mt-0.5 opacity-80">
              读数来自 nvidia-smi（含其它进程占用）
              {snapshot.active_engine ? ` · 当前本地引擎：${snapshot.active_engine}` : ''}
            </p>
          ) : null}
        </div>
      </div>

      {/* 第三行：能动手的建议（引擎已加载且余量够时不必再劝他「释放显存」） */}
      {estimate.verdict !== 'ok' && !(estimate.engineLoaded && estimate.verdict === 'tight') ? (
        <div className="space-y-1.5">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => void handleFocus()} disabled={focusing}>
              {focusing ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : null}
              只跑这一个模型
            </Button>
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => void handleRelease()} disabled={releasing}>
              {releasing ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : null}
              释放常驻显存
            </Button>
            {/* 只在「任务不跑在这条服务上」时建议关它；批量/训练等本就依赖 :9881，
                关掉等于把自己要用的服务停掉（用户在批量页实测报障） */}
            {snapshot?.sovits_enabled && !usesTrainer ? (
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => void handleStopSovits()}
                disabled={stopping}
              >
                {stopping ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : null}
                关闭 GPT-SoVITS 服务
              </Button>
            ) : null}
            {estimate.suggestions.map((item) => (
              <Badge key={item.kind} variant="secondary" className="h-7 px-2 text-[11px] font-normal">
                {item.label}
              </Badge>
            ))}
          </div>
          <ul className="space-y-1 text-[11px] text-muted-foreground">
            {estimate.suggestions.map((item) => (
              <li key={item.kind}>
                <span className="font-medium text-foreground">{item.label}：</span>
                {item.detail}
              </li>
            ))}
            <li>
              <span className="font-medium text-foreground">释放资源：</span>
              点上面的按钮卸掉网易 / 本地常驻引擎；显存还被别的程序占着的话，
              关掉浏览器硬件加速、安卓模拟器或游戏。
            </li>
            {/* 「关掉占显存的程序」要能说清是谁 —— 直接把 GPU 上的进程列出来 */}
            {gpuProcs.length > 0 ? (
              <li>
                <span className="font-medium text-foreground">当前挂在 GPU 上的进程（{gpuProcs.reduce((n, p) => n + p.count, 0)} 个）：</span>
                {gpuProcs.slice(0, 10).map((p) => `${p.name}${p.count > 1 ? `×${p.count}` : ''}`).join('、')}
                {gpuProcs.length > 10 ? ` 等 ${gpuProcs.length} 类` : ''}
                <span className="opacity-70">（点上方「显存监控」看读数并停掉选中的进程；不认识的先别乱关，本项目自己的 python 服务进程在列属正常）</span>
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}

      <GpuMonitorWindow open={monitorOpen} onOpenChange={setMonitorOpen} />
    </div>
  );
}
