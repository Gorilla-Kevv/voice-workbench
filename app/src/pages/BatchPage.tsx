import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileAudio,
  FileSpreadsheet,
  Loader2,
  Package,
  Play,
  RefreshCw,
  Server,
  Sparkles,
  Square,
  Upload,
  Wand2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { TermTip } from '@/components/features/TermTip';
import { ResourceBudget } from '@/components/features/ResourceBudget';
import { SlimAudioPlayer } from '@/components/features/SlimAudioPlayer';
import { SovitsServiceNotice } from '@/components/features/SovitsServiceNotice';
import {
  SovitsWeightPicker,
  type SovitsWeightSelection,
} from '@/components/features/SovitsWeightPicker';
import { focusBeforeRun } from '@/lib/arbiter';
import { asrApi } from '@/lib/asr';
import { ResultStack, type ResultStackEntry } from '@/components/features/ResultStack';
import { useResultStack } from '@/hooks/useResultStack';
import { formatBytes, formatDuration } from '@/lib/audio';
import { RequestError } from '@/lib/errors';
import { SOVITS_PARAM_SPECS } from '@/lib/constants';
import { resolveAudioUrl, sovitsApi } from '@/lib/sovits';
import { voiceApi } from '@/lib/voices';
import { cn } from '@/lib/utils';
import { dropHighlight, useFileDrop } from '@/hooks/useFileDrop';
import type { AppSettings, SovitsBatchItemResult, SovitsJob, SovitsJobState, SovitsVoice } from '@/types';

interface BatchPageProps {
  settings: AppSettings;
}

/** 一批批量合成的结果（一次「开始生成」= 一个批次） */
interface BatchRound {
  rows: BatchRow[];
  zipUrl: string | null;
  manifestUrl: string | null;
}

interface BatchRow {
  index: number;
  key: string | null;
  text: string;
  ok: boolean;
  filename: string | null;
  audioUrl: string | null;
  bytes: number;
  durationSec: number;
  elapsedMs: number;
  error: string | null;
  hint: string | null;
}

const POLL_INTERVAL_MS = 1_200;

/**
 * 跨页面切换保留的会话状态。
 *
 * App 按导航键**条件渲染**页面（切到别的页面时 `BatchPage` 会被卸载），
 * 所以这些状态不能只活在组件里 —— 否则用户跑完几十条、切去「音色库」
 * 确认一下参考音频，回来发现结果全没了，只能重跑一遍。
 *
 * 刻意只存元数据（文本、参数），不碰音频二进制：
 * 音频仍在服务端的 `trainer/.data/outputs/`，URL 一直有效。
 *
 * 注意：**结果清单不在这里**，批次结果走 `useResultStack`（`batch-rounds`），
 * 因为它是「一个批次一条」的栈，而不是会被覆盖的单值。
 */
interface BatchSession {
  text: string;
  voiceId: string;
  filenameTemplate: string;
  makeZip: boolean;
  continueOnError: boolean;
  splitMethod: string;
  textLang: string;
  speed: number;
  temperature: number;
  repetitionPenalty: number;
  showAdvanced: boolean;
  expanded: boolean;
  job: SovitsJob | null;
  voices: SovitsVoice[];
}

const INITIAL_SESSION: BatchSession = {
  text: '',
  voiceId: '',
  filenameTemplate: '{index:03d}-{key}',
  makeZip: true,
  continueOnError: true,
  splitMethod: 'cut5',
  textLang: '',
  speed: 1,
  temperature: 1,
  repetitionPenalty: 1.35,
  showAdvanced: false,
  expanded: false,
  job: null,
  voices: [],
};

const STORAGE_KEY = 'mimo-voice:batch-session';

function loadSession(): BatchSession {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...INITIAL_SESSION };
    // 与默认值合并：旧版本存的数据可能缺字段，直接展开会让后续读到 undefined
    return { ...INITIAL_SESSION, ...(JSON.parse(raw) as Partial<BatchSession>) };
  } catch {
    return { ...INITIAL_SESSION };
  }
}

let saveTimer: number | undefined;

function saveSession(session: BatchSession): void {
  // 防抖：结果清单可能有几百条，每次输入都序列化一遍会明显卡顿。
  // 停止输入 400ms 后写一次就够了 —— 崩溃/刷新最多丢最后几百毫秒的输入。
  if (saveTimer !== undefined) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } catch {
      // 隐私模式或配额不足时忽略：会话保留退化成「仅当前浏览器会话内」
    }
  }, 400);
}

function clearSession(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // 同上
  }
}

/** 模块作用域：组件卸载后依然存在 */
let retained: BatchSession = loadSession();

/**
 * 批量合成页。
 *
 * 官方 WebUI 只能「粘贴一段 → 生成 → 下载 → 再粘贴下一段」，做有声书或素材库时
 * 这个循环会被放大成灾难。本页把它压缩成一次操作：**一份文本清单进，一批音频出**。
 *
 * 几个刻意的设计：
 *
 * - 先「解析清单」再「开始生成」：让用户在花 10 分钟跑 200 条之前，
 *   先确认条数与内容对不对；
 * - 走任务系统（`wait:false` + 轮询）：因此可以中途取消，也能看到逐条日志；
 * - 提供「试听首条」：音色选错是最常见的返工原因，先花 5 秒验证一下；
 * - 结果里区分「成功 / 失败」，失败条目保留原因与修复建议，而不是整批作废。
 */
/**
 * 界面可选的合成语种。
 *
 * 官方还有 `all_zh` 之类的「整句不切分」变体，这里只暴露常用取值 ——
 * 需要精细控制时可以在设置页填完整取值。
 */
const LANGUAGES: { id: string; label: string }[] = [
  { id: 'auto', label: '自动识别' },
  { id: 'zh', label: '中文' },
  { id: 'en', label: 'English' },
  { id: 'ja', label: '日本語' },
  { id: 'ko', label: '한국어' },
  { id: 'yue', label: '粤语' },
];
const LANG_IDS = LANGUAGES.map((item) => item.id);

/** 与网关 voiceLibrary 的 ALLOWED_SUFFIXES 同表：客户端先拦一道，报错更友好 */
const AUDIO_ACCEPT = '.wav,.mp3,.flac,.ogg,.m4a,.webm,.aac,.wma';

/** 兜底语种：用户没选、音色语种又不可用时用它 */
const FALLBACK_LANG = 'zh';

export function BatchPage({ settings, onGoSettings }: BatchPageProps & { onGoSettings?: () => void }) {
  // 初值一律取自 retained：切页回来时恢复成离开时的样子
  const [voices, setVoices] = useState<SovitsVoice[]>(retained.voices);
  const [loadingVoices, setLoadingVoices] = useState(true);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const [text, setText] = useState(retained.text);
  const [voiceId, setVoiceId] = useState(retained.voiceId);
  const [weights, setWeights] = useState<SovitsWeightSelection>({
    version: 'v2ProPlus',
    weightMode: 'zero-shot',
  });
  const [filenameTemplate, setFilenameTemplate] = useState(
    retained.filenameTemplate || settings.batchFilenameTemplate,
  );
  const [makeZip, setMakeZip] = useState(retained.makeZip);
  const [continueOnError, setContinueOnError] = useState(retained.continueOnError);
  const [splitMethod, setSplitMethod] = useState(retained.splitMethod);
  /** 空串表示「跟随音色语种」 */
  const [textLang, setTextLang] = useState(retained.textLang);
  const [speed, setSpeed] = useState(retained.speed);
  const [temperature, setTemperature] = useState(retained.temperature);
  const [repetitionPenalty, setRepetitionPenalty] = useState(retained.repetitionPenalty);
  const [showAdvanced, setShowAdvanced] = useState(retained.showAdvanced);

  // 参考音频就地导入（不跳音色库管理；保存后自动选中）
  const [importOpen, setImportOpen] = useState(false);
  const [importName, setImportName] = useState('');
  const [importPrompt, setImportPrompt] = useState('');
  const [importLang, setImportLang] = useState('zh');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPath, setImportPath] = useState('');
  const [importing, setImporting] = useState(false);
  const [transcribingImport, setTranscribingImport] = useState(false);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  // 每一批结果独立保留：新一批追加到最前，旧批次仍可展开下载/回听
  const rounds = useResultStack<BatchRound>({
    limit: 8,
    storageKey: 'batch-rounds',
    serialize: (item) => item,
    deserialize: (raw) => (raw && typeof raw === 'object' ? (raw as BatchRound) : null),
  });
  // 取出稳定引用的方法（hook 每次渲染返回新对象，直接用会把回调的依赖打散）
  const { push: pushRound, clear: clearRounds } = rounds;
  const [expanded, setExpanded] = useState(retained.expanded);
  const [job, setJob] = useState<SovitsJob | null>(retained.job);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const pollRef = useRef<number | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  // ------------------------------------------------------------------
  // 音色库
  // ------------------------------------------------------------------

  const loadVoices = useCallback(async () => {
    setLoadingVoices(true);
    try {
      // 音色库走网关（跨模型共享，不依赖 GPT-SoVITS 在线；批量合成本身仍需要它）
      const result = await voiceApi.listVoices();
      setVoices(result.voices);
      setConnectionError(null);
      setVoiceId((prev) => prev || result.voices[0]?.id || '');
    } catch (error) {
      const requestError = error as RequestError;
      setConnectionError(requestError.fullMessage);
    } finally {
      setLoadingVoices(false);
    }
  }, []);

  useEffect(() => {
    void loadVoices();
  }, [loadVoices]);

  // 把会话持续写回模块作用域。
  //
  // App 切页时本组件会被卸载，组件 state 随之消失；这里让 retained 始终等于
  // 当前 state，于是卸载前最后一次写入就已经是最新的，回来时直接用它做初值。
  useEffect(() => {
    retained = {
      text,
      voiceId,
      filenameTemplate,
      makeZip,
      continueOnError,
      splitMethod,
      textLang,
      speed,
      temperature,
      repetitionPenalty,
      showAdvanced,
      expanded,
      job,
      voices,
    };
    saveSession(retained);
  }, [
    text,
    voiceId,
    filenameTemplate,
    makeZip,
    continueOnError,
    splitMethod,
    textLang,
    speed,
    temperature,
    repetitionPenalty,
    showAdvanced,
    expanded,
    job,
    voices,
  ]);

  // 清理轮询定时器，避免离开页面后仍在打请求
  useEffect(
    () => () => {
      if (pollRef.current !== null) window.clearInterval(pollRef.current);
    },
    [],
  );

  // 生成过程中的「已等待 N 秒」提示：本地推理是黑盒，能看见时间在走很重要
  useEffect(() => {
    if (!busy) return;
    setElapsed(0);
    const timer = window.setInterval(() => setElapsed((prev) => prev + 1), 1_000);
    return () => window.clearInterval(timer);
  }, [busy]);

  const lines = useMemo(
    () => text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean),
    [text],
  );

  const selectedVoice = voices.find((voice) => voice.id === voiceId) ?? null;

  /**
   * 实际使用的合成语种：用户选择 → 音色语种（需合法）→ zh。
   *
   * 这里刻意校验音色的语种而不是直接拿来用：历史数据里存在字面量
   * `"undefined"`（前端曾把未填的字段塞进 FormData），
   * 直接透传会让每次合成都报「不支持合成语种 undefined」。
   */
  const effectiveLang = useMemo(() => {
    if (textLang && LANG_IDS.includes(textLang)) return textLang;
    const voiceLang = selectedVoice?.prompt_lang ?? '';
    if (LANG_IDS.includes(voiceLang)) return voiceLang;
    return FALLBACK_LANG;
  }, [textLang, selectedVoice]);

  /** 参考音频语种同理：脏值宁可留空让服务端兜底，也不要透传 */
  const safePromptLang = LANG_IDS.includes(selectedVoice?.prompt_lang ?? '')
    ? selectedVoice?.prompt_lang
    : undefined;

  /** 粗判文本语种：跨语种时给一条可执行提示（不硬拦截，GPT-SoVITS 允许跨语种） */
  const textScript = useMemo<'zh' | 'ja' | null>(() => {
    if (!text.trim()) return null;
    if (/[\u3040-\u30ff]/.test(text)) return 'ja';
    if (/[\u4e00-\u9fff]/.test(text)) return 'zh';
    return null;
  }, [text]);
  const crossLingual =
    textScript !== null && safePromptLang !== undefined && textScript !== safePromptLang;
  const langLabel = (id?: string) => LANGUAGES.find((item) => item.id === id)?.label ?? id ?? '未知';

  // ------------------------------------------------------------------
  // 参考音频就地导入（与音色库管理写同一份 voicelib）
  // ------------------------------------------------------------------

  const { dragging: importDragging, rootProps: importDropProps } = useFileDrop({
    accept: AUDIO_ACCEPT,
    onFiles: (files) => {
      const next = files[0];
      if (!next) return;
      setImportFile(next);
      setImportPath('');
      setImportName((prev) => prev || next.name.replace(/\.[^.]+$/, ''));
    },
    inputRef: importFileRef,
  });

  const openImport = useCallback(() => {
    setImportName('');
    setImportPrompt('');
    setImportLang(textScript ?? 'zh');
    setImportFile(null);
    setImportPath('');
    setImportOpen(true);
  }, [textScript]);

  const handleImportTranscribe = useCallback(async () => {
    if (!importFile && !importPath.trim()) {
      toast.warning('请先选择参考音频，或填写一个本机路径');
      return;
    }
    setTranscribingImport(true);
    try {
      const result = await asrApi.transcribe({
        file: importFile ?? undefined,
        source: importFile ? undefined : importPath.trim(),
        language: importLang || 'zh',
      });
      if (!result.text) {
        toast.warning('未识别到文本', { description: '试着手动填写，或换一段更干净、更清晰的人声。' });
        return;
      }
      setImportPrompt(result.text);
      toast.success('已转写并填入参考文本');
    } catch (err) {
      toast.error('转写失败', { description: (err as RequestError).fullMessage });
    } finally {
      setTranscribingImport(false);
    }
  }, [importFile, importPath, importLang]);

  const handleImportVoice = useCallback(async () => {
    if (!importFile && !importPath.trim()) {
      toast.warning('请先选择参考音频，或填写一个本机路径');
      return;
    }
    const fallbackName = importFile?.name ?? importPath.trim().split(/[\\/]/).pop() ?? '';
    const name = importName.trim() || fallbackName.replace(/\.[^.]+$/, '');
    if (!name) {
      toast.warning('请填写音色名称');
      return;
    }
    setImporting(true);
    try {
      const draft = { name, prompt_text: importPrompt.trim(), prompt_lang: importLang || 'zh' };
      const result = importFile
        ? await voiceApi.createVoice(draft, importFile)
        : await voiceApi.createVoiceFromPath({ ...draft, audio_path: importPath.trim() });
      toast.success('参考音频已导入并选中', {
        description:
          result.voice.warnings?.[0] ??
          `${result.voice.name}${result.voice.duration_s != null ? ` · ${result.voice.duration_s.toFixed(1)} 秒` : ''}`,
      });
      setImportOpen(false);
      setImportName('');
      setImportPrompt('');
      setImportFile(null);
      setImportPath('');
      await loadVoices();
      setVoiceId(result.voice.id);
    } catch (err) {
      toast.error('导入失败', { description: (err as RequestError).fullMessage });
    } finally {
      setImporting(false);
    }
  }, [importFile, importPath, importName, importPrompt, importLang, loadVoices]);

  // ------------------------------------------------------------------
  // 文本导入
  // ------------------------------------------------------------------

  const handleImport = useCallback(
    async (file: File) => {
      try {
        const content = await file.text();
        // CSV 只取第一列有内容的部分，避免把表头与其它列一起当成正文
        const isCsv = /\.(csv|tsv)$/i.test(file.name);
        const imported = isCsv
          ? content
              .split(/\r?\n/)
              .slice(1)
              .map((line) => line.split(/[,\t]/)[0]?.trim() ?? '')
              .filter(Boolean)
          : content.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        if (imported.length === 0) {
          toast.warning('这个文件里没有可用的文本');
          return;
        }
        setText((prev) => (prev.trim() ? `${prev.trim()}\n${imported.join('\n')}` : imported.join('\n')));
        toast.success('已导入文本', { description: `${imported.length} 条` });
      } catch {
        toast.error('读取文件失败');
      }
    },
    [],
  );

  // 清单文件支持直接拖进这一块（只取第一个符合 accept 的文件）
  const { dragging: listDragging, rootProps: listDropProps } = useFileDrop({
    onFiles: (files) => void handleImport(files[0]),
    accept: '.txt,.csv,.tsv,text/plain,text/csv',
    inputRef: fileRef,
  });

  // ------------------------------------------------------------------
  // 解析清单（只做校验，不合成）
  // ------------------------------------------------------------------

  const buildPayload = useCallback(
    (onlyFirstLine = false) => {
      const content = onlyFirstLine ? lines.slice(0, 1).join('\n') : lines.join('\n');
      return {
        text: content,
        voice: voiceId || undefined,
        text_lang: effectiveLang,
        prompt_lang: safePromptLang,
        filename_template: filenameTemplate || '{index:03d}',
        make_zip: makeZip,
        continue_on_error: continueOnError,
        version: weights.version,
        ...(weights.weightMode === 'finetuned' && weights.gpt ? { gpt: weights.gpt } : {}),
        ...(weights.weightMode === 'finetuned' && weights.sovits ? { sovits: weights.sovits } : {}),
        params: {
          text_split_method: splitMethod,
          speed_factor: speed,
          temperature,
          repetition_penalty: repetitionPenalty,
        },
      };
    },
    [
      lines,
      voiceId,
      effectiveLang,
      safePromptLang,
      filenameTemplate,
      makeZip,
      continueOnError,
      splitMethod,
      speed,
      temperature,
      repetitionPenalty,
      weights,
    ],
  );

  const handlePlan = useCallback(async () => {
    if (lines.length === 0) {
      toast.warning('请先输入要合成的文本');
      return;
    }
    try {
      const plan = await sovitsApi.batchPlan(buildPayload());
      toast.success('清单解析完成', {
        description: `共 ${plan.total} 条，首条：${plan.items[0]?.text?.slice(0, 24) ?? ''}…`,
      });
    } catch (error) {
      const requestError = error as RequestError;
      toast.error('解析失败', { description: requestError.fullMessage });
    }
  }, [lines.length, buildPayload]);

  // ------------------------------------------------------------------
  // 试听首条
  // ------------------------------------------------------------------

  const handlePreviewOne = useCallback(async () => {
    if (lines.length === 0) {
      toast.warning('请先输入要合成的文本');
      return;
    }
    setBusy(true);
    try {
      const result = await sovitsApi.batch({
        ...buildPayload(true),
        make_zip: false,
        wait: true,
      });
      const first = result.results?.[0];
      if (first?.ok && first.audio_url) {
        const audio = new Audio(resolveAudioUrl(first.audio_url) ?? '');
        await audio.play();
        toast.success('首条试听中', {
          description: `${first.duration_s.toFixed(1)} 秒 · 若音色不合适，先换音色再跑整批`,
        });
      } else {
        toast.error('试听失败', {
          description: first?.error
            ? `${first.error}${first.hint ? `\n${first.hint}` : ''}`
            : '服务未返回音频',
        });
      }
    } catch (error) {
      const requestError = error as RequestError;
      toast.error('试听失败', { description: requestError.fullMessage });
    } finally {
      setBusy(false);
    }
  }, [lines.length, buildPayload]);

  // ------------------------------------------------------------------
  // 批量生成
  // ------------------------------------------------------------------

  const stopPolling = useCallback(() => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const finishFromJob = useCallback((finished: SovitsJob) => {
    const artifacts = finished.artifacts ?? {};
    const results = (artifacts.results as SovitsBatchItemResult[] | undefined) ?? [];
    // 追加而不是替换：上一批仍留在列表里，用户切回来还能下载/回听
    if (results.length > 0) {
      pushRound({
        rows: results.map((item) => ({
          index: item.index,
          key: item.key,
          text: item.text,
          ok: item.ok,
          filename: item.filename,
          // 存服务端原始相对路径；渲染/下载时各自解析一次，避免二次拼接
          audioUrl: item.audio_url,
          bytes: item.bytes,
          durationSec: item.duration_s,
          elapsedMs: item.elapsed_ms,
          error: item.error,
          hint: item.hint,
        })),
        zipUrl: typeof artifacts.zip_url === 'string' ? artifacts.zip_url : null,
        manifestUrl: typeof artifacts.manifest_url === 'string' ? artifacts.manifest_url : null,
      });
    }
    if (finished.state === 'succeeded') {
      const succeeded = (artifacts.succeeded as number | undefined) ?? 0;
      const failed = (artifacts.failed as number | undefined) ?? 0;
      toast.success('批量合成完成', {
        description: `成功 ${succeeded} 条${failed ? ` · 失败 ${failed} 条` : ''}`,
      });
    } else if (finished.state === 'cancelled') {
      toast.warning('任务已取消', { description: '已生成的音频仍然可以下载' });
    } else {
      toast.error('批量合成失败', { description: finished.error ?? '未知原因' });
    }
  }, [pushRound]);

  /** 跟踪某个任务直到终态。抽出来是为了「离开页面再回来」时能接着跟。 */
  const startPolling = useCallback(
    (jobId: string) => {
      stopPolling();
      setBusy(true);
      pollRef.current = window.setInterval(() => {
        void (async () => {
          try {
            const { job: current } = await sovitsApi.getJob(jobId);
            setJob(current);
            if (['succeeded', 'failed', 'cancelled'].includes(current.state)) {
              stopPolling();
              setBusy(false);
              // 终态时重新拉一次完整数据（含逐条结果与日志）
              const full = await sovitsApi.getJob(jobId);
              finishFromJob(full.job);
            }
          } catch {
            stopPolling();
            setBusy(false);
            toast.error('轮询任务状态失败，请到「任务」中查看结果');
          }
        })();
      }, POLL_INTERVAL_MS);
    },
    [stopPolling, finishFromJob],
  );

  // 回到本页时，若上次的任务还在服务端跑，接着轮询。
  // 少了这一步，界面会永远停在「进行中」，用户会以为卡死。
  useEffect(() => {
    const pending = retained.job;
    if (pending && (pending.state === 'running' || pending.state === 'queued')) {
      startPolling(pending.id);
    }
  }, [startPolling]);

  const handleStart = useCallback(async () => {
    if (lines.length === 0) {
      toast.warning('请先输入要合成的文本');
      return;
    }
    // 批量开跑前把另一端的常驻模型（网易 TTS / 转写）卸掉，显存整块留给 GPT-SoVITS。
    // 批量几十条可能跑很久，持有期按 1 小时给
    await focusBeforeRun('sovits', 3600);
    if (!voiceId) {
      toast.warning('请先选择音色', {
        description: 'GPT-SoVITS 没有内置音色，需要先在「音色库」导入参考音频',
      });
      return;
    }

    setBusy(true);
    setJob(null);
    try {
      const created = await sovitsApi.batch({ ...buildPayload(), wait: false });
      const jobId = created.job_id;
      if (!jobId) {
        toast.error('服务未返回任务编号');
        setBusy(false);
        return;
      }
      toast.info('已提交批量任务', { description: `${lines.length} 条文本正在串行合成` });
      startPolling(jobId);
    } catch (error) {
      const requestError = error as RequestError;
      toast.error('提交失败', {
        description: requestError.fullMessage,
      });
      setBusy(false);
    }
  }, [lines.length, voiceId, buildPayload, startPolling]);

  /**
   * 丢弃本次结果，但保留文本清单与参数。
   *
   * 结果现在会跨页面、跨刷新保留，所以「清空」必须显式存在 ——
   * 否则上一次的几十条会一直挂在页面上，用户想重跑时反而分不清哪批是新的。
   */
  const handleClearResults = useCallback(() => {
    stopPolling();
    clearRounds();
    setJob(null);
    setBusy(false);
    // 持久化也要清掉，否则刷新浏览器后旧结果又回来了，「清空」等于没生效
    clearSession();
    toast.info('已清空全部批次结果', { description: '文本清单与参数保留，可以直接重新生成' });
  }, [stopPolling, clearRounds]);

  const handleCancel = useCallback(async () => {
    if (!job?.id) return;
    try {
      await sovitsApi.cancelJob(job.id);
      toast.info('已请求取消，正在等待当前条结束');
    } catch (error) {
      toast.error('取消失败', { description: (error as RequestError).fullMessage });
    }
  }, [job?.id]);

  // ------------------------------------------------------------------
  // 下载
  // ------------------------------------------------------------------

  const downloadFrom = useCallback((url: string, filename?: string) => {
    const href = resolveAudioUrl(url) ?? url;
    if (!filename) {
      window.open(href, '_blank');
      return;
    }
    const anchor = document.createElement('a');
    anchor.href = href;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  }, []);

  /** 单条结果的渲染（批次内共用） */
  const renderRow = (row: BatchRow) => {
    const audioHref = row.audioUrl ? resolveAudioUrl(row.audioUrl) : null;
    return (
    <div
      key={`${row.index}-${row.filename ?? 'failed'}`}
      className={cn(
        'space-y-2 rounded-lg border p-3 text-sm',
        row.ok ? 'bg-card' : 'border-destructive/40 bg-destructive/5',
      )}
    >
      <div className="flex items-start gap-3">
        <span className="w-10 shrink-0 font-mono text-xs text-muted-foreground">
          #{String(row.index + 1).padStart(3, '0')}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate">{row.text}</p>
          {row.ok ? (
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {row.filename} · {formatDuration(row.durationSec)} · {formatBytes(row.bytes)}
            </p>
          ) : (
            <p className="mt-0.5 text-[11px] text-destructive">
              {row.error}
              {row.hint ? <span className="ml-1 opacity-80">（{row.hint}）</span> : null}
            </p>
          )}
        </div>
        {row.ok && audioHref ? (
          <Button
            size="sm"
            variant="ghost"
            title="下载这条音频"
            aria-label="下载这条音频"
            onClick={() => downloadFrom(row.audioUrl as string, row.filename ?? undefined)}
          >
            <Download className="size-3.5" />
          </Button>
        ) : (
          <AlertTriangle className="size-4 shrink-0 text-destructive" />
        )}
      </div>
      {row.ok && audioHref ? (
        <SlimAudioPlayer src={audioHref} preload="metadata" hideDownload className="w-full" />
      ) : null}
    </div>
    );
  };

  /** 所有批次的汇总统计（卡片头部用） */
  const allRows = useMemo(() => rounds.entries.flatMap((entry) => entry.item.rows), [rounds.entries]);

  const stats = useMemo(() => {
    const succeeded = allRows.filter((row) => row.ok);
    const failed = allRows.filter((row) => !row.ok);
    const duration = succeeded.reduce((sum, row) => sum + row.durationSec, 0);
    return { succeeded, failed, duration };
  }, [allRows]);

  /** 每批一个条目：批内逐条结果 + 该批的 ZIP / 清单入口 */
  const roundEntries: ResultStackEntry[] = rounds.entries.map((entry) => {
    const round = entry.item;
    const okCount = round.rows.filter((row) => row.ok).length;
    return {
      id: entry.id,
      createdAt: entry.createdAt,
      title: `第 ${rounds.entries.length - rounds.entries.indexOf(entry)} 批 · ${round.rows.length} 条`,
      subtitle: `成功 ${okCount} · 失败 ${round.rows.length - okCount}`,
      summary: round.rows[0]?.text ?? '',
      content: (
        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap gap-2">
            {round.zipUrl ? (
              <Button size="sm" onClick={() => downloadFrom(round.zipUrl as string)}>
                <Package className="mr-1.5 size-3.5" />
                下载 ZIP（含音频 + 清单）
              </Button>
            ) : null}
            {round.manifestUrl ? (
              <Button size="sm" variant="outline" onClick={() => downloadFrom(round.manifestUrl as string)}>
                <Download className="mr-1.5 size-3.5" />
                JSON 清单
              </Button>
            ) : null}
          </div>
          <div className="space-y-2">{round.rows.map((row) => renderRow(row))}</div>
        </div>
      ),
    };
  });

  // ------------------------------------------------------------------
  // 渲染
  // ------------------------------------------------------------------

  return (
    <div className="space-y-5">
      {/* 批量一次几十条，跑之前先看显存够不够（门槛 3 GB，条数越多峰值越高） */}
      <ResourceBudget task="batch" />
      <SovitsServiceNotice onGoSettings={onGoSettings} />

      {/* 服务状态异常时页面照常渲染（阶段 26补10）：只补一条具体报错与重试，不再整页塌掉 */}
      {connectionError ? (
        <Alert variant="destructive">
          <Server className="size-4" />
          <AlertTitle>GPT-SoVITS 本地服务未启动</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>{connectionError}</p>
            <p className="text-xs opacity-90">
              清单与参数可以照常填写（音色列表走网关的共享音色库，不依赖本服务）；批量合成需要服务在线
              （默认 http://127.0.0.1:9881，默认停用），先用上方「直接开启」，再点「重新检测」。
            </p>
            <Button size="sm" variant="outline" onClick={() => void loadVoices()}>
              <RefreshCw className="mr-1.5 size-3.5" />
              重新检测
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {/* ---------------- 音色与文本 ---------------- */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <FileAudio className="size-4" />
            文本清单
          </CardTitle>
          <CardDescription>
            每行一条，空行自动忽略。也可以在「音色库」批量整理好素材后，直接把台词表粘贴进来，
            或把 .txt / .csv 清单文件**直接拖进这一块**。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div
              className={cn('space-y-2 rounded-lg px-1 py-1 transition', dropHighlight(listDragging))}
              {...listDropProps}
            >
              <div className="flex items-center justify-between">
                <Label htmlFor="batch-text">待合成文本</Label>
                <Badge variant="secondary" className="font-mono text-[11px]">
                  {lines.length} 条 · {text.length} 字
                </Badge>
              </div>
              <Textarea
                id="batch-text"
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder={'第一句台词\n第二句台词\n第三句台词\n…'}
                className="min-h-[220px] resize-y font-mono text-sm leading-relaxed"
              />
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept=".txt,.csv,.tsv,text/plain,text/csv"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void handleImport(file);
                    event.target.value = '';
                  }}
                />
                <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
                  <Upload className="mr-1.5 size-3.5" />
                  导入 txt / csv
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setText('')} disabled={!text}>
                  清空
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void handlePlan()} disabled={lines.length === 0}>
                  <Wand2 className="mr-1.5 size-3.5" />
                  解析清单
                </Button>
              </div>
            </div>

            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label>
                    <TermTip term="参考音色" />
                  </Label>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs"
                    onClick={openImport}
                  >
                    <Upload className="mr-1 size-3.5" />
                    导入参考音频
                  </Button>
                </div>
                <Select value={voiceId} onValueChange={setVoiceId} disabled={loadingVoices}>
                  <SelectTrigger>
                    <SelectValue placeholder={loadingVoices ? '正在加载音色库…' : '请选择音色'} />
                  </SelectTrigger>
                  <SelectContent>
                    {voices.map((voice) => (
                      <SelectItem key={voice.id} value={voice.id}>
                        <span className="flex items-center gap-2">
                          {voice.name}
                          {voice.duration_s ? (
                            <span className="text-xs text-muted-foreground">{voice.duration_s.toFixed(1)}s</span>
                          ) : null}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {voices.length === 0 && !loadingVoices ? (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    音色库为空。GPT-SoVITS 没有内置音色，请先到「音色库」导入一段 3~10 秒的参考音频。
                  </p>
                ) : null}
                {selectedVoice?.warnings?.length ? (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    {selectedVoice.warnings[0]}
                  </p>
                ) : null}
                {voices.length > 0 ? (
                  <p className="text-[11px] text-muted-foreground">
                    参考音频（含转写）来自音色库（{voices.length} 条）—— 换音色到「音色库管理」导入。
                    GPT-SoVITS 合成 = 参考音频 + GPT 权重 + SoVITS 权重；下载的 .pth 权重在下方选。
                  </p>
                ) : null}
              </div>

              <div className="space-y-2">
                <Label>
                  <TermTip term="合成语种" />
                </Label>
                <Select
                  value={textLang || 'follow'}
                  onValueChange={(value) => setTextLang(value === 'follow' ? '' : value)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="follow">跟随音色（{effectiveLang}）</SelectItem>
                    {LANGUAGES.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">
                  默认跟随音色的语种；改成别的可以做跨语言合成 —— 例如用中文音色去读日语文本。
                </p>
                {crossLingual ? (
                  <p className="flex items-start gap-1.5 rounded-lg bg-amber-500/10 p-2 text-xs text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    <span>
                      参考音频是「{langLabel(safePromptLang)}」，文本看起来是「{langLabel(textScript ?? undefined)}」——跨语种。
                      部分微调模型跨语种会提前截断（实测可能只有 0.7s）；建议换同语种参考音频，
                      或在「合成语种」里显式选对文本语种。
                    </span>
                  </p>
                ) : null}
              </div>

              <Separator />

              <div className="space-y-2">
                <Label>
                <TermTip term="文件名模板" />
              </Label>
                <Input
                  value={filenameTemplate}
                  onChange={(event) => setFilenameTemplate(event.target.value)}
                  placeholder="{index:03d}-{key}"
                />
                <p className="text-[11px] text-muted-foreground">
                  可用变量：{'{index}'}（序号）、{'{key}'}（条目 key）、{'{text}'}（文本前 20 字）
                </p>
              </div>

              <div className="flex items-center justify-between">
                <Label htmlFor="batch-zip" className="cursor-pointer text-sm">
                  打包为 ZIP
                </Label>
                <Switch id="batch-zip" checked={makeZip} onCheckedChange={setMakeZip} />
              </div>
              <div className="flex items-center justify-between">
                <Label htmlFor="batch-continue" className="cursor-pointer text-sm">
                  单条失败时继续
                </Label>
                <Switch id="batch-continue" checked={continueOnError} onCheckedChange={setContinueOnError} />
              </div>
            </div>
          </div>

          <Separator />

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label>GPT-SoVITS 权重</Label>
              <span className="text-[11px] text-muted-foreground">
                零样本 = 官方底模；微调 = 下载 / 自训权重（可只选 .pth）
              </span>
            </div>
            <SovitsWeightPicker value={weights} onChange={setWeights} />
          </div>

          <Separator />

          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => void handleStart()} disabled={busy || lines.length === 0 || !voiceId}>
              {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Play className="mr-1.5 size-4" />}
              {busy ? `合成中… 已等待 ${elapsed}s` : `开始批量合成（${lines.length} 条）`}
            </Button>
            <Button variant="outline" onClick={() => void handlePreviewOne()} disabled={busy || lines.length === 0 || !voiceId}>
              试听首条
            </Button>
            {busy ? (
              <Button variant="ghost" onClick={() => void handleCancel()}>
                <Square className="mr-1.5 size-3.5" />
                取消
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto"
              onClick={() => setShowAdvanced((prev) => !prev)}
            >
              {showAdvanced ? '收起高级参数' : '高级参数'}
            </Button>
          </div>

          {showAdvanced ? (
            <div className="grid gap-4 rounded-lg border bg-muted/30 p-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5">
                <Label className="text-xs">
                      <TermTip term="切分方式">文本切分方式</TermTip>
                    </Label>
                <Select value={splitMethod} onValueChange={setSplitMethod}>
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cut5">cut5 · 逗号级（长文本推荐）</SelectItem>
                    <SelectItem value="cut4">cut4 · 强标点</SelectItem>
                    <SelectItem value="cut3">cut3 · 英文句点</SelectItem>
                    <SelectItem value="cut2">cut2 · 标点 + 换行</SelectItem>
                    <SelectItem value="cut1">cut1 · 仅换行</SelectItem>
                    <SelectItem value="cut0">cut0 · 不切分</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {SOVITS_PARAM_SPECS.filter((spec) =>
                ['speed_factor', 'temperature', 'repetition_penalty'].includes(spec.key),
              ).map((spec) => {
                const value =
                  spec.key === 'speed_factor' ? speed : spec.key === 'temperature' ? temperature : repetitionPenalty;
                const setter =
                  spec.key === 'speed_factor' ? setSpeed : spec.key === 'temperature' ? setTemperature : setRepetitionPenalty;
                return (
                  <div key={spec.key} className="space-y-1.5">
                    <Label className="text-xs" title={spec.hint}>
                      {spec.label}
                    </Label>
                    <Input
                      type="number"
                      className="h-9"
                      value={value}
                      min={spec.min}
                      max={spec.max}
                      step={spec.step}
                      onChange={(event) => {
                        const next = Number(event.target.value);
                        if (Number.isFinite(next)) setter(next);
                      }}
                    />
                    <p className="text-[11px] leading-snug text-muted-foreground">{spec.hint}</p>
                  </div>
                );
              })}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* ---------------- 进度 ---------------- */}
      {job ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              {job.state === 'running' || job.state === 'queued' ? (
                <Loader2 className="size-4 animate-spin" />
              ) : job.state === 'succeeded' ? (
                <CheckCircle2 className="size-4 text-emerald-500" />
              ) : (
                <XCircle className="size-4 text-destructive" />
              )}
              任务进度
              <Badge variant="outline" className="ml-auto font-mono text-[11px]">
                {stateLabel(job.state)}
              </Badge>
            </CardTitle>
            <CardDescription>{job.message || '等待调度'}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Progress value={Math.round(job.progress * 100)} />
            <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
              <span>进度 {Math.round(job.progress * 100)}%</span>
              <span>已耗时 {(job.elapsed_ms / 1000).toFixed(1)}s</span>
              {job.logs?.length ? <span>日志 {job.log_count ?? job.logs.length} 行</span> : null}
            </div>
            {expanded && job.logs?.length ? (
              <pre className="scrollbar-thin max-h-64 overflow-auto rounded-md bg-muted/50 p-3 text-[11px] leading-relaxed">
                {job.logs.slice(-60).map((line) => `[${line.level}] ${line.text}`).join('\n')}
              </pre>
            ) : null}
            {job.logs?.length ? (
              <Button size="sm" variant="ghost" onClick={() => setExpanded((prev) => !prev)}>
                {expanded ? '收起日志' : '查看日志'}
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* ---------------- 结果（按批次倒序保留） ---------------- */}
      {rounds.entries.length > 0 ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <FileSpreadsheet className="size-4" />
              合成结果
            </CardTitle>
            <CardDescription>
              {rounds.entries.length} 批 · 成功 {stats.succeeded.length} 条 · 失败 {stats.failed.length} 条 ·
              总时长 {formatDuration(stats.duration)}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* 结果会跨页面与刷新保留，所以必须给出清空的入口，
                否则上一次的几十条会一直挂在页面上 */}
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="ghost"
                className="ml-auto"
                onClick={handleClearResults}
                disabled={busy}
              >
                <XCircle className="mr-1.5 size-3.5" />
                清空全部批次
              </Button>
            </div>

            <ResultStack entries={roundEntries} onRemove={rounds.remove} onClear={rounds.clear} empty={null} />
          </CardContent>
        </Card>
      ) : null}

      {/* ---------------- 参考音频就地导入 ---------------- */}
      {/* key 让关闭时直接卸载：Radix 的 exit 动画在程序化关闭时偶发收不到 animationend，
          会把已关闭的弹窗留在 DOM 里（保存成功后看起来像没关） */}
      <Dialog key={importOpen ? 'open' : 'closed'} open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>导入参考音频</DialogTitle>
            <DialogDescription>
              3~10 秒干净人声 + 逐字转写；保存后自动选中。数据写入共享音色库，音色库管理页也能看到。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="batch-voice-name">音色名称</Label>
              <Input
                id="batch-voice-name"
                value={importName}
                onChange={(event) => setImportName(event.target.value)}
                placeholder="例如：仁菜-旁白"
              />
            </div>

            <div
              className={cn('space-y-2 rounded-lg border border-dashed p-3', dropHighlight(importDragging))}
              {...importDropProps}
            >
              <Label>参考音频（可拖文件进来）</Label>
              <input
                ref={importFileRef}
                type="file"
                accept={AUDIO_ACCEPT}
                className="hidden"
                onChange={(event) => {
                  const next = event.target.files?.[0] ?? null;
                  setImportFile(next);
                  if (next) {
                    setImportPath('');
                    setImportName((prev) => prev || next.name.replace(/\.[^.]+$/, ''));
                  }
                  event.target.value = '';
                }}
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => importFileRef.current?.click()}>
                  <Upload className="mr-1.5 size-3.5" />
                  选择音频文件
                </Button>
                {importFile ? (
                  <span className="text-xs text-muted-foreground">
                    {importFile.name} · {formatBytes(importFile.size)}
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">未选择</span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">支持 wav / mp3 / flac 等；建议 3~10 秒、干净、无 BGM。</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="batch-voice-path">或引用磁盘上已有的文件（不复制）</Label>
              <Input
                id="batch-voice-path"
                value={importPath}
                onChange={(event) => {
                  setImportPath(event.target.value);
                  if (event.target.value) setImportFile(null);
                }}
                placeholder="例如 D:\\素材\\仁菜.wav"
                disabled={Boolean(importFile)}
              />
              <p className="text-[11px] text-muted-foreground">本机绝对路径；与上传二选一</p>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="batch-voice-prompt">参考文本（逐字转写）</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-xs"
                  disabled={(!importFile && !importPath.trim()) || transcribingImport}
                  onClick={() => void handleImportTranscribe()}
                >
                  {transcribingImport ? (
                    <Loader2 className="mr-1 size-3 animate-spin" />
                  ) : (
                    <Sparkles className="mr-1 size-3" />
                  )}
                  智能转写
                </Button>
              </div>
              <Textarea
                id="batch-voice-prompt"
                value={importPrompt}
                onChange={(event) => setImportPrompt(event.target.value)}
                placeholder="这段音频里实际说了什么，就写什么"
                className="min-h-[72px]"
              />
              <p className="text-[11px] text-muted-foreground">必须与音频逐字一致；语言选错会导致合成提前截断。</p>
            </div>

            <div className="space-y-2">
              <Label>参考音频语种</Label>
              <Select value={importLang} onValueChange={setImportLang}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LANGUAGES.filter((item) => item.id !== 'auto').map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setImportOpen(false)} disabled={importing}>
              取消
            </Button>
            <Button onClick={() => void handleImportVoice()} disabled={importing || (!importFile && !importPath.trim())}>
              {importing ? (
                <Loader2 className="mr-1.5 size-4 animate-spin" />
              ) : (
                <Upload className="mr-1.5 size-4" />
              )}
              保存并选用
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function stateLabel(state: SovitsJobState): string {
  switch (state) {
    case 'queued':
      return '排队中';
    case 'running':
      return '执行中';
    case 'succeeded':
      return '已完成';
    case 'cancelled':
      return '已取消';
    default:
      return '失败';
  }
}
