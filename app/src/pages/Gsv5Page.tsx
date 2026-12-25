import { useCallback, useEffect, useState } from 'react';
import { Check, Flame, Loader2, Play, Waves } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { ErrorAlert } from '@/components/features/ErrorAlert';
import { ModelLoadPromptDialog } from '@/components/features/ModelLoadPromptDialog';
import { SlimAudioPlayer } from '@/components/features/SlimAudioPlayer';
import { ResourceBudget } from '@/components/features/ResourceBudget';
import { ResultStack, type ResultStackEntry } from '@/components/features/ResultStack';
import { focusBeforeRun } from '@/lib/arbiter';
import { RequestError } from '@/lib/errors';
import { gsv5Api, gsv5Base64ToUrl } from '@/lib/gsv5';
import { notifyServiceEnabledChanged, runtimeServiceApi } from '@/lib/localService';
import { voiceApi } from '@/lib/voices';
import { usePageDraft } from '@/hooks/usePageDraft';
import { useResultStack } from '@/hooks/useResultStack';
import type { SovitsVoice } from '@/types';
import type { Gsv5Catalog, Gsv5Health, Gsv5Variant } from '@/types/gsv5';

interface Gsv5ResultItem {
  variant: Gsv5Variant;
  audioUrl: string;
  text: string;
  durationSec: number;
  elapsedSec: number;
  rtf: number;
  createdAt: number;
}

interface Gsv5Draft extends Record<string, unknown> {
  text: string;
  variant: Gsv5Variant;
  refSource: 'voice' | 'path';
  voiceId: string;
  refPath: string;
  promptText: string;
  promptLang: string;
  speedFactor: number;
}

const GSV5_DEFAULT_DRAFT: Gsv5Draft = {
  text: 'GPT-SoVITS 第五代本地合成：免微调、音色相似度更高、高频伪影更少。',
  variant: 'v5turbo',
  refSource: 'voice',
  voiceId: '',
  refPath: '',
  promptText: '',
  promptLang: 'zh',
  speedFactor: 1.0,
};

/**
 * GPT-SoVITS v5 合成页（gsv5/，:9885，第五运行时）。
 *
 * v5 现阶段是纯推理底模（上游无 v5 训练配置）：参考音频必需（v3/v4/v2Pro 同款零样本链路），
 * 变体 turbo=4 步 / dev=32 步。训练仍走「音色微调训练」页（整合包 v2ProPlus）。
 */
export function Gsv5Page() {
  const [health, setHealth] = useState<Gsv5Health | null>(null);
  const [catalog, setCatalog] = useState<Gsv5Catalog | null>(null);
  const [serviceState, setServiceState] = useState<boolean | null>(null);
  const [starting, setStarting] = useState(false);
  const [warming, setWarming] = useState(false);
  const [unloading, setUnloading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadPromptOpen, setLoadPromptOpen] = useState(false);
  const [error, setError] = useState<RequestError | null>(null);

  const { draft, setField } = usePageDraft<Gsv5Draft>('gsv5', GSV5_DEFAULT_DRAFT);
  const { text, variant, refSource, voiceId, refPath, promptText, promptLang, speedFactor } = draft;
  const [voices, setVoices] = useState<SovitsVoice[]>([]);

  const selectedVoice = voices.find((item) => item.id === voiceId) ?? null;
  const isEngineLoading = warming || Boolean(health?.engine.loading);
  const isVariantLoaded = Boolean(health?.engine.loaded && health.engine.variant === variant);
  const selectedVariantInfo = (catalog?.variants ?? []).find((item) => item.id === variant) ?? null;

  const results = useResultStack<Gsv5ResultItem>({
    storageKey: 'gsv5-results',
    onEvict: (item) => URL.revokeObjectURL(item.audioUrl),
  });

  const refresh = useCallback(() => {
    void gsv5Api.health().then(setHealth).catch(() => setHealth(null));
    void gsv5Api.catalog().then(setCatalog).catch(() => null);
  }, []);

  const refreshVoices = useCallback(() => {
    void voiceApi
      .listVoices()
      .then((data) => setVoices(data.voices ?? []))
      .catch(() => setVoices([]));
  }, []);

  useEffect(() => {
    refresh();
    refreshVoices();
    runtimeServiceApi
      .state('gsv5')
      .then((state) => setServiceState(state.enabled))
      .catch(() => setServiceState(null));
  }, [refresh, refreshVoices]);

  // 切回本页或服务开关变更时仅刷新运行态与音色库，不覆盖用户草稿
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onActivated = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (detail !== 'gpt-sovits-v5') return;
      refresh();
      refreshVoices();
      runtimeServiceApi
        .state('gsv5')
        .then((state) => setServiceState(state.enabled))
        .catch(() => setServiceState(null));
    };
    const onServiceChanged = () => {
      refresh();
      runtimeServiceApi
        .state('gsv5')
        .then((state) => setServiceState(state.enabled))
        .catch(() => setServiceState(null));
    };
    window.addEventListener('page-activated', onActivated);
    window.addEventListener('service-enabled-changed', onServiceChanged);
    return () => {
      window.removeEventListener('page-activated', onActivated);
      window.removeEventListener('service-enabled-changed', onServiceChanged);
    };
  }, [refresh, refreshVoices]);

  // 后端正在加载模型时每 2 秒轮询一次，加载完成后自动停表
  useEffect(() => {
    if (!health?.engine.loading) return;
    const timer = window.setInterval(() => {
      void gsv5Api.health().then(setHealth).catch(() => setHealth(null));
    }, 2_000);
    return () => window.clearInterval(timer);
  }, [health?.engine.loading]);

  const startService = async () => {
    setStarting(true);
    try {
      const result = await runtimeServiceApi.toggle('gsv5', true);
      toast.success('GPT-SoVITS v5 服务已启动', { description: result.hint });
      notifyServiceEnabledChanged();
      setServiceState(true);
      refresh();
    } catch (requestError) {
      toast.error('启动失败', { description: (requestError as RequestError).fullMessage });
    } finally {
      setStarting(false);
    }
  };

  const warmup = async (targetVariant: Gsv5Variant = variant) => {
    setWarming(true);
    setError(null);
    try {
      // 载入显存前先让本系统内其它服务的常驻模型让位（30-8 同款姿势）
      await focusBeforeRun('gpt-sovits-v5', 3600);
      await gsv5Api.warmup(targetVariant);
      refresh();
      toast.success(`已载入 ${targetVariant} 显存`);
    } catch (requestError) {
      const e = requestError instanceof RequestError ? requestError : new RequestError(0, { code: 'WARMUP_FAILED', message: '预热失败', retryable: true });
      setError(e);
      toast.error('预热失败', { description: e.fullMessage });
    } finally {
      setWarming(false);
    }
  };

  const handleUnload = async () => {
    setUnloading(true);
    try {
      await gsv5Api.unload();
      refresh();
      toast.success('已释放显存');
    } catch (requestError) {
      const e =
        requestError instanceof RequestError
          ? requestError
          : new RequestError(0, { code: 'UNLOAD_FAILED', message: '释放显存失败', retryable: true });
      setError(e);
      toast.error('释放显存失败', { description: e.fullMessage });
    } finally {
      setUnloading(false);
    }
  };

  const executeSynth = () => {
    setError(null);
    setLoading(true);
    void (async () => {
      try {
        await focusBeforeRun('gpt-sovits-v5', 3600);
        const response = await gsv5Api.synthesize({
          text,
          text_lang: 'zh',
          variant,
          ...(refSource === 'voice'
            ? { ref_voice: voiceId }
            : {
                ref_audio_path: refPath.trim(),
                ...(promptText.trim() ? { prompt_text: promptText.trim() } : {}),
                prompt_lang: promptLang,
              }),
          speed_factor: speedFactor,
        });
        results.push({
          variant: response.variant,
          audioUrl: gsv5Base64ToUrl(response.audio_base64),
          text,
          durationSec: response.duration_sec,
          elapsedSec: response.elapsed_sec,
          rtf: response.rtf,
          createdAt: Date.now(),
        });
        toast.success('合成完成', {
          description: `${response.duration_sec.toFixed(1)} 秒音频 · ${response.elapsed_sec.toFixed(1)} 秒生成 · RTF ${response.rtf}`,
        });
      } catch (rawError) {
        const requestError =
          rawError instanceof RequestError
            ? rawError
            : new RequestError(0, { code: 'SYNTH_FAILED', message: (rawError as Error)?.message || '合成请求未能发出', retryable: true });
        setError(requestError);
        toast.error('合成失败', { description: requestError.fullMessage });
      } finally {
        setLoading(false);
        refresh();
      }
    })();
  };

  const synth = () => {
    if (!text.trim()) {
      setError(new RequestError(400, { code: 'MISSING_INPUT', message: '文本不能为空', retryable: false, hint: '填入要合成的文本。' }));
      return;
    }
    if (refSource === 'voice' && !voiceId) {
      setError(new RequestError(400, { code: 'REF_REQUIRED', message: '先选一个音色库音色', retryable: false, hint: 'v5 零样本克隆必须有参考音频。' }));
      return;
    }
    if (refSource === 'path' && !refPath.trim()) {
      setError(new RequestError(400, { code: 'REF_REQUIRED', message: '先填参考音频本地路径', retryable: false, hint: 'v5 零样本克隆必须有参考音频。' }));
      return;
    }
    if (isEngineLoading) {
      toast.info('模型正在载入显存中，请等待加载完成后再合成');
      return;
    }
    if (!isVariantLoaded) {
      const mismatch = Boolean(health?.engine.loaded);
      toast.warning(
        mismatch
          ? `当前已载入 ${health?.engine.variant}，与所选 ${variant} 不一致`
          : `GPT-SoVITS ${variant} 尚未载入显存`,
        { description: '请先载入显存，或在弹窗中确认自动载入并合成。' },
      );
      setLoadPromptOpen(true);
      return;
    }
    executeSynth();
  };

  const entries: ResultStackEntry[] = results.entries.map((entry) => ({
    id: entry.id,
    createdAt: entry.createdAt,
    title: `${entry.item.variant}`,
    subtitle: `${entry.item.durationSec.toFixed(1)}s · RTF ${entry.item.rtf}`,
    summary: entry.item.text.slice(0, 60),
    content: (
      <div className="space-y-2">
        <SlimAudioPlayer src={entry.item.audioUrl} hideDownload />
        <p className="text-[11px] text-muted-foreground">{entry.item.text}</p>
        <a
          href={entry.item.audioUrl}
          download={`gsv5-${entry.item.variant}-${new Date(entry.createdAt).toISOString().slice(0, 19).replaceAll(':', '-')}.wav`}
          className="text-xs text-violet-600 underline-offset-2 hover:underline dark:text-violet-400"
        >
          下载 WAV
        </a>
      </div>
    ),
  }));

  const variantWeightsReady = health
    ? Boolean(health.weights['s1v3.ckpt'] && health.weights['vocoder.pth'] && health.weights[`s2G${variant}.pth`])
    : false;
  const isMismatchedLoaded = Boolean(health?.engine.loaded && !isVariantLoaded);

  return (
    <div className="grid gap-4 lg:grid-cols-5">
      <div className="space-y-4 lg:col-span-3">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">GPT-SoVITS v5（gsv5 · :9885）</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {health ? (
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span
                  className={
                    isEngineLoading
                      ? 'rounded-full border border-violet-500/40 px-2 py-0.5 text-violet-700 dark:text-violet-300'
                      : isVariantLoaded
                        ? 'rounded-full border border-emerald-500/40 px-2 py-0.5 text-emerald-700 dark:text-emerald-300'
                        : 'rounded-full border border-amber-500/40 px-2 py-0.5 text-amber-700 dark:text-amber-300'
                  }
                >
                  {isEngineLoading
                    ? `正在载入 ${health.engine.loading_variant ?? variant}…`
                    : isVariantLoaded
                      ? `已载入 ${health.engine.variant}`
                      : isMismatchedLoaded
                        ? `显存当前：${health.engine.variant}（与所选 ${variant} 不一致）`
                        : '未载入显存'}
                </span>
                <span>
                  显存门槛 {selectedVariantInfo?.required_vram_mb ?? health.engine.required_vram_mb ?? '—'} MB · 空闲{' '}
                  {health.engine.vram_free_mb ?? '—'} MB
                </span>
                <Button
                  variant={isMismatchedLoaded ? 'default' : 'outline'}
                  size="sm"
                  className={
                    isVariantLoaded
                      ? 'h-7 border-emerald-500/40 bg-emerald-500/10 text-xs text-emerald-700 opacity-100 dark:text-emerald-300'
                      : 'h-7 text-xs'
                  }
                  disabled={isEngineLoading || unloading || !variantWeightsReady || isVariantLoaded}
                  onClick={() => void warmup(variant)}
                >
                  {isEngineLoading ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : isVariantLoaded ? (
                    <Check className="size-3" />
                  ) : (
                    <Flame className="size-3" />
                  )}
                  {isEngineLoading
                    ? `正在载入 ${health.engine.loading_variant ?? variant}…`
                    : isVariantLoaded
                      ? `已加载 ${variant}`
                      : isMismatchedLoaded
                        ? `切换载入 ${variant}`
                        : `载入 ${variant} 到显存`}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className={
                    health.engine.loaded && !isEngineLoading && !unloading
                      ? 'h-7 border-amber-500/50 text-xs text-amber-700 hover:bg-amber-500/10 dark:text-amber-300'
                      : 'h-7 text-xs'
                  }
                  disabled={!health.engine.loaded || isEngineLoading || unloading}
                  onClick={() => void handleUnload()}
                >
                  {unloading ? <Loader2 className="size-3 animate-spin" /> : null}
                  {unloading ? '释放中…' : '释放显存'}
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>GPT-SoVITS v5 服务未启动（第五运行时，默认不随主程序拉起）。</span>
                <Button variant="outline" size="sm" className="h-7 text-xs" disabled={starting} onClick={() => void startService()}>
                  {starting ? <Loader2 className="size-3 animate-spin" /> : null}
                  {starting ? '正在启动…' : serviceState === false ? '开启并启动 v5 服务' : '启动 v5 服务'}
                </Button>
              </div>
            )}
            {health && !variantWeightsReady ? (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                v5 权重不齐：需要 <code className="mx-1 rounded bg-muted px-1">gsv5/upstream/GPT_SoVITS/pretrained_models/gsv-v5-pretrained/</code>
                三件套与 s1v3.ckpt（见 PROGRESS 阶段 36）。
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">合成内容</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>变体</Label>
                <Select value={variant} onValueChange={(value) => setField('variant', value as Gsv5Variant)}>
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(catalog?.variants ?? []).map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {isMismatchedLoaded ? (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    当前显存已载入 {health?.engine.variant}，点击上方「切换载入 {variant}」可切换到 {variant}。
                  </p>
                ) : null}
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>语速</Label>
                  <span className="text-[11px] tabular-nums text-muted-foreground">{speedFactor.toFixed(2)}</span>
                </div>
                <Slider value={[speedFactor]} min={0.5} max={2} step={0.05} onValueChange={([value]) => setField('speedFactor', value ?? 1)} />
              </div>
            </div>

            <div className="space-y-2">
              <Label>文本（切分交给服务端）</Label>
              <Textarea value={text} onChange={(event) => setField('text', event.target.value)} rows={4} />
            </div>

            <Tabs value={refSource} onValueChange={(value) => setField('refSource', value as 'voice' | 'path')}>
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="voice">音色库</TabsTrigger>
                <TabsTrigger value="path">本地路径</TabsTrigger>
              </TabsList>
            </Tabs>
            {refSource === 'voice' ? (
              <div className="space-y-2">
                <Label>音色库音色（参考音频必需，v3 系零样本链路）</Label>
                <Select value={voiceId || undefined} onValueChange={(value) => setField('voiceId', value)}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder={voices.length ? '选择音色库音色' : '音色库为空'} />
                  </SelectTrigger>
                  <SelectContent>
                    {voices.map((voice) => (
                      <SelectItem key={voice.id} value={voice.id}>
                        {voice.name} · {voice.prompt_lang || 'zh'}
                        {voice.duration_s ? ` · ${voice.duration_s.toFixed(1)}s` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {selectedVoice ? (
                  <div className="space-y-1 rounded-md border bg-muted/40 px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-muted-foreground">
                      <span>
                        参考语种：<strong className="font-medium text-foreground">{selectedVoice.prompt_lang || 'zh'}</strong>
                      </span>
                      {selectedVoice.duration_s ? <span>时长：{selectedVoice.duration_s.toFixed(1)}s</span> : null}
                      <span className="text-[11px]">（自动读取音色库元数据）</span>
                    </div>
                    {selectedVoice.prompt_text ? (
                      <p className="line-clamp-3 text-foreground/90">{selectedVoice.prompt_text}</p>
                    ) : (
                      <p className="text-amber-700 dark:text-amber-300">
                        该音色在音色库中暂未填写参考转写文本，建议前往「音色库管理」补齐以提升合成稳定度。
                      </p>
                    )}
                    {selectedVoice.warnings?.length ? (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300">{selectedVoice.warnings.join('；')}</p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <Label>参考音频本地路径</Label>
                  <Input value={refPath} onChange={(event) => setField('refPath', event.target.value)} placeholder="F:\...\ref.wav" />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>参考音频转写（逐字，可选但强烈建议）</Label>
                    <Input value={promptText} onChange={(event) => setField('promptText', event.target.value)} placeholder="参考音频里说的话" />
                  </div>
                  <div className="space-y-2">
                    <Label>参考语种</Label>
                    <Select value={promptLang} onValueChange={(value) => setField('promptLang', value)}>
                      <SelectTrigger className="h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(catalog?.languages ?? ['zh']).map((lang) => (
                          <SelectItem key={lang} value={lang}>
                            {lang}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </>
            )}

            <Button className="w-full" disabled={loading || !health || isEngineLoading} onClick={synth}>
              {loading || isEngineLoading ? <Loader2 className="mr-1 size-4 animate-spin" /> : <Play className="mr-1 size-4" />}
              {loading
                ? `正在合成（${variant}）…`
                : isEngineLoading
                  ? '模型载入显存中…'
                  : !isVariantLoaded
                    ? `开始合成（${variant} · 未载入显存）`
                    : `开始合成（${variant}）`}
            </Button>
            {error ? <ErrorAlert error={error} onDismiss={() => setError(null)} /> : null}
          </CardContent>
        </Card>
      </div>

      <ModelLoadPromptDialog
        open={loadPromptOpen}
        onOpenChange={setLoadPromptOpen}
        modelName={`GPT-SoVITS ${variant}`}
        title={health?.engine.loaded ? `需要切换模型变体（${variant}）` : `GPT-SoVITS ${variant} 尚未载入显存`}
        reason={
          health?.engine.loaded
            ? `当前显存中已载入 ${health.engine.variant}，与本次选择的 ${variant} 不一致；切换需要卸载旧变体并重新载入。`
            : `当前 GPT-SoVITS ${variant} 尚未加载到 GPU 显存中，请先载入或确认自动载入并合成。`
        }
        requiredVramMb={selectedVariantInfo?.required_vram_mb ?? health?.engine.required_vram_mb ?? 3584}
        busy={isEngineLoading}
        onWarmupOnly={() => void warmup(variant)}
        onLoadAndSynth={() => {
          toast.info(`正在自动载入 ${variant} 并开始合成，首次加载需数十秒…`);
          executeSynth();
        }}
      />

      <div className="space-y-4 lg:col-span-2">
        <ResourceBudget task="gpt-sovits-v5" />
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Waves className="size-4 text-violet-600 dark:text-violet-400" />
              结果
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ResultStack
              entries={entries}
              onRemove={results.remove}
              onClear={results.clear}
              empty={<p className="text-xs text-muted-foreground">合成结果会堆叠在这里；切页再回来不丢。</p>}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
