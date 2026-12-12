import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { useI18n } from "@/i18n";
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
  const { t } = useI18n();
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
        <DialogHeader icon={Trash2}>
          <DialogTitle>{t("series.deleteDialog.title")}</DialogTitle>
          <DialogDescription>
            {summary && summary.asset_count > 0
              ? t("series.deleteDialog.descWithAssets", {
                  pages: summary.page_count,
                  assets: summary.asset_count,
                })
              : t("series.deleteDialog.descNoAssets", { pages: summary?.page_count ?? 0 })}
          </DialogDescription>
        </DialogHeader>

        {summary && (
          <div className="dialog-body space-y-5">
            <div className="space-y-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
              <div className="min-w-0 text-xs">
                <div className="truncate font-medium text-[var(--text-primary)]">
                  {summary.title || t("common.untitledSeries")}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {t("series.deleteDialog.summary", {
                    pages: summary.page_count,
                    assets: summary.asset_count,
                  })}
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
                  ? t("series.deleteDialog.confirmWithAssets", { assets: summary.asset_count })
                  : t("series.deleteDialog.confirmNoAssets")}
              </span>
            </label>

            <div className="dialog-actions">
              <Button variant="secondary" disabled={deleting} onClick={onCancel}>
                {t("common.cancel")}
              </Button>
              <Button
                variant="danger"
                disabled={!acknowledged || deleting}
                onClick={() => void onConfirm(summary.series_id)}
              >
                {deleting
                  ? t("series.deleteDialog.deleting")
                  : t("series.deleteDialog.confirmBtn")}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
