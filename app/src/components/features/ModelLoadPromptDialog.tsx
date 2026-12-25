import { Flame, Loader2, Play, TriangleAlert } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface ModelLoadPromptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  modelName: string;
  title?: string;
  reason?: string;
  requiredVramMb?: number | null;
  busy?: boolean;
  onWarmupOnly?: () => void;
  onLoadAndSynth: () => void;
}

/**
 * 点击合成但模型尚未载入显存（或与已加载变体不一致）时的统一确认弹窗。
 * 避免用户误以为「点了没反应」或后台静默触发数十秒冷启动与仲裁让位。
 */
export function ModelLoadPromptDialog({
  open,
  onOpenChange,
  modelName,
  title,
  reason,
  requiredVramMb,
  busy = false,
  onWarmupOnly,
  onLoadAndSynth,
}: ModelLoadPromptDialogProps) {
  const vramHint =
    requiredVramMb != null && requiredVramMb > 0
      ? `预计占用约 ${(requiredVramMb / 1024).toFixed(1)} GB 显存`
      : '将占用数 GB 显存';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TriangleAlert className="size-4 text-amber-600 dark:text-amber-400" />
            {title ?? `${modelName} 尚未载入显存`}
          </DialogTitle>
          <DialogDescription>
            {reason ?? `当前 ${modelName} 尚未加载到 GPU 显存中，直接合成会触发自动加载。`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2.5 text-xs text-muted-foreground">
          <p>
            • <span className="font-medium text-foreground">{vramHint}</span>，加载通常需要约{' '}
            <span className="font-medium text-foreground">10~60 秒</span>。
          </p>
          <p>• 载入时资源仲裁器会自动卸载本系统内其它服务的常驻模型以腾出显存。</p>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          {onWarmupOnly ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => {
                onOpenChange(false);
                onWarmupOnly();
              }}
            >
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Flame className="size-3.5" />}
              仅载入显存
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => {
              onOpenChange(false);
              onLoadAndSynth();
            }}
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
            自动载入并合成
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
