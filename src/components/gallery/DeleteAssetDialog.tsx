import { Trash2 } from "lucide-react";
import { useI18n } from "@/i18n";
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
  const { t } = useI18n();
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
            t("gallery.deleteAsset.untitled"),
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
        <DialogHeader icon={Trash2}>
          <DialogTitle>{target?.dialogTitle || t("gallery.deleteAsset.title")}</DialogTitle>
          <DialogDescription>
            {target?.dialogDescription || t("gallery.deleteAsset.desc")}
          </DialogDescription>
        </DialogHeader>

        {target && (
          <div className="dialog-body space-y-5">
            <div className="flex items-center gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
              {target.thumbPath ? (
                <img
                  src={vaultAssetUrl(target.thumbPath)}
                  alt={target.title}
                  className="h-14 w-14 shrink-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] object-cover"
                />
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded border border-dashed border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[10px] text-[var(--text-muted)]">
                  {t("gallery.card.pending")}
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

            <div className="dialog-actions">
              <Button variant="secondary" disabled={deleting} onClick={onCancel}>
                {t("common.cancel")}
              </Button>
              <Button
                variant="danger"
                disabled={deleting}
                onClick={() => void onConfirm(target.assetId)}
              >
                {deleting
                  ? t("gallery.deleteAsset.deleting")
                  : target.confirmLabel || t("gallery.deleteAsset.confirm")}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
