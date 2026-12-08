import { useEffect, useState } from "react";
import { ArrowRight, Heart, Trash2 } from "lucide-react";
import { useI18n } from "@/i18n";
import { dimensionsToWeight } from "@/lib/masonry";
import { vaultAssetUrl } from "@/lib/tauri-api";
import { useGalleryStore } from "@/stores/galleryStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useStudioStore } from "@/stores/studioStore";
import type { GalleryItem, ReferenceImageSlot } from "@/types";
import { DeleteAssetDialog } from "@/components/gallery/DeleteAssetDialog";
import { MasonryGrid } from "@/components/ui/MasonryGrid";
import { PackQuickDrawer } from "./PackQuickDrawer";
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
  const { syncDefaultModels, remixFromGeneration, addReferenceSlot } = useStudioStore();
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
    <div className="flex h-full overflow-hidden">
      {/* Main Left Column */}
      <div className="min-w-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden p-4">
        <RecipeBar />
        <PromptWorkbench />
        <ReferenceSlots />

        {/* Recent Results Strip */}
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              {t("studio.recent.title", { count: recentItems.length })}
            </span>
            <button
              type="button"
              onClick={() => setActiveTab("gallery")}
              className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {t("studio.recent.viewGallery")}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {recentItems.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--text-muted)]">
              {t("studio.recent.empty")}
            </div>
          ) : (
            <MasonryGrid
              items={recentItems}
              getKey={(item) => item.asset.id}
              minColumnWidth={160}
              maxColumns={10}
              minColumns={2}
              gap={10}
              getItemWeight={(item) =>
                dimensionsToWeight(item.asset.width, item.asset.height, 1)
              }
              renderItem={(item) => (
                <div className="group relative overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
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
                    className="block h-auto w-full cursor-pointer object-cover transition-transform duration-200 group-hover:scale-105"
                  />
                  <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 to-transparent p-1.5 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => remixFromGeneration(item.generation)}
                      className="rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-medium text-black cursor-pointer"
                    >
                      {t("studio.recent.remix")}
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void toggleFavorite(item.asset.id)}
                        className="text-white cursor-pointer"
                        title={t("studio.recent.favorite")}
                      >
                        <Heart
                          className={`h-3.5 w-3.5 ${item.asset.is_favorite ? "fill-white" : ""}`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteItem(item)}
                        className="text-white hover:text-[var(--status-danger)] cursor-pointer"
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
      <aside className="w-80 shrink-0 overflow-y-auto overflow-x-hidden border-l border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
        <ParamPanel />
      </aside>

      <PolishDrawer />
      <PackQuickDrawer />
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
  );
}
