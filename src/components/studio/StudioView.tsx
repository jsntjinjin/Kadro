import { useEffect, useState } from "react";
import { ArrowRight, Heart, Images, Sparkles, Trash2 } from "lucide-react";
import { useI18n } from "@/i18n";
import { dimensionsToWeight } from "@/lib/masonry";
import { vaultAssetUrl } from "@/lib/tauri-api";
import { useGalleryStore } from "@/stores/galleryStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useStudioStore } from "@/stores/studioStore";
import type { GalleryItem, ReferenceImageSlot } from "@/types";
import { DeleteAssetDialog } from "@/components/gallery/DeleteAssetDialog";
import { MasonryGrid } from "@/components/ui/MasonryGrid";
import { Badge, TooltipProvider } from "@/components/ui/Primitives";
import { PackPicker } from "@/components/packs/PackPicker";
import { ParamPanel } from "./ParamPanel";
import { PolishDrawer } from "./PolishDrawer";
import { PromptWorkbench } from "./PromptWorkbench";
import { RecipeBar } from "./RecipeBar";
import { ReferenceSlots } from "./ReferenceSlots";
import { StudioAssetPreviewDialog } from "./StudioAssetPreviewDialog";

export function StudioView() {
  const { t } = useI18n();
  const {
    recentItems,
    stackSeries,
    loadGallery,
    toggleFavorite,
    deleteAsset,
    setSelectedItem,
    setSelectedStackSeriesId,
  } = useGalleryStore();
  const { initialized, models, settings, setActiveTab, pushToast } = useSettingsStore();
  const { syncDefaultModels, remixFromGeneration, addReferenceSlot } = useStudioStore.getState();
  const [previewAssetId, setPreviewAssetId] = useState<string | null>(null);
  const [pendingDeleteItem, setPendingDeleteItem] = useState<GalleryItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    void loadGallery();
  }, []);

  useEffect(() => {
    syncDefaultModels();
  }, [
    initialized,
    models,
    settings.default_prompt_model_id,
    settings.default_image_model_id,
    settings.default_prompt_lang,
    syncDefaultModels,
  ]);

  const handleOpenInGallery = (item: GalleryItem) => {
    if (stackSeries && item.series_id) {
      setSelectedStackSeriesId(item.series_id);
    } else {
      setSelectedStackSeriesId(null);
    }
    setSelectedItem(item);
    setActiveTab("gallery");
  };

  const handleUseAsReference = (item: GalleryItem) => {
    const slot: ReferenceImageSlot = {
      id: crypto.randomUUID(),
      role: "subject",
      source: "vault",
      local_path: item.asset.file_path,
      pack_id: null,
      pack_item_id: item.asset.id,
      label: item.generation.raw_prompt.slice(0, 18) || t("studio.recent.artworkRefFallback"),
    };
    addReferenceSlot(slot);
    pushToast("success", t("studio.toast.addedArtworkRef"));
  };

  const handleConfirmDelete = async (assetId: string) => {
    setDeleting(true);
    try {
      const idx = recentItems.findIndex((it) => it.asset.id === assetId);
      const nextFallbackId =
        previewAssetId === assetId
          ? (recentItems[idx + 1]?.asset.id ?? recentItems[idx - 1]?.asset.id ?? null)
          : previewAssetId;
      await deleteAsset(assetId);
      setPendingDeleteItem(null);
      if (previewAssetId === assetId) {
        setPreviewAssetId(nextFallbackId);
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <TooltipProvider delayDuration={250}>
    <div className="flex h-full overflow-hidden">
      {/* Main Left Column */}
      <div className="min-w-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden p-5">
        <RecipeBar />
        <PromptWorkbench />
        <ReferenceSlots />

        {/* Recent Results Strip */}
        <div className="atelier-panel rounded-2xl p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                <Images className="h-3.5 w-3.5" />
              </span>
              <span className="text-xs font-semibold tracking-tight text-[var(--text-primary)]">
                {t("studio.recent.title", { count: recentItems.length })}
              </span>
              {recentItems.length > 0 && (
                <Badge>{recentItems.length}</Badge>
              )}
            </div>
            <button
              type="button"
              onClick={() => setActiveTab("gallery")}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {t("studio.recent.viewGallery")}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {recentItems.length === 0 ? (
            <div className="atelier-grid-bg flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--border-subtle)] py-8 text-center text-xs text-[var(--text-muted)]">
              <Sparkles className="h-4 w-4 text-[var(--accent)] opacity-75" />
              <span>{t("studio.recent.empty")}</span>
            </div>
          ) : (
            <MasonryGrid
              items={recentItems}
              getKey={(item) => item.asset.id}
              minColumnWidth={164}
              maxColumns={10}
              minColumns={2}
              gap={12}
              getItemWeight={(item) =>
                dimensionsToWeight(item.asset.width, item.asset.height, 1)
              }
              renderItem={(item) => (
                <div className="group relative overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] shadow-xs transition-all duration-200 hover:border-[var(--border-strong)] hover:shadow-md">
                  <img
                    src={vaultAssetUrl(item.asset.thumb_path)}
                    alt={item.generation.raw_prompt}
                    loading="lazy"
                    style={
                      item.asset.width && item.asset.height
                        ? { aspectRatio: `${item.asset.width} / ${item.asset.height}` }
                        : undefined
                    }
                    onClick={() => setPreviewAssetId(item.asset.id)}
                    className="block h-auto w-full cursor-pointer object-cover transition-transform duration-300 group-hover:scale-[1.035]"
                  />
                  <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/85 via-black/45 to-transparent p-2 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => remixFromGeneration(item.generation)}
                      className="rounded-md bg-[var(--accent)] px-2 py-0.5 text-[10px] font-semibold text-white shadow-sm transition-colors hover:bg-[var(--accent-hover)] cursor-pointer"
                    >
                      {t("studio.recent.remix")}
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void toggleFavorite(item.asset.id)}
                        className="rounded-full bg-black/50 p-1 text-white backdrop-blur-xs transition-colors hover:bg-black/75 cursor-pointer"
                        aria-pressed={item.asset.is_favorite}
                        title={item.asset.is_favorite ? t("studio.preview.favorited") : t("studio.preview.favorite")}
                      >
                        <Heart
                          className={`h-3.5 w-3.5 ${
                            item.asset.is_favorite ? "fill-rose-400 text-rose-400" : ""
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteItem(item)}
                        className="rounded-full bg-black/50 p-1 text-white backdrop-blur-xs transition-colors hover:bg-[var(--status-danger)] cursor-pointer"
                        title={t("studio.recent.delete")}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            />
          )}
        </div>
      </div>

      {/* Right Parameter Sidebar */}
      <aside className="w-[344px] shrink-0 overflow-y-auto overflow-x-hidden border-l border-[var(--border-subtle)] bg-[var(--bg-surface)]/45 p-4">
        <ParamPanel />
      </aside>

      <PolishDrawer />
      <PackPicker />
      <StudioAssetPreviewDialog
        items={recentItems}
        activeAssetId={previewAssetId}
        onChangeAssetId={setPreviewAssetId}
        onRemix={(item) => remixFromGeneration(item.generation)}
        onUseAsReference={handleUseAsReference}
        onToggleFavorite={(assetId) => void toggleFavorite(assetId)}
        onRequestDelete={(item) => setPendingDeleteItem(item)}
        onOpenInGallery={handleOpenInGallery}
      />
      <DeleteAssetDialog
        item={pendingDeleteItem}
        deleting={deleting}
        onCancel={() => setPendingDeleteItem(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
    </TooltipProvider>
  );
}
