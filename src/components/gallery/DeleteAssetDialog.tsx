import { vaultAssetUrl } from "@/lib/tauri-api";
import type { GalleryItem } from "@/types";
import { Button } from "@/components/ui/Button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";

export interface DeleteAssetPreview {
  assetId: string;
  thumbPath?: string | null;
  title: string;
  subtitle?: string;
  dialogTitle?: string;
  dialogDescription?: string;
  confirmLabel?: string;
}

interface DeleteAssetDialogProps {
  item?: GalleryItem | null;
  preview?: DeleteAssetPreview | null;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: (assetId: string) => Promise<void>;
}

export function DeleteAssetDialog({
  item,
  preview,
  deleting,
  onCancel,
  onConfirm,
}: DeleteAssetDialogProps) {
  const target: DeleteAssetPreview | null = preview
    ? preview
    : item
      ? {
          assetId: item.asset.id,
          thumbPath: item.asset.thumb_path,
          title:
            item.series_page_title ||
            item.generation.raw_prompt ||
            item.generation.refined_prompt ||
            "未命名作品",
          subtitle: `${item.generation.image_model_id}${item.series_title ? ` · ${item.series_title}` : ""}`,
        }
      : null;

  return (
    <Dialog
      open={Boolean(target)}
      onOpenChange={(open) => {
        if (!open && !deleting) onCancel();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{target?.dialogTitle || "确认删除图片"}</DialogTitle>
          <DialogDescription>
            {target?.dialogDescription ||
              "将同时删除本地原图、缩略图及作品库记录，此操作无法撤销。"}
          </DialogDescription>
        </DialogHeader>

        {target && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
              {target.thumbPath ? (
                <img
                  src={vaultAssetUrl(target.thumbPath)}
                  alt={target.title}
                  className="h-14 w-14 shrink-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] object-cover"
                />
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded border border-dashed border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[10px] text-[var(--text-muted)]">
                  待生成
                </div>
              )}
              <div className="min-w-0 flex-1 text-xs">
                <div className="line-clamp-2 font-medium text-[var(--text-primary)]">
                  {target.title}
                </div>
                {target.subtitle && (
                  <div className="mt-1 truncate text-[11px] text-[var(--text-muted)]">
                    {target.subtitle}
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={deleting} onClick={onCancel}>
                取消
              </Button>
              <Button
                variant="danger"
                disabled={deleting}
                onClick={() => void onConfirm(target.assetId)}
              >
                {deleting ? "删除中..." : target.confirmLabel || "确认删除"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
