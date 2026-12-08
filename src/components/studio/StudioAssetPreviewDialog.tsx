import { useEffect, useMemo, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Heart,
  ImagePlus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useI18n } from "@/i18n";
import { formatAppError } from "@/i18n/errorTranslator";
import { api, vaultAssetUrl } from "@/lib/tauri-api";
import { useSettingsStore } from "@/stores/settingsStore";
import type { GalleryItem, GenerationParams } from "@/types";
import { Button } from "@/components/ui/Button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Badge } from "@/components/ui/Primitives";

interface StudioAssetPreviewDialogProps {
  items: GalleryItem[];
  activeAssetId: string | null;
  onChangeAssetId: (assetId: string | null) => void;
  onRemix: (item: GalleryItem) => void;
  onUseAsReference: (item: GalleryItem) => void;
  onToggleFavorite: (assetId: string) => void;
  onRequestDelete: (item: GalleryItem) => void;
  onOpenInGallery: (item: GalleryItem) => void;
}

function parseParamsSafe(raw: string): Partial<GenerationParams> {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Partial<GenerationParams>;
    }
  } catch {
    // ignore malformed params JSON
  }
  return {};
}

export function StudioAssetPreviewDialog({
  items,
  activeAssetId,
  onChangeAssetId,
  onRemix,
  onUseAsReference,
  onToggleFavorite,
  onRequestDelete,
  onOpenInGallery,
}: StudioAssetPreviewDialogProps) {
  const { locale, t } = useI18n();
  const { pushToast } = useSettingsStore();
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const currentIndex = useMemo(() => {
    if (!activeAssetId) return -1;
    return items.findIndex((it) => it.asset.id === activeAssetId);
  }, [items, activeAssetId]);

  const currentItem = currentIndex >= 0 ? items[currentIndex] : null;

  useEffect(() => {
    if (activeAssetId && currentIndex === -1) {
      onChangeAssetId(null);
    }
  }, [activeAssetId, currentIndex, onChangeAssetId]);

  useEffect(() => {
    setCopiedPrompt(false);
  }, [activeAssetId]);

  const stepItem = (delta: number) => {
    if (items.length <= 1 || currentIndex < 0) return;
    const nextIdx = (currentIndex + delta + items.length) % items.length;
    onChangeAssetId(items[nextIdx].asset.id);
  };

  useEffect(() => {
    if (!currentItem) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepItem(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepItem(1);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [currentItem, currentIndex, items]);

  const params = useMemo(
    () => (currentItem ? parseParamsSafe(currentItem.generation.params_json) : {}),
    [currentItem],
  );

  const primaryPrompt = currentItem
    ? currentItem.generation.refined_prompt.trim() || currentItem.generation.raw_prompt.trim()
    : "";
  const rawIdea = currentItem?.generation.raw_prompt.trim() ?? "";
  const hasDistinctRawIdea = Boolean(
    currentItem &&
      currentItem.generation.refined_prompt.trim() &&
      rawIdea &&
      rawIdea !== currentItem.generation.refined_prompt.trim(),
  );

  const handleCopyPrompt = async () => {
    if (!primaryPrompt) return;
    try {
      await navigator.clipboard.writeText(primaryPrompt);
      setCopiedPrompt(true);
      pushToast("success", t("studio.toast.promptCopied"));
      setTimeout(() => setCopiedPrompt(false), 1600);
    } catch (err) {
      pushToast("error", t("studio.toast.copyFailed", { error: formatAppError(err) }));
    }
  };

  const handleCopyImage = async () => {
    if (!currentItem) return;
    try {
      await api.copyAssetToClipboard(currentItem.asset.id);
      pushToast("success", t("studio.toast.imageCopied"));
    } catch (err) {
      pushToast("error", t("studio.toast.copyFailed", { error: formatAppError(err) }));
    }
  };

  const handleExport = async () => {
    if (!currentItem) return;
    const ext = currentItem.asset.mime_type.split("/")[1] || "png";
    const target = await save({
      defaultPath: `kadro-${currentItem.asset.id.slice(0, 8)}.${ext}`,
      filters: [{ name: "Image", extensions: [ext, "png", "jpg", "webp"] }],
    });
    if (!target) return;
    try {
      await api.exportAsset(currentItem.asset.id, target);
      pushToast("success", t("studio.toast.exported"));
    } catch (err) {
      pushToast("error", t("studio.toast.exportFailed", { error: formatAppError(err) }));
    }
  };

  const formatExt = currentItem?.asset.mime_type.split("/")[1]?.toUpperCase();

  return (
    <Dialog
      open={Boolean(currentItem)}
      onOpenChange={(open) => {
        if (!open) onChangeAssetId(null);
      }}
    >
      <DialogContent className="flex h-[82vh] max-h-[760px] w-[92vw] max-w-4xl flex-col overflow-hidden p-0">
        {currentItem ? (
          <>
            <DialogHeader className="atelier-header mb-0 shrink-0 px-5 py-3.5 pr-12">
              <DialogTitle className="flex flex-wrap items-center gap-2 text-base">
                <span>{t("studio.preview.title")}</span>
                {items.length > 1 ? (
                  <span className="text-xs font-normal text-[var(--text-muted)]">
                    {currentIndex + 1} / {items.length}
                  </span>
                ) : null}
              </DialogTitle>
              <DialogDescription className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {currentItem.asset.width && currentItem.asset.height ? (
                  <Badge>
                    {currentItem.asset.width} × {currentItem.asset.height}
                  </Badge>
                ) : null}
                {params.size ? (
                  <Badge>{t("studio.preview.ratioBadge", { size: params.size })}</Badge>
                ) : null}
                {params.resolution ? <Badge>{params.resolution}</Badge> : null}
                {params.quality ? <Badge>{params.quality}</Badge> : null}
                {formatExt ? <Badge>{formatExt}</Badge> : null}
                {currentItem.generation.image_model_id ? (
                  <Badge>{currentItem.generation.image_model_id}</Badge>
                ) : null}
                <span className="text-[11px] text-[var(--text-muted)]">
                  {new Date(currentItem.asset.created_at).toLocaleString(
                    locale === "en" ? "en-US" : "zh-CN",
                  )}
                </span>
              </DialogDescription>
            </DialogHeader>

            <div className="grid min-h-0 flex-1 overflow-hidden md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
              {/* Left: Full Image + Prev/Next */}
              <div className="atelier-grid-bg relative flex min-h-0 items-center justify-center overflow-hidden border-b border-[var(--border-subtle)] p-5 md:border-b-0 md:border-r">
                {items.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => stepItem(-1)}
                    title={t("studio.preview.prevKey")}
                    className="absolute left-3.5 z-10 rounded-full border border-white/15 bg-black/65 p-2 text-white backdrop-blur-md transition-colors hover:bg-black/85 cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                ) : null}

                <img
                  src={vaultAssetUrl(currentItem.asset.file_path)}
                  alt={currentItem.generation.raw_prompt}
                  className="max-h-full max-w-full rounded-xl object-contain shadow-2xl"
                />

                {items.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => stepItem(1)}
                    title={t("studio.preview.nextKey")}
                    className="absolute right-3.5 z-10 rounded-full border border-white/15 bg-black/65 p-2 text-white backdrop-blur-md transition-colors hover:bg-black/85 cursor-pointer"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                ) : null}
              </div>

              {/* Right: Prompt & Quick Actions */}
              <div className="flex min-h-0 flex-col overflow-hidden bg-[var(--bg-surface)]">
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
                  <div className="flex flex-col rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3.5">
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                        {t("studio.preview.promptTitle")}
                      </span>
                      {primaryPrompt ? (
                        <button
                          type="button"
                          onClick={() => void handleCopyPrompt()}
                          className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          {copiedPrompt ? (
                            <>
                              <Check className="h-3 w-3 text-[var(--status-success)]" />
                              {t("common.copied")}
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              {t("common.copy")}
                            </>
                          )}
                        </button>
                      ) : null}
                    </div>
                    <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-[var(--text-primary)]">
                      {primaryPrompt || t("studio.preview.emptyPrompt")}
                    </p>
                  </div>

                  {hasDistinctRawIdea ? (
                    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
                      <div className="mb-1 text-[10px] font-medium text-[var(--text-muted)]">
                        {t("studio.preview.rawIdea")}
                      </div>
                      <p className="whitespace-pre-wrap break-words text-[11px] leading-relaxed text-[var(--text-secondary)]">
                        {rawIdea}
                      </p>
                    </div>
                  ) : null}
                </div>

                <div className="shrink-0 space-y-2 border-t border-[var(--border-subtle)] p-3.5">
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        onRemix(currentItem);
                        onChangeAssetId(null);
                      }}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {t("studio.preview.remix")}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        onUseAsReference(currentItem);
                        onChangeAssetId(null);
                      }}
                    >
                      <ImagePlus className="h-3.5 w-3.5" />
                      {t("studio.preview.useAsRef")}
                    </Button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="secondary" size="sm" onClick={() => void handleCopyImage()}>
                      <Copy className="h-3.5 w-3.5" />
                      {t("studio.preview.copyImage")}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => void handleExport()}>
                      <Download className="h-3.5 w-3.5" />
                      {t("studio.preview.export")}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onToggleFavorite(currentItem.asset.id)}
                    >
                      <Heart
                        className={`h-3.5 w-3.5 ${currentItem.asset.is_favorite ? "fill-current" : ""}`}
                      />
                      {currentItem.asset.is_favorite
                        ? t("studio.preview.favorited")
                        : t("studio.preview.favorite")}
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => onRequestDelete(currentItem)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {t("common.delete")}
                    </Button>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onChangeAssetId(null);
                        onOpenInGallery(currentItem);
                      }}
                      className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {t("studio.preview.openInGallery")}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    <Button variant="ghost" size="sm" onClick={() => onChangeAssetId(null)}>
                      {t("common.close")}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
