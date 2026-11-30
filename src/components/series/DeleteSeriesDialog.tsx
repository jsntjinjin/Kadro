import { useEffect, useState } from "react";
import { vaultAssetUrl } from "@/lib/tauri-api";
import type { SeriesDeleteSummary } from "@/types";
import { Button } from "@/components/ui/Button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";

interface DeleteSeriesDialogProps {
  summary: SeriesDeleteSummary | null;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: (seriesId: string) => Promise<void>;
}

export function DeleteSeriesDialog({
  summary,
  deleting,
  onCancel,
  onConfirm,
}: DeleteSeriesDialogProps) {
  const [acknowledged, setAcknowledged] = useState(false);

  useEffect(() => {
    setAcknowledged(false);
  }, [summary?.series_id]);

  const extraAssetCount =
    summary && summary.asset_count > summary.sample_thumbs.length
      ? summary.asset_count - summary.sample_thumbs.length
      : 0;

  return (
    <Dialog
      open={Boolean(summary)}
      onOpenChange={(open) => {
        if (!open && !deleting) onCancel();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>确认彻底删除套图</DialogTitle>
          <DialogDescription>
            {summary && summary.asset_count > 0
              ? `将永久删除该套图规划、全部 ${summary.page_count} 个分镜页面以及其下已生成的 ${summary.asset_count} 张图片（含历史版本、本地原图与缩略图），此操作无法撤销。`
              : `将永久删除该套图规划及全部 ${summary?.page_count ?? 0} 个分镜页面（当前尚未生成图片），此操作无法撤销。`}
          </DialogDescription>
        </DialogHeader>

        {summary && (
          <div className="space-y-4">
            <div className="space-y-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
              <div className="min-w-0 text-xs">
                <div className="truncate font-medium text-[var(--text-primary)]">
                  {summary.title || "未命名套图"}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {summary.page_count} 个分镜页 · {summary.asset_count} 张已生成图片
                </div>
              </div>

              {summary.sample_thumbs.length > 0 && (
                <div className="flex items-center gap-2 pt-0.5">
                  {summary.sample_thumbs.map((thumb, idx) => (
                    <img
                      key={`${thumb}-${idx}`}
                      src={vaultAssetUrl(thumb)}
                      alt={`${summary.title}-${idx + 1}`}
                      className="h-12 w-12 shrink-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] object-cover"
                    />
                  ))}
                  {extraAssetCount > 0 && (
                    <div className="flex h-12 min-w-12 items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs font-medium text-[var(--text-muted)]">
                      +{extraAssetCount}
                    </div>
                  )}
                </div>
              )}
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs select-none">
              <input
                type="checkbox"
                checked={acknowledged}
                disabled={deleting}
                onChange={(e) => setAcknowledged(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer accent-[var(--status-danger)]"
              />
              <span className="leading-relaxed text-[var(--text-primary)]">
                {summary.asset_count > 0
                  ? `我确认彻底删除该套图及其下已生成的 ${summary.asset_count} 张图片（含本地文件，无法恢复）`
                  : "我确认彻底删除该套图及其全部分镜规划（无法恢复）"}
              </span>
            </label>

            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={deleting} onClick={onCancel}>
                取消
              </Button>
              <Button
                variant="danger"
                disabled={!acknowledged || deleting}
                onClick={() => void onConfirm(summary.series_id)}
              >
                {deleting ? "删除中..." : "确认彻底删除"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
