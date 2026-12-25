import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2, Music2, Scissors, Upload, Waves } from 'lucide-react';
import { toast } from 'sonner';
import { RequestError } from '@/lib/errors';
import { ABPlayer } from '@/components/features/ABPlayer';
import { SlimAudioPlayer } from '@/components/features/SlimAudioPlayer';
import { JobPanel } from '@/components/features/JobPanel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { TermTip } from '@/components/features/TermTip';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { ResourceBudget } from '@/components/features/ResourceBudget';
import { SourceNote } from '@/components/features/SourceNote';
import { SovitsServiceNotice } from '@/components/features/SovitsServiceNotice';
import { focusBeforeRun } from '@/lib/arbiter';
import { ResultStack, type ResultStackEntry } from '@/components/features/ResultStack';
import { RunResultCard } from '@/components/features/RunResultCard';
import { TrainResultCard } from '@/components/features/TrainResultCard';
import { useResultStack } from '@/hooks/useResultStack';
import { useSvcTrainHistory } from '@/hooks/useSvcTrainHistory';
import { notifyVcRunChanged } from '@/hooks/useVcRunHistory';
import { dropHighlight, applyFilesToInput, useFileDrop } from '@/hooks/useFileDrop';
import { cn } from '@/lib/utils';
import { pickArtifactUrl, svcApi, uvrApi } from '@/lib/vc';
import { formatBytes, modelsApi, type ModelEntry, type ModelStrayFile } from '@/lib/models';
import type {
  SovitsJob,
  SvcCatalog,
  SvcModel,
  SvcPipelineStatus,
  SvcTrainPayload,
  SvcTrainPlanResponse,
} from '@/types';

/** 一次翻唱的产物组合：多轨 + 当时的歌名与音色，够独立回听 */
interface CoverResultItem {
  tracks: { label: string; url: string }[];
  songName: string;
  model: string;
}

/** 一次分离的结果 */
interface SeparateResultItem {
  vocal: string | null;
  instrumental: string | null;
  cached: boolean;
  elapsed_s: number;
  fileName: string;
}

/** 板块强调色：玫瑰。与语音变声页的靛蓝互为区分 */
const ACCENT_TEXT = 'text-rose-500 dark:text-rose-400';
const ACCENT_SOLID = 'bg-rose-600 text-white hover:bg-rose-600/90 active:scale-[0.98]';

/**
 * 歌声转换页（DDSP-SVC）。
 *
 * 主路径是「翻唱向导」：一首带伴奏的歌进去，新人声 / 伴奏 / 混音三件套出来；
 * UVR5 分离内嵌在向导第一步，且结果按内容指纹缓存 —— 同一首歌换音色重跑时
 * 直接跳过分分离（实测 30 秒 → 0.04 秒），这是整条链路最省时的一环。
 * 「只做分离」与「直接转换」是给进阶用户的旁路，参数与向导共用同一套契约。
 */
export function SingingConversionPage({ onGoSettings }: { onGoSettings?: () => void } = {}) {
  const [catalog, setCatalog] = useState<SvcCatalog | null>(null);
  const [pipeline, setPipeline] = useState<(SvcPipelineStatus & { ok: boolean }) | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** 刷新计数器：音色库的数据源是网关统一注册表，不在 `svcApi.catalog()` 里 */
  const [tick, setTick] = useState(0);

  /**
   * 统一注册表（`/api/models?category=ddsp-svc`）在**页面级**取一次：模型库面板与
   * 翻唱向导的「目标音色」下拉共用同一份 —— 以前只有面板取，下拉还在读引擎目录
   * 接口（认目录名/文件茎、不认改名），两处名字会对不上（票 #9）。
   */
  const [registry, setRegistry] = useState<{ models: ModelEntry[]; strays: ModelStrayFile[] }>({
    models: [],
    strays: [],
  });
  const [registryError, setRegistryError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    modelsApi
      .list('ddsp-svc')
      .then((payload) => {
        if (cancelled) return;
        setRegistry({ models: payload.models, strays: payload.strays ?? [] });
        setRegistryError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setRegistryError((err as RequestError).fullMessage ?? (err as Error).message);
      });
    return () => {
      cancelled = true;
    };
  }, [tick]);

  const refresh = useCallback(() => {
    setTick((n) => n + 1);
    svcApi
      .catalog()
      .then(setCatalog)
      .catch((error: Error) => setLoadError(error.message));
    // 音色库里要标出「当前音色」，所以顺带取一次引擎状态；
    // 这一路失败不该把整页打成错误态，静默即可。
    svcApi.pipeline().then(setPipeline).catch(() => setPipeline(null));
  }, []);

  useEffect(() => {
    // 微任务里再发请求：避免在 effect 体内同步 setState 触发级联渲染（与变声页同一修法）
    void Promise.resolve().then(refresh);
  }, [refresh]);

  // 目录拉取失败**不替换整页**（与 RVC 页同一修法，2026-10 反馈）：
  // 页面结构保持常驻，错误以横幅出现在页内，重试入口在引擎状态条的「刷新」。
  return (
    <div className="space-y-5">
      <SourceNote
        project="DDSP-SVC（歌声转换）+ UVR5（音源分离）"
        location="vendor/ddsp-svc · 整合包 tools/uvr5"
        upstream="翻唱的歌声转换走 DDSP-SVC，第一步的人声 / 伴奏分离走整合包自带的 UVR5 —— 两个上游项目各管一段，本项目只串流程"
      />
      {loadError ? (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardHeader>
            <CardTitle className="text-amber-700 dark:text-amber-400">模型目录暂未取到</CardTitle>
            <CardDescription>{loadError}</CardDescription>
            <Button size="sm" variant="outline" className="mt-2 h-7 w-fit text-xs" onClick={() => void refresh()}>
              重试
            </Button>
          </CardHeader>
        </Card>
      ) : null}
      <SovitsServiceNotice onGoSettings={onGoSettings} />
      <div className="flex items-center gap-2">
        <EngineBadge catalog={catalog} />
      </div>
      {/* 音色库放在向导之前：没有音色就没法翻唱，先让用户把「料」备齐 */}
      <SvcModelLibrary
        catalog={catalog}
        pipeline={pipeline}
        onChanged={refresh}
        entries={registry.models}
        strays={registry.strays}
        listError={registryError}
      />
      <CoverWizard catalog={catalog} entries={registry.models} onChanged={refresh} />
      {/* 运行产物面板与变声页共用同一个组件：用户要求「训练**和运行**之后的产物
          都要在网站全部显示，同时给出本地路径」。翻唱一次产 1~3 轨，
          所以这里按 track 逐条渲染，不会只显示混音而漏掉新人声与伴奏。 */}
      <RunResultCard
        kind="svc_infer"
        title="翻唱结果"
        description="历次翻唱产出的新人声 / 伴奏 / 混音。记录来自本地服务（重启后仍在），可逐轨回听，点路径文字可复制。"
        icon={<Music2 className="size-4" />}
        accentText={ACCENT_TEXT}
        emptyHint="上面跑一次翻唱"
      />
      <SvcTrainCard catalog={catalog} accentSolid={ACCENT_SOLID} onTrained={refresh} />
      <SeparateOnlyCard />
    </div>
  );
}

/**
 * 训练音色（DDSP-SVC）。
 *
 * 与 RVC 的训练卡刻意同构：先预检（数据量 / 片段时长 / 预训练权重 / 步数 / 显存），
 * 通过了才能提交；提交后走 `svc_train` 任务，产物是 `.pt + config.yaml` 一对，
 * 直接进 `models/ddsp-svc/<name>/`，翻唱向导的音色下拉立刻能看到。
 *
 * 三个容易踩的上游约束都在预检里前置了：
 *   * `data.duration` 必须小于最短片段（否则上游以难懂的方式炸）；
 *   * 上游只在 interval 整数倍存档（小数据集会「跑完什么都没有」）—— 后端选了
 *     能整除总步数的间隔，并在训练结束时补存最终权重；
 *   * CPU 模式是零显存排障通道，但很慢，不承诺可用时间。
 */
function SvcTrainCard({
  catalog,
  accentSolid,
  onTrained,
}: {
  catalog: SvcCatalog | null;
  accentSolid: string;
  onTrained: () => void;
}) {
  const history = useSvcTrainHistory();
  const [name, setName] = useState('my-singing-voice');
  const [corpusDir, setCorpusDir] = useState('');
  const [epochs, setEpochs] = useState(200);
  const [batchSize, setBatchSize] = useState(8);
  const [duration, setDuration] = useState(2);
  const [f0Method, setF0Method] = useState('rmvpe');
  const [ampDtype, setAmpDtype] = useState('fp16');
  const [device, setDevice] = useState('auto');
  const [keepWorkdir, setKeepWorkdir] = useState(false);

  const [plan, setPlan] = useState<SvcTrainPlanResponse | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [planning, setPlanning] = useState(false);
  // 预检请求可能比下一次参数变化慢：用序号丢弃过期响应，避免旧结论覆盖新结论
  const planSeq = useRef(0);
  const [jobId, setJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const payload = useMemo<SvcTrainPayload>(
    () => ({
      name: name || 'my-singing-voice',
      corpus_dir: corpusDir,
      epochs,
      batch_size: batchSize,
      duration,
      f0_method: f0Method,
      amp_dtype: ampDtype,
      device,
      workers: 1,
      keep_workdir: keepWorkdir,
    }),
    [name, corpusDir, epochs, batchSize, duration, f0Method, ampDtype, device, keepWorkdir],
  );

  const runPlan = useCallback(async () => {
    const seq = ++planSeq.current;
    setPlanning(true);
    try {
      const result = await svcApi.trainPlan(payload);
      if (seq !== planSeq.current) return;
      setPlan(result);
      setPlanError(null);
    } catch (cause) {
      if (seq !== planSeq.current) return;
      setPlan(null);
      setPlanError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (seq === planSeq.current) setPlanning(false);
    }
  }, [payload]);

  // 参数一动就重新预检（防抖 500ms）：提交按钮的可用性直接挂在预检结论上。
  // 语料目录为空时不预检 —— 否则首屏就是一块「请提供语料目录」的红字。
  useEffect(() => {
    if (!corpusDir.trim()) {
      setPlan(null);
      setPlanError(null);
      return;
    }
    const timer = window.setTimeout(() => void runPlan(), 500);
    return () => window.clearTimeout(timer);
  }, [runPlan, corpusDir]);

  const preflight = plan?.preflight ?? null;
  const blocked = Boolean(preflight && !preflight.ok);
  const f0Options = catalog?.f0_methods?.length
    ? catalog.f0_methods
    : [{ key: 'rmvpe', label: 'rmvpe', hint: '默认' }, { key: 'harvest', label: 'harvest', hint: 'pyworld' }, { key: 'dio', label: 'dio', hint: 'pyworld' }];

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await svcApi.train(payload);
      setJobId(result.job_id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Waves className={`size-4 ${ACCENT_TEXT}`} /> 训练音色（DDSP-SVC）
          </CardTitle>
          <CardDescription>
            用干净干声训练一个歌声转换音色：先提取 F0 / units 缓存，再训 Rectified Flow。
            产物是 <code className="font-mono">.pt + config.yaml</code> 一对，直接进音色库；
            训练期间独占显卡。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="svc-train-name">音色名</Label>
              <Input
                id="svc-train-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="svc-train-corpus">语料目录（本机路径）</Label>
              <Input
                id="svc-train-corpus"
                value={corpusDir}
                onChange={(e) => setCorpusDir(e.target.value)}
                placeholder="F:\\datasets\\my-singing-voice"
                className="h-8 font-mono text-xs"
              />
              <p className="text-[11px] text-muted-foreground">
                推荐 3~15 秒的干净干声切片，总时长 10 分钟以上；目录会递归扫描。
              </p>
            </div>

            <div className="space-y-1.5">
              <Label>
                <TermTip term="epoch">训练轮数 {epochs}</TermTip>
              </Label>
              <Slider value={[epochs]} min={10} max={2000} step={10} onValueChange={(v) => setEpochs(v[0])} />
              {preflight ? (
                <p className="text-[11px] text-muted-foreground">
                  约 {preflight.steps.batches_per_epoch} batch/轮 × {epochs} 轮 ={' '}
                  <strong>{preflight.steps.total}</strong> 步
                </p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label>
                <TermTip term="batch">批大小 {batchSize}</TermTip>
              </Label>
              <Slider value={[batchSize]} min={1} max={32} step={1} onValueChange={(v) => setBatchSize(v[0])} />
              <p className="text-[11px] text-muted-foreground">8GB 卡先从 8 起步；显存不足时降到 2~4。</p>
            </div>

            <div className="space-y-1.5">
              <Label>训练片段时长 {duration.toFixed(1)} 秒</Label>
              <Slider
                value={[duration]}
                min={0.5}
                max={5}
                step={0.1}
                onValueChange={(v) => setDuration(Number(v[0].toFixed(1)))}
              />
              <p className="text-[11px] text-muted-foreground">必须小于最短片段；预检会拦。</p>
            </div>
            <div className="space-y-1.5">
              <Label>
                <TermTip term="F0 方法">F0 提取方法</TermTip>
              </Label>
              <Select value={f0Method} onValueChange={setF0Method}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {f0Options.map((item) => (
                    <SelectItem key={item.key} value={item.key}>{item.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>训练精度</Label>
              <Select value={ampDtype} onValueChange={setAmpDtype}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="fp16">fp16（推荐，省显存）</SelectItem>
                  <SelectItem value="fp32">fp32（最稳，最慢）</SelectItem>
                  <SelectItem value="bf16">bf16（RTX 30 系以上）</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>训练设备</Label>
              <Select value={device} onValueChange={setDevice}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">自动（有 CUDA 用 GPU）</SelectItem>
                  <SelectItem value="cuda">强制 GPU</SelectItem>
                  <SelectItem value="cpu">CPU（零显存排障，很慢）</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border p-3">
            <div>
              <Label htmlFor="svc-train-keep" className="text-xs">保留工作目录（排障用）</Label>
              <p className="text-[11px] text-muted-foreground">成功时默认清理缓存；失败时总会保留日志。</p>
            </div>
            <Switch id="svc-train-keep" checked={keepWorkdir} onCheckedChange={setKeepWorkdir} />
          </div>

          <div className="space-y-2">
            {planning ? (
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-3 animate-spin" /> 正在预检参数…
              </p>
            ) : null}
            {planError ? <p className="text-xs text-destructive">预检失败：{planError}</p> : null}

            {preflight ? (
              <div
                className={cn(
                  'space-y-1.5 rounded-lg border p-3 text-xs',
                  preflight.ok ? 'border-border bg-muted/30' : 'border-destructive/50 bg-destructive/5',
                )}
              >
                <p className={cn('font-medium', preflight.ok ? 'text-emerald-600' : 'text-destructive')}>
                  {preflight.ok ? '预检通过，可以提交' : '预检未通过 —— 以下问题跑下去必然失败'}
                </p>
                {preflight.issues.map((issue) => (
                  <p key={issue} className="flex gap-1.5 text-destructive">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    <span>{issue}</span>
                  </p>
                ))}
                {preflight.warnings.map((warning) => (
                  <p key={warning} className="flex gap-1.5 text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    <span>{warning}</span>
                  </p>
                ))}
                <div className="grid gap-1 pt-1 text-[11px] text-muted-foreground sm:grid-cols-2">
                  <p>
                    语料 <strong>{preflight.corpus.files}</strong> 条 ·{' '}
                    {(preflight.corpus.total_s / 60).toFixed(1)} 分钟 · 最短{' '}
                    {preflight.corpus.shortest_s.toFixed(2)}s
                  </p>
                  <p>
                    训练/验证 <strong>{preflight.corpus.train_count}</strong> /{' '}
                    <strong>{preflight.corpus.val_count}</strong> · 设备 {preflight.device}
                  </p>
                  <p>
                    片段时长 {preflight.config.duration_s.toFixed(1)}s · {preflight.config.sample_rate}Hz ·{' '}
                    {preflight.config.amp_dtype}
                  </p>
                  <p>
                    {preflight.device === 'cuda'
                      ? `显存门槛 ${preflight.vram.required_mb}MB · 当前空闲 ${preflight.vram.free_mb ?? '未知'}MB`
                      : 'CPU 模式：不占显存'}
                  </p>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  产物目录 <code className="font-mono">{preflight.output.model_dir}</code>
                </p>
              </div>
            ) : null}
          </div>

          {error ? <p className="text-xs text-destructive">{error}</p> : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              className={`h-8 text-xs ${accentSolid}`}
              disabled={busy || !corpusDir || blocked}
              onClick={() => void submit()}
            >
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : null} 开始训练
            </Button>
            <Button size="sm" variant="outline" className="h-8 text-xs" disabled={planning} onClick={() => void runPlan()}>
              重新预检
            </Button>
            <p className="text-xs text-muted-foreground">
              训练走 engines.acquire 独占显卡；显存不足会明确拒绝，不会静默降级。
            </p>
          </div>

          <JobPanel
            jobId={jobId}
            onComplete={() => {
              onTrained();
              history.refresh();
            }}
            accent={ACCENT_TEXT}
            title="DDSP-SVC 训练任务"
          />
        </CardContent>
      </Card>

      <TrainResultCard
        records={history.records}
        loading={history.loading}
        error={history.error}
        refresh={() => {
          history.refresh();
          onTrained();
        }}
        title="训练结果（DDSP-SVC）"
        description="历次歌声转换训练的模型与 config.yaml。记录来自本地服务（重启后仍在），点路径文字可复制。"
        emptyHint="还没有训练记录。上面备好语料后跑一次训练，产物会自动出现在这里。"
        accentText={ACCENT_TEXT}
      />
    </div>
  );
}

function EngineBadge({ catalog }: { catalog: SvcCatalog | null }) {
  const models = (catalog?.models ?? []).filter((item) => item.available);
  return (
    <>
      <Badge variant="secondary" className="gap-1.5 font-mono text-[11px]">
        <Music2 className={`size-3 ${ACCENT_TEXT}`} />
        可用音色 {models.length}
        {catalog?.models.some((item) => !item.available) ? `（另有 ${catalog.models.length - models.length} 个缺 config.yaml）` : ''}
      </Badge>
      <Badge variant="outline" className="text-[11px] text-muted-foreground">
        UVR5 分离已就绪，产物按内容指纹缓存复用
      </Badge>
    </>
  );
}

/**
 * 音色模型库（DDSP-SVC）。
 *
 * 与 RVC 页的 `ModelLibrary` 是同一套交互契约，但**多一个必填的 config.yaml** ——
 * DDSP-SVC 的 .pt 是纯权重，采样率 / 编码器 / F0 提取器全在同目录的 config.yaml 里，
 * 少一个都加载不了。所以这个组件接受 `.pt + .yaml/.yml` 成对导入，且拖拽时
 * 两个文件要一起给（只给 .pt 会明确提示还缺配置，而不是静默失败）。
 */
function SvcModelLibrary({
  catalog,
  pipeline,
  onChanged,
  entries,
  strays,
  listError,
}: {
  catalog: SvcCatalog | null;
  pipeline: (SvcPipelineStatus & { ok: boolean }) | null;
  onChanged: () => void;
  /** 页面级取来的注册表列表（带「旧位置 / 缺配套」标注），与翻唱下拉同源 */
  entries: ModelEntry[];
  strays: ModelStrayFile[];
  listError: string | null;
}) {
  const modelRef = useRef<HTMLInputElement | null>(null);
  const configRef = useRef<HTMLInputElement | null>(null);
  const [pending, setPending] = useState(false);
  const loadedPath = pipeline?.loaded ? pipeline.model : null;

  /**
   * 列表来自网关统一注册表（`/api/models?category=ddsp-svc`）而不是引擎目录接口。
   *
   * 阶段 33 顺带给这个类别补了**两个兼容旧根**（引擎一直在用的
   * `trainer/.data/svc/models` 与 `models/checkpoints/ddsp`）——
   * 不补的话一换数据源，已有音色就会凭空消失（RVC 在 P0 踩过同一个坑）。
   */

  /** 采样率 / 编码器 / F0 只有引擎侧读得出来，按 id 回查补上（不因换源丢信息） */
  const metaById = useMemo(() => new Map((catalog?.models ?? []).map((item) => [item.id, item])), [catalog]);
  const metaOf = (entry: ModelEntry): SvcModel | null =>
    metaById.get(entry.raw_name) ?? metaById.get(entry.name) ?? null;

  const load = async (entry: ModelEntry) => {
    const path = primaryPathOf(entry);
    if (!path) {
      toast.error('加载失败', { description: '这个条目没有主权重文件（.pt）。' });
      return;
    }
    try {
      await svcApi.loadModel(path, entry.raw_name);
      toast.success(`已加载 ${entry.name}`);
      onChanged();
    } catch (err) {
      toast.error('加载失败', { description: (err as RequestError).fullMessage });
    }
  };

  const upload = async () => {
    const weight = modelRef.current?.files?.[0];
    if (!weight) return;
    const config = configRef.current?.files?.[0] ?? null;
    if (!config) {
      // 后端也会拦，但在这里拦一下能给出更具体的指引
      toast.warning('还需要一个 config.yaml', {
        description: 'DDSP-SVC 的 .pt 权重必须配同目录的 config.yaml 才能加载，请把它一起选上。',
      });
      return;
    }
    setPending(true);
    try {
      const name = weight.name.replace(/\.pt$/i, '');
      const result = await svcApi.uploadModel(weight, config, name);
      if (!result.has_config) {
        toast.warning(result.message);
        return;
      }
      toast.success(result.message);
      // 导入即热加载，省掉「导入完还要再点一次加载」的往返
      await svcApi.loadModel(result.path, name);
    } catch (err) {
      toast.error('音色导入失败', { description: (err as RequestError).fullMessage });
    } finally {
      setPending(false);
      if (modelRef.current) modelRef.current.value = '';
      if (configRef.current) configRef.current.value = '';
      // 上传后目录已变，无论成功失败都刷新一次列表（成功要看到新条目，失败要看到真实状态）
      onChanged();
    }
  };

  const remove = async (entry: ModelEntry) => {
    if (!window.confirm(`删除音色「${entry.name}」？同目录的 config.yaml 会一起删除，且不可恢复。`)) return;
    try {
      await modelsApi.remove(entry.id);
      toast.success(`已删除 ${entry.name}`);
      onChanged();
    } catch (err) {
      toast.error('删除失败', { description: (err as RequestError).fullMessage });
    }
  };

  // 卡片整块可拖：.pt 是主体，配套 config.yaml 一起给。只拖来 .pt 时给明确提示。
  const { dragging, rootProps } = useFileDrop({
    accept: '.pt,.yaml,.yml',
    multiple: true,
    disabled: pending,
    onFiles: (files) => {
      const weight = files.find((item) => /\.pt$/i.test(item.name));
      const config = files.find((item) => /\.ya?ml$/i.test(item.name));
      if (weight && config) {
        if (modelRef.current) applyFilesToInput(modelRef.current, [weight]);
        if (configRef.current) applyFilesToInput(configRef.current, [config]);
        void upload();
      } else if (weight) {
        if (modelRef.current) applyFilesToInput(modelRef.current, [weight]);
        toast.warning('还缺一个 config.yaml', {
          description: '把模型同目录的 config.yaml 也拖进来，才能一起导入并加载。',
        });
      } else if (config) {
        if (configRef.current) applyFilesToInput(configRef.current, [config]);
        toast.info('已拿到 config.yaml', { description: '再把配套的 .pt 拖进来就会一起导入。' });
      }
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Waves className={`size-4 ${ACCENT_TEXT}`} /> 音色模型库
        </CardTitle>
        <CardDescription>
          一个音色 = 一个 .pt + 同目录的 config.yaml（采样率 / 编码器 / F0 提取器都在里面）。
          放在 {catalog?.model_dirs?.[0] ?? '.data/svc/models'}，或直接把两个文件拖进来导入。
        </CardDescription>
      </CardHeader>
      <CardContent className={cn('space-y-3 rounded-lg transition', dropHighlight(dragging))} {...rootProps}>
        {listError ? (
          <p className="text-xs text-destructive">统一模型列表读取失败：{listError}</p>
        ) : null}

        {entries.length === 0 && !listError ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
            还没有音色。把一个 .pt 与它的 config.yaml 一起拖进来，或点下面的「导入 .pt + config.yaml」。
          </p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {entries.map((entry) => (
              <SvcModelCard
                key={entry.id}
                entry={entry}
                meta={metaOf(entry)}
                loaded={loadedPath === primaryPathOf(entry)}
                onLoad={() => void load(entry)}
                onRemove={() => void remove(entry)}
              />
            ))}
          </div>
        )}

        {strays.length > 0 ? (
          <p className="text-[11px] text-amber-700 dark:text-amber-400">
            目录里还有 {strays.length} 个文件不构成模型（如{' '}
            {strays.slice(0, 2).map((item) => item.name).join('、')}
            {strays.length > 2 ? ' 等' : ''}）—— 完整清单与修复提示见「音色库管理」页。
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          {/* .yaml 之外也接受 .yml —— DDSP-SVC 上下游两种写法都有 */}
          <input ref={modelRef} type="file" accept=".pt" className="hidden" onChange={() => void upload()} />
          <input ref={configRef} type="file" accept=".yaml,.yml" className="hidden" onChange={() => void upload()} />
          <Button variant="outline" size="sm" className="gap-1.5 text-xs" disabled={pending} onClick={() => modelRef.current?.click()}>
            {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />} 导入 .pt + config.yaml
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-xs text-muted-foreground"
            disabled={pending}
            onClick={() => configRef.current?.click()}
          >
            只补 config.yaml
          </Button>
          {catalog?.model_dirs?.length ? (
            <span className="ml-auto truncate font-mono text-[11px] text-muted-foreground" title={catalog.model_dirs.join('\n')}>
              {catalog.model_dirs.length} 个搜索目录
            </span>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

function SvcModelCard({
  entry,
  meta,
  loaded,
  onLoad,
  onRemove,
}: {
  entry: ModelEntry;
  /** 引擎侧读得出来的补充信息（采样率 / 编码器 / F0） */
  meta: SvcModel | null;
  loaded: boolean;
  onLoad: () => void;
  onRemove: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const runLoad = async () => {
    setLoading(true);
    try {
      onLoad();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={cn(
        'group flex items-center justify-between gap-2 rounded-lg border p-3 transition hover:-translate-y-0.5 hover:shadow-md',
        loaded ? 'border-rose-400/60 bg-rose-500/5' : '',
      )}
    >
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 truncate text-sm font-medium">
          <span className="truncate">{entry.name}</span>
          {loaded ? <span className="shrink-0 text-[11px] text-rose-500 dark:text-rose-400">· 当前音色</span> : null}
          {entry.legacy ? (
            <Badge variant="outline" className="h-4 shrink-0 px-1 text-[10px] text-amber-700 dark:text-amber-400">
              旧位置
            </Badge>
          ) : null}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {entry.incomplete
            ? `缺少 ${entry.missing.join('、')}，无法加载 —— 把文件补齐到同一目录后点「重新扫描」`
            : `${meta ? `${meta.sample_rate ?? '?'}Hz · ${meta.encoder ?? '?'} · F0 ${meta.f0_extractor ?? '?'} · ` : ''}${formatBytes(entry.bytes)}`}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button
          size="sm"
          variant={loaded ? 'outline' : 'default'}
          className={cn('h-7 text-xs', !loaded && 'bg-rose-600 text-white hover:bg-rose-600/90')}
          disabled={loading || entry.incomplete || loaded}
          onClick={() => void runLoad()}
        >
          {loading ? <Loader2 className="size-3 animate-spin" /> : loaded ? '已加载' : '热加载'}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-xs text-muted-foreground"
          onClick={onRemove}
        >
          删除
        </Button>
      </div>
    </div>
  );
}

interface CoverState {
  file: File | null;
  model: string;
  separation: string;
  secondary: string;
  key: number;
  f0Method: string;
  quality: string;
  vocalGain: number;
  instrumentalGain: number;
  delayMs: number;
}

/** 主权重绝对路径 —— 引擎的 load / 合成解析（find_model）都认这个形态 */
const primaryPathOf = (entry: ModelEntry): string =>
  entry.files.find((file) => file.role === 'primary')?.abs ?? '';

function CoverWizard({
  catalog,
  entries,
  onChanged,
}: {
  catalog: SvcCatalog | null;
  /** 注册表条目（与模型库面板同源，改名可见）；取不到时回退引擎目录 */
  entries: ModelEntry[];
  onChanged: () => void;
}) {
  const [state, setState] = useState<CoverState>({
    file: null,
    model: '',
    separation: 'vocal_fast',
    secondary: 'none',
    key: 0,
    f0Method: '',
    quality: 'standard',
    vocalGain: 0,
    instrumentalGain: -3,
    delayMs: 0,
  });
  const [sliceSegments, setSliceSegments] = useState(true);
  const [jobId, setJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 多条结果并存：每次翻唱留一套产物，换音色重跑不会把上一次冲掉
  const covers = useResultStack<CoverResultItem>({
    limit: 12,
    storageKey: 'svc-cover-results',
    serialize: (item) => item,
    deserialize: (raw) => (raw && typeof raw === 'object' ? (raw as CoverResultItem) : null),
  });
  /** 本次提交的歌名与音色：任务回调里也要用它 */
  const pendingRef = useRef<{ songName: string; model: string } | null>(null);

  const patch = (changes: Partial<CoverState>) => setState((prev) => ({ ...prev, ...changes }));

  /** 提交时 model 存的是主权重绝对路径（引擎 find_model 认路径形态）；结果卡里显示回人名 */
  const displayModelOf = (value: string) => entries.find((entry) => primaryPathOf(entry) === value)?.name ?? value;

  const sourceUrl = useMemo(() => (state.file ? URL.createObjectURL(state.file) : null), [state.file]);

  // 拖一整段伴奏进来比点按钮快得多，所以这里也收拖拽
  const songInputRef = useRef<HTMLInputElement>(null);
  const { dragging: songDragging, rootProps: songDropProps } = useFileDrop({
    onFiles: (files) => patch({ file: files[0] ?? null }),
    accept: 'audio/*,.wav,.mp3,.flac,.ogg,.m4a,.aac',
    inputRef: songInputRef,
  });

  const submit = async () => {
    if (!state.file || !state.model) {
      setError('请先选择歌曲与目标音色');
      return;
    }
    setBusy(true);
    setError(null);
    // 开跑前先把另一端的常驻模型卸掉（翻唱含分离，最吃显存）
    await focusBeforeRun('svc');
    pendingRef.current = { songName: state.file.name, model: displayModelOf(state.model) };
    try {
      const result = await svcApi.cover({
        file: state.file,
        model: state.model,
        key: state.key,
        // 「跟随模型」哨兵值映射回空串（后端按 config.yaml 的 f0_extractor 处理）
        f0_method: state.f0Method === 'auto' ? '' : state.f0Method,
        quality: state.quality as 'fast' | 'standard' | 'quality' | 'raw',
        slice_segments: sliceSegments,
        separation: { preset: state.separation, secondary: state.secondary, use_cache: true },
        mix: {
          vocal_gain_db: state.vocalGain,
          instrumental_gain_db: state.instrumentalGain,
          vocal_delay_ms: state.delayMs,
        },
      });
      if ('job_id' in result) setJobId(result.job_id);
      else pushCover(collectArtifacts({ ...(result.artifacts ?? {}) }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const pushCover = (tracks: { label: string; url: string }[]) => {
    if (tracks.length === 0) return;
    covers.push({
      tracks,
      songName: pendingRef.current?.songName ?? '未命名歌曲',
      model: pendingRef.current?.model ?? '',
    });
  };

  const onJobDone = (job: SovitsJob) => {
    const produced = (job.artifacts as { artifacts?: Record<string, string>; urls?: Record<string, string> } | null) ?? {};
    const map =
      produced.urls && Object.keys(produced.urls).length > 0 ? produced.urls : (produced.artifacts ?? {});
    pushCover(collectArtifacts(map));
    notifyVcRunChanged();
    onChanged();
  };

  const coverEntries: ResultStackEntry[] = covers.entries.map((entry) => ({
    id: entry.id,
    createdAt: entry.createdAt,
    title: `${entry.item.songName} → ${entry.item.model || '默认音色'}`,
    subtitle: `${entry.item.tracks.length} 轨`,
    summary: entry.item.tracks.map((track) => track.label).join(' / '),
    content: (
      <div className="rounded-xl border p-3">
        <p className="mb-2 text-xs font-medium text-muted-foreground">产物（点击标签切换试听）</p>
        <ABPlayer
          accentClass={ACCENT_SOLID}
          tracks={entry.item.tracks.map((track) => ({ label: track.label, url: track.url }))}
        />
      </div>
    ),
  }));

  const qualities = catalog?.quality_presets ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Music2 className={`size-4 ${ACCENT_TEXT}`} /> 翻唱向导
        </CardTitle>
        <CardDescription>
          一键完成「人声分离 → 歌声转换 → 混音」，产出新人声 / 伴奏 / 混音三件套。同一首歌换音色重跑时，分离结果自动复用。
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* 翻唱第一步就是分离（UVR5 门槛 4 GB），先把显存账摆出来 */}
        <ResourceBudget task="uvr5" />
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-2" {...songDropProps}>
            <Label htmlFor="svc-song">歌曲（可拖文件进来）</Label>
            <input
              ref={songInputRef}
              id="svc-song"
              type="file"
              accept="audio/*"
              onChange={(event) => patch({ file: event.target.files?.[0] ?? null })}
              className={cn(
                'w-full cursor-pointer rounded-lg border bg-background px-3 py-2 text-xs file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-2 file:py-1 file:text-xs',
                dropHighlight(songDragging),
              )}
            />
            {sourceUrl ? <SlimAudioPlayer src={sourceUrl} preload="metadata" compact className="mt-1" /> : null}

            <div className="space-y-1.5 pt-2">
              <Label>
                  <TermTip term="人声分离" />
                </Label>
              <Select value={state.separation} onValueChange={(v) => patch({ separation: v })}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="off">跳过（输入已是干声）</SelectItem>
                  <SelectItem value="vocal_fast">快速 · HP2（保留人声）</SelectItem>
                  <SelectItem value="vocal_main">主唱 · HP5（削弱和声）</SelectItem>
                  <SelectItem value="vocal_hifi">高保真 · BS-RoFormer</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>
                  <TermTip term="二级处理" />
                </Label>
              <Select value={state.secondary} onValueChange={(v) => patch({ secondary: v })}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">无</SelectItem>
                  <SelectItem value="deecho_normal">去回声（温和）</SelectItem>
                  <SelectItem value="deecho_aggressive">去回声（强力）</SelectItem>
                  <SelectItem value="dereverb">去混响</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center justify-between rounded-lg border p-3">
              <div>
                <p className="text-xs font-medium">
                  <TermTip term="长音频自动切分" />
                </p>
                <p className="text-[11px] text-muted-foreground">按静音分段推理，避免 8GB 显存峰值溢出</p>
              </div>
              <Switch checked={sliceSegments} onCheckedChange={setSliceSegments} />
            </div>
          </div>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>
                  <TermTip term="目标音色" />
                </Label>
              <Select value={state.model} onValueChange={(v) => patch({ model: v })}>
                <SelectTrigger className="w-full"><SelectValue placeholder="选择一个 .pt 音色" /></SelectTrigger>
                <SelectContent>
                  {/*
                    数据源：统一注册表（`/api/models`），值 = 主权重绝对路径
                    （引擎 `find_model` 按「id / 名称 / 路径」三态解析，路径形态最稳，
                    改名/迁移都不破坏），名字 = sidecar 改名后的显示名。
                    注册表还没取到（网关未起）时回退引擎目录接口，保底下拉不为空。
                  */}
                  {(entries.length
                    ? entries.map((entry) => (
                        <SelectItem key={entry.id} value={primaryPathOf(entry)} disabled={entry.incomplete}>
                          {entry.name}
                          {entry.incomplete ? `（缺 ${entry.missing.join('、')}）` : ''}
                          {entry.legacy ? '（旧位置）' : ''}
                        </SelectItem>
                      ))
                    : (catalog?.models ?? []).map((item) => (
                        <SelectItem key={item.id} value={item.id} disabled={!item.available}>
                          {item.name}
                          {!item.available ? '（缺 config.yaml）' : ''}
                        </SelectItem>
                      ))
                  )}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>
                  <TermTip term="音质" />
                </Label>
                <Select value={state.quality} onValueChange={(v) => patch({ quality: v })}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {qualities.map((preset) => (
                      <SelectItem key={preset.key} value={preset.key}>{preset.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>
                  <TermTip term="F0 方法" />
                </Label>
                <Select value={state.f0Method} onValueChange={(v) => patch({ f0Method: v })}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="跟随模型" /></SelectTrigger>
                  <SelectContent>
                    {/* Radix 禁止空字符串 value：空值留给「清空选择显示占位符」。
                        「跟随模型」用 auto 哨兵值，提交时再映射回空串 */}
                    <SelectItem value="auto">跟随模型</SelectItem>
                    {(catalog?.f0_methods ?? []).map((method) => (
                      <SelectItem key={method.key} value={method.key}>{method.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>转调 {state.key > 0 ? `+${state.key}` : state.key} 半音</Label>
              <Slider value={[state.key]} min={-12} max={12} step={1} onValueChange={(v) => patch({ key: v[0] })} />
            </div>
            <div className="space-y-1.5">
              <Label>混音：人声 {state.vocalGain > 0 ? '+' : ''}{state.vocalGain}dB / 伴奏 {state.instrumentalGain}dB</Label>
              <div className="grid grid-cols-2 gap-3">
                <Slider value={[state.vocalGain]} min={-10} max={10} step={0.5} onValueChange={(v) => patch({ vocalGain: v[0] })} />
                <Slider value={[state.instrumentalGain]} min={-20} max={10} step={0.5} onValueChange={(v) => patch({ instrumentalGain: v[0] })} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>人声延迟补偿 {state.delayMs}ms</Label>
              <Slider value={[state.delayMs]} min={-500} max={500} step={10} onValueChange={(v) => patch({ delayMs: v[0] })} />
            </div>
          </div>
        </div>

        {error ? <p className="text-xs text-destructive">{error}</p> : null}

        <Button className={ACCENT_SOLID} disabled={busy || !state.file || !state.model} onClick={() => void submit()}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null} 一键开始翻唱
        </Button>

        <JobPanel jobId={jobId} onComplete={onJobDone} accent={ACCENT_TEXT} title="翻唱任务" />

        {covers.entries.length > 0 ? (
          <ResultStack entries={coverEntries} onRemove={covers.remove} onClear={covers.clear} empty={null} />
        ) : null}
      </CardContent>
    </Card>
  );
}

/**
 * 把任务产物整理成可播放的轨道列表。
 *
 * `raw` 是 `artifacts.artifacts` 与 `artifacts.urls` 合并后的对象；这里改成
 * 逐键调 `pickArtifactUrl`，而不是 `resolveAudioUrl(raw[key]) ?? raw[key]` ——
 * 后者在拿到服务端绝对路径（`F:\...`）时会把无效地址**原样透传**出去，
 * 产生一个必然 404 的音频源（播放器显示灰色禁用）。`pickArtifactUrl`
 * 会拦住盘符路径并优先用 `urls` 里的 Web 路径。
 */
function collectArtifacts(raw: Record<string, string>): { label: string; url: string }[] {
  const labels: Array<[string, string]> = [
    ['vocal', '新人声'],
    ['instrumental', '伴奏'],
    ['mix', '混音'],
    ['output', '转换结果'],
  ];
  const result: { label: string; url: string }[] = [];
  for (const [key, label] of labels) {
    if (!raw[key]) continue;
    const url = pickArtifactUrl({ [key]: raw[key] });
    if (url) result.push({ label, url });
  }
  return result;
}

/**
 * 把单个产物路径转成 ABPlayer 的轨道数组；地址不可用时返回**空数组**。
 *
 * 不要写成 `[{ label, url: resolveAudioUrl(x) ?? '' }]` —— 空字符串 src 会让
 * `<audio>` 处于无源状态，控件变成灰色不可点，看起来像「功能坏了」。
 * 宁可少一条轨道，也不给一个假装能播的播放器。
 */
function toTrack(label: string, path: string | undefined | null): { label: string; url: string }[] {
  const url = pickArtifactUrl(path ? { output: path } : null);
  return url ? [{ label, url }] : [];
}

/** 独立分离卡片：只要人声 / 伴奏，产物进缓存，翻唱向导可直接复用 */
function SeparateOnlyCard() {
  const [file, setFile] = useState<File | null>(null);
  const [preset, setPreset] = useState('vocal_fast');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const separateInputRef = useRef<HTMLInputElement>(null);
  const { dragging: separateDragging, rootProps: separateDropProps } = useFileDrop({
    onFiles: (files) => setFile(files[0] ?? null),
    accept: 'audio/*,.wav,.mp3,.flac,.ogg,.m4a,.aac',
    disabled: busy,
    inputRef: separateInputRef,
  });
  // 多条结果并存：每次分离留一条，旧的还能回去听
  const results = useResultStack<SeparateResultItem>({
    limit: 12,
    storageKey: 'uvr-separate-results',
    serialize: (item) => item,
    deserialize: (raw) => (raw && typeof raw === 'object' ? (raw as SeparateResultItem) : null),
  });

  const submit = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    await focusBeforeRun('uvr5');
    try {
      const payload = await uvrApi.separate({ file, preset, wait: true });
      if (!payload.ok) throw new Error('分离失败');
      results.push({
        vocal: payload.urls?.vocal ?? payload.vocal,
        instrumental: payload.urls?.instrumental ?? payload.instrumental,
        cached: payload.cached,
        elapsed_s: payload.elapsed_s ?? 0,
        fileName: file.name,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Scissors className={`size-4 ${ACCENT_TEXT}`} /> 只做分离
        </CardTitle>
        <CardDescription>先听人声与伴奏，确认满意后再进向导转换 —— 分离结果会进入缓存，向导直接复用。</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-end gap-3" {...separateDropProps}>
          <input
            ref={separateInputRef}
            type="file"
            accept="audio/*"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            className={cn(
              'w-full max-w-sm cursor-pointer rounded-lg border bg-background px-3 py-2 text-xs file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-2 file:py-1 file:text-xs',
              dropHighlight(separateDragging),
            )}
          />
          <div className="w-56">
            <Select value={preset} onValueChange={setPreset}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="vocal_fast">快速 · HP2</SelectItem>
                <SelectItem value="vocal_main">主唱 · HP5</SelectItem>
                <SelectItem value="vocal_hifi">高保真 · RoFormer</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button size="sm" className={`h-9 text-xs ${ACCENT_SOLID}`} disabled={busy || !file} onClick={() => void submit()}>
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : null} 开始分离
          </Button>
        </div>
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
        {results.entries.length > 0 ? (
          <ResultStack
            entries={results.entries.map((entry) => ({
              id: entry.id,
              createdAt: entry.createdAt,
              title: entry.item.fileName,
              subtitle: entry.item.cached ? '命中缓存' : `${entry.item.elapsed_s.toFixed(1)}s`,
              summary: '人声 / 伴奏',
              content: (
                <div className="rounded-xl border p-3">
                  <p className="mb-2 text-xs text-muted-foreground">
                    {entry.item.cached ? '命中缓存' : `本次耗时 ${entry.item.elapsed_s.toFixed(1)}s`} ·
                    下次换音色重跑可跳过这一步
                  </p>
                  <ABPlayer
                    accentClass={ACCENT_SOLID}
                    tracks={[
                      // 逐条过 `pickArtifactUrl`：不可用的地址（比如服务端绝对路径）
                      // 返回 null 直接不展示该轨，而不是塞一个空 `url` 进去 ——
                      // 空 src 会让 `<audio>` 处于无源状态，控件渲染成灰色禁用。
                      ...toTrack('人声', entry.item.vocal),
                      ...toTrack('伴奏', entry.item.instrumental),
                    ]}
                  />
                </div>
              ),
            }))}
            onRemove={results.remove}
            onClear={results.clear}
            empty={null}
          />
        ) : null}
      </CardContent>
    </Card>
  );
}
