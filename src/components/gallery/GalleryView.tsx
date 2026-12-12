import { useEffect, useMemo, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  GitBranch,
  Heart,
  History,
  Layers,
  LayoutGrid,
  Loader2,
  Maximize2,
  Play,
  RotateCcw,
  Search,
  Trash2,
  Wand2,
} from "lucide-react";
import { useI18n } from "@/i18n";
import {
  getPageRoleLabel,
  getReferenceRoleLabel,
  localizeDefaultRefLabel,
} from "@/i18n/domainHelpers";
import { formatAppError } from "@/i18n/errorTranslator";
import {
  buildGalleryModalSteps,
  countGalleryImages,
  galleryPageItem,
  groupGalleryEntries,
  type GalleryFilterType,
} from "@/lib/gallery-grouping";
import { dimensionsToWeight } from "@/lib/masonry";
import {
  api,
  referenceSlotImageUrl,
  referenceSlotThumbUrl,
  vaultAssetUrl,
} from "@/lib/tauri-api";
import { cn, formatBytes, formatTimestamp } from "@/lib/utils";
import { galleryPageSize, useGalleryStore } from "@/stores/galleryStore";
import { parseJsonSafe, useSeriesStore } from "@/stores/seriesStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useStudioStore } from "@/stores/studioStore";
import type {
  GalleryItem,
  GenerationRecord,
  PromptTurn,
  ReferenceImageSlot,
  SeriesDeleteSummary,
  SeriesPage,
} from "@/types";
import { DeleteSeriesDialog } from "@/components/series/DeleteSeriesDialog";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent } from "@/components/ui/Dialog";
import { MasonryGrid } from "@/components/ui/MasonryGrid";
import { Badge } from "@/components/ui/Primitives";
import { DeleteAssetDialog, type DeleteAssetPreview } from "./DeleteAssetDialog";

interface ScopedReferenceSlot {
  slot: ReferenceImageSlot;
  scope?: string;
}

function ReferenceImagesSection({
  refs,
  onPreview,
}: {
  refs: ScopedReferenceSlot[];
  onPreview: (url: string, label: string) => void;
}) {
  const { locale, t } = useI18n();
  if (refs.length === 0) return null;

  return (
    <div>
      <div className="mb-1.5 text-[11px] font-medium text-[var(--text-muted)]">
        {t("gallery.refs.title", { count: refs.length })}
      </div>
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {refs.map(({ slot, scope }, idx) => {
          const thumbUrl = referenceSlotThumbUrl(slot);
          const fullUrl = referenceSlotImageUrl(slot);
          const roleLabel = getReferenceRoleLabel(slot.role, locale);
          const slotLabel = localizeDefaultRefLabel(slot.label, locale) || t("common.referenceImage");
          return (
            <div
              key={`${slot.id}-${idx}`}
              className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2"
            >
              <button
                type="button"
                onClick={() => onPreview(fullUrl, slot.label ? slotLabel : roleLabel)}
                className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] cursor-zoom-in"
                title={t("gallery.refs.zoomTitle")}
              >
                <img
                  src={thumbUrl}
                  alt={slotLabel || roleLabel}
                  className="h-full w-full object-cover"
                />
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1">
                  <Badge>{roleLabel}</Badge>
                  {scope && <Badge>{scope}</Badge>}
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-secondary)]">
                  {slotLabel}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function GalleryView() {
  const { locale, t } = useI18n();
  const {
    items,
    seriesList,
    draftGenerations,
    limit,
    hasMore,
    loading,
    search,
    favoritesOnly,
    stackSeries,
    filterType,
    selectedItem,
    selectedStackSeriesId,
    selectedPageId,
    selectedGenerationId,
    lightboxItems,
    lightboxIndex,
    setSearch,
    setFavoritesOnly,
    setStackSeries,
    setFilterType,
    setSelectedItem,
    setSelectedStackSeriesId,
    setSelectedPageId,
    setSelectedGenerationId,
    openLightbox,
    closeLightbox,
    stepLightbox,
    loadGallery,
    toggleFavorite,
    deleteAsset,
    regenerateGeneration,
    deleteGeneration,
  } = useGalleryStore();

  const { pushToast, setActiveTab } = useSettingsStore();
  const { remixFromGeneration, addReferenceSlot } = useStudioStore();
  const { selectSeries, generateSinglePage, setPageActiveAsset, deleteSeries } = useSeriesStore();
  const [pendingDeleteItem, setPendingDeleteItem] = useState<GalleryItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pendingDeleteGeneration, setPendingDeleteGeneration] = useState<DeleteAssetPreview | null>(
    null,
  );
  const [deletingGen, setDeletingGen] = useState(false);
  const [pendingSeriesDelete, setPendingSeriesDelete] = useState<SeriesDeleteSummary | null>(null);
  const [deletingSeries, setDeletingSeries] = useState(false);
  const [refLightbox, setRefLightbox] = useState<{ url: string; label: string } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadGallery();
    }, 160);
    return () => clearTimeout(timer);
  }, [search, favoritesOnly]);

  const entries = useMemo(
    () =>
      groupGalleryEntries(
        items,
        seriesList,
        stackSeries,
        filterType,
        search,
        favoritesOnly,
        draftGenerations,
      ),
    [items, seriesList, stackSeries, filterType, search, favoritesOnly, draftGenerations],
  );
  const imageCount = useMemo(() => countGalleryImages(entries), [entries]);

  // Resolve active stack / draft page / draft generation / item only from explicit selection
  const activeStack = useMemo(() => {
    if (!stackSeries) return null;
    if (selectedStackSeriesId) {
      const matched = entries.find(
        (e) => e.kind === "series_stack" && e.seriesId === selectedStackSeriesId,
      );
      if (matched && matched.kind === "series_stack") return matched;
    }
    if (selectedItem?.series_id) {
      const matched = entries.find(
        (e) => e.kind === "series_stack" && e.seriesId === selectedItem.series_id,
      );
      if (matched && matched.kind === "series_stack") return matched;
    }
    return null;
  }, [entries, stackSeries, selectedStackSeriesId, selectedItem]);

  const activeDraftEntry = useMemo(() => {
    if (stackSeries) return null;
    if (selectedPageId) {
      const matched = entries.find(
        (e) => e.kind === "series_draft_page" && e.page.id === selectedPageId,
      );
      if (matched && matched.kind === "series_draft_page") return matched;
    }
    return null;
  }, [entries, stackSeries, selectedPageId]);

  const activeDraftGeneration: GenerationRecord | null = useMemo(() => {
    if (selectedGenerationId) {
      const matched = entries.find(
        (e) => e.kind === "single_draft" && e.generation.id === selectedGenerationId,
      );
      if (matched && matched.kind === "single_draft") return matched.generation;
    }
    return null;
  }, [entries, selectedGenerationId]);

  const activeStackPage: SeriesPage | null = useMemo(() => {
    if (!activeStack || activeStack.pages.length === 0) return null;
    if (selectedPageId) {
      const byId = activeStack.pages.find((p) => p.id === selectedPageId);
      if (byId) return byId;
    }
    const selectedAssetPageId =
      selectedItem?.asset.series_page_id ?? selectedItem?.generation.series_page_id;
    if (selectedAssetPageId) {
      const byAssetPage = activeStack.pages.find((p) => p.id === selectedAssetPageId);
      if (byAssetPage) return byAssetPage;
    }
    return activeStack.pages[0] ?? null;
  }, [activeStack, selectedPageId, selectedItem]);

  const inspectedItem: GalleryItem | null = useMemo(() => {
    if (entries.length === 0) return null;
    if (activeStack) {
      if (activeStackPage) {
        const selectedAssetPageId =
          selectedItem?.asset.series_page_id ?? selectedItem?.generation.series_page_id;
        if (
          selectedItem &&
          (selectedAssetPageId === activeStackPage.id ||
            activeStackPage.history_assets.some((h) => h.asset_id === selectedItem.asset.id)) &&
          activeStack.assetMap[selectedItem.asset.id]
        ) {
          return activeStack.assetMap[selectedItem.asset.id];
        }
        const item = galleryPageItem(activeStackPage, activeStack.assetMap);
        if (item) return item;
        return null; // Ungenerated page selected inside stack!
      }
      if (selectedItem && activeStack.assetMap[selectedItem.asset.id]) {
        return activeStack.assetMap[selectedItem.asset.id];
      }
      return activeStack.coverItem;
    }
    if (activeDraftEntry) return null;
    if (activeDraftGeneration) return null;
    if (selectedItem) {
      const matched = entries.find(
        (e) => e.kind === "single" && e.item.asset.id === selectedItem.asset.id,
      );
      if (matched && matched.kind === "single") return matched.item;
    }
    return null;
  }, [entries, activeStack, activeStackPage, activeDraftEntry, activeDraftGeneration, selectedItem]);

  const closeInspector = () => {
    setSelectedItem(null);
    setSelectedStackSeriesId(null);
    setSelectedPageId(null);
    setSelectedGenerationId(null);
  };

  // Sync explicit selection without auto-opening on empty state
  useEffect(() => {
    if (
      !selectedStackSeriesId &&
      !selectedPageId &&
      !selectedGenerationId &&
      !selectedItem
    ) {
      return;
    }

    if (entries.length === 0) {
      closeInspector();
      return;
    }

    if (activeStack) {
      if (selectedStackSeriesId !== activeStack.seriesId) {
        setSelectedStackSeriesId(activeStack.seriesId);
      }
      if (activeStackPage && selectedPageId !== activeStackPage.id) {
        setSelectedPageId(activeStackPage.id);
      }
      if (selectedGenerationId !== null) setSelectedGenerationId(null);
      return;
    }

    if (activeDraftEntry) {
      if (selectedStackSeriesId !== null) setSelectedStackSeriesId(null);
      if (selectedPageId !== activeDraftEntry.page.id) {
        setSelectedPageId(activeDraftEntry.page.id);
      }
      if (selectedItem !== null) setSelectedItem(null);
      if (selectedGenerationId !== null) setSelectedGenerationId(null);
      return;
    }

    if (activeDraftGeneration) {
      if (selectedStackSeriesId !== null) setSelectedStackSeriesId(null);
      if (selectedPageId !== null) setSelectedPageId(null);
      if (selectedItem !== null) setSelectedItem(null);
      if (selectedGenerationId !== activeDraftGeneration.id) {
        setSelectedGenerationId(activeDraftGeneration.id);
      }
      return;
    }

    if (selectedItem) {
      const single = entries.find(
        (e) => e.kind === "single" && e.item.asset.id === selectedItem.asset.id,
      );
      if (single) {
        if (selectedStackSeriesId !== null) setSelectedStackSeriesId(null);
        if (selectedGenerationId !== null) setSelectedGenerationId(null);
        return;
      }
    }

    closeInspector();
  }, [
    entries,
    activeStack,
    activeStackPage,
    activeDraftEntry,
    activeDraftGeneration,
    selectedStackSeriesId,
    selectedPageId,
    selectedGenerationId,
    selectedItem,
  ]);

  const currentLightboxItem = lightboxItems[lightboxIndex] ?? null;

  useEffect(() => {
    if (lightboxItems.length <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") stepLightbox(-1);
      if (e.key === "ArrowRight") stepLightbox(1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxItems.length, stepLightbox]);

  const handleConfirmDelete = async (assetId: string) => {
    setDeleting(true);
    try {
      await deleteAsset(assetId);
      setPendingDeleteItem(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleRequestDeleteSeries = async (seriesId: string) => {
    try {
      const summary = await api.getSeriesDeleteSummary(seriesId);
      setPendingSeriesDelete(summary);
    } catch (err) {
      pushToast("error", t("gallery.toast.getSeriesFailed", { error: formatAppError(err) }));
    }
  };

  const handleExport = async (assetId: string, extHint: string) => {
    const ext = extHint.split("/")[1] || "png";
    const target = await save({
      defaultPath: `kadro-${assetId.slice(0, 8)}.${ext}`,
      filters: [{ name: "Image", extensions: [ext, "png", "jpg", "webp"] }],
    });
    if (!target) return;
    await api.exportAsset(assetId, target);
    pushToast("success", t("gallery.toast.exported"));
  };

  const handleExportSeries = async (seriesId: string) => {
    const dir = await open({ directory: true, multiple: false });
    if (typeof dir !== "string" || !dir.trim()) return;
    try {
      const count = await api.exportSeriesFolder(seriesId, dir);
      pushToast("success", t("gallery.toast.exportedSeries", { count }));
    } catch (err) {
      pushToast("error", t("gallery.toast.exportFailed", { error: formatAppError(err) }));
    }
  };

  const handleOpenInSeries = async (seriesId: string) => {
    closeInspector();
    await selectSeries(seriesId);
    setActiveTab("series");
  };

  const handleCopy = async (assetId: string) => {
    try {
      await api.copyAssetToClipboard(assetId);
      pushToast("success", t("gallery.toast.copied"));
    } catch (err) {
      pushToast("error", t("gallery.toast.copyFailed", { error: formatAppError(err) }));
    }
  };

  const handleUseAsReference = (itemId: string, filePath: string, title: string) => {
    const slot: ReferenceImageSlot = {
      id: crypto.randomUUID(),
      role: "subject",
      source: "vault",
      local_path: filePath,
      pack_id: null,
      pack_item_id: itemId,
      label: title.slice(0, 18) || t("studio.recent.artworkRefFallback"),
    };
    addReferenceSlot(slot);
    closeInspector();
    setActiveTab("studio");
    pushToast("success", t("gallery.toast.addedRef"));
  };

  const handleRemixAndClose = (generation: GenerationRecord) => {
    closeInspector();
    remixFromGeneration(generation);
  };

  const handleGenerateDraftPage = async (pageId: string, seriesId: string) => {
    await generateSinglePage(pageId, seriesId);
    await loadGallery();
  };

  const favoriteButton = inspectedItem && (
    <Button
      size="sm"
      variant="secondary"
      aria-pressed={inspectedItem.asset.is_favorite}
      onClick={() => void toggleFavorite(inspectedItem.asset.id)}
    >
      <Heart className={`h-3.5 w-3.5 ${inspectedItem.asset.is_favorite ? "fill-current" : ""}`} />
      {inspectedItem.asset.is_favorite ? t("gallery.modal.favorited") : t("gallery.modal.favorite")}
    </Button>
  );
  const showInspector =
    entries.length > 0 &&
    (Boolean(inspectedItem) ||
      Boolean(activeStackPage) ||
      Boolean(activeDraftEntry) ||
      Boolean(activeDraftGeneration));
  const draftPageToShow: SeriesPage | null =
    !inspectedItem && activeStackPage
      ? activeStackPage
      : !inspectedItem && activeDraftEntry
        ? activeDraftEntry.page
        : null;
  const draftSeriesId: string | null = activeStack?.seriesId ?? activeDraftEntry?.series.id ?? null;
  const draftSeriesProject = activeStack?.project ?? activeDraftEntry?.series ?? null;

  const inspectedRefs: ScopedReferenceSlot[] = useMemo(() => {
    if (!inspectedItem) return [];
    return parseJsonSafe<ReferenceImageSlot[]>(inspectedItem.generation.reference_images_json, []).map(
      (slot) => ({ slot }),
    );
  }, [inspectedItem]);

  const draftPageRefs: ScopedReferenceSlot[] = useMemo(() => {
    if (!draftPageToShow) return [];
    const globalRefs = draftSeriesProject
      ? parseJsonSafe<ReferenceImageSlot[]>(draftSeriesProject.global_refs_json, []).map((slot) => ({
          slot,
          scope: t("gallery.refs.scopeGlobal"),
        }))
      : [];
    const pageRefs = parseJsonSafe<ReferenceImageSlot[]>(draftPageToShow.page_refs_json, []).map(
      (slot) => ({ slot, scope: t("gallery.refs.scopePage") }),
    );
    return [...globalRefs, ...pageRefs];
  }, [draftPageToShow, draftSeriesProject, t]);

  const draftGenerationRefs: ScopedReferenceSlot[] = useMemo(() => {
    if (!activeDraftGeneration) return [];
    return parseJsonSafe<ReferenceImageSlot[]>(activeDraftGeneration.reference_images_json, []).map(
      (slot) => ({ slot }),
    );
  }, [activeDraftGeneration]);

  const parentLineageItem: GalleryItem | null = useMemo(() => {
    const srcId = inspectedItem?.generation.source_generation_id;
    if (!srcId) return null;
    return items.find((i) => i.generation.id === srcId) ?? null;
  }, [items, inspectedItem]);

  const derivedLineageItems: GalleryItem[] = useMemo(() => {
    if (!inspectedItem) return [];
    const curGenId = inspectedItem.generation.id;
    return items.filter(
      (i) => i.generation.source_generation_id === curGenId && i.asset.id !== inspectedItem.asset.id,
    );
  }, [items, inspectedItem]);

  const inspectedTurns: PromptTurn[] = useMemo(() => {
    if (!inspectedItem) return [];
    return parseJsonSafe<PromptTurn[]>(inspectedItem.generation.prompt_turns_json, []);
  }, [inspectedItem]);

  const handleInspectRelatedItem = (target: GalleryItem) => {
    setSelectedGenerationId(null);
    if (stackSeries && target.series_id) {
      setSelectedStackSeriesId(target.series_id);
      setSelectedPageId(target.asset.series_page_id ?? target.generation.series_page_id ?? null);
    } else {
      setSelectedStackSeriesId(null);
      setSelectedPageId(null);
    }
    setSelectedItem(target);
  };

  const modalNavSteps = useMemo(() => buildGalleryModalSteps(entries), [entries]);
  const modalNavIndex = useMemo(() => {
    if (activeStack) {
      if (activeStackPage) {
        return modalNavSteps.findIndex(
          (s) =>
            s.kind === "stack_page" &&
            s.seriesId === activeStack.seriesId &&
            s.pageId === activeStackPage.id,
        );
      }
      if (inspectedItem) {
        return modalNavSteps.findIndex(
          (s) =>
            s.kind === "stack_page" &&
            s.seriesId === activeStack.seriesId &&
            s.item?.asset.id === inspectedItem.asset.id,
        );
      }
      return -1;
    }
    if (activeDraftEntry) {
      return modalNavSteps.findIndex(
        (s) => s.kind === "series_draft_page" && s.pageId === activeDraftEntry.page.id,
      );
    }
    if (activeDraftGeneration) {
      return modalNavSteps.findIndex(
        (s) => s.kind === "single_draft" && s.generationId === activeDraftGeneration.id,
      );
    }
    if (inspectedItem) {
      return modalNavSteps.findIndex(
        (s) => s.kind === "single" && s.item.asset.id === inspectedItem.asset.id,
      );
    }
    return -1;
  }, [modalNavSteps, activeStack, activeStackPage, activeDraftEntry, activeDraftGeneration, inspectedItem]);

  const stepModalItem = (delta: number) => {
    if (modalNavSteps.length <= 1 || modalNavIndex < 0) return;
    const nextStep =
      modalNavSteps[(modalNavIndex + delta + modalNavSteps.length) % modalNavSteps.length];
    if (nextStep.kind === "single") {
      setSelectedStackSeriesId(null);
      setSelectedPageId(null);
      setSelectedGenerationId(null);
      setSelectedItem(nextStep.item);
    } else if (nextStep.kind === "stack_page") {
      setSelectedGenerationId(null);
      setSelectedStackSeriesId(nextStep.seriesId);
      setSelectedPageId(nextStep.pageId);
      setSelectedItem(nextStep.item);
    } else if (nextStep.kind === "series_draft_page") {
      setSelectedStackSeriesId(null);
      setSelectedGenerationId(null);
      setSelectedItem(null);
      setSelectedPageId(nextStep.pageId);
    } else {
      setSelectedStackSeriesId(null);
      setSelectedPageId(null);
      setSelectedItem(null);
      setSelectedGenerationId(nextStep.generationId);
    }
  };

  useEffect(() => {
    if (
      !showInspector ||
      currentLightboxItem ||
      refLightbox ||
      pendingDeleteItem ||
      pendingDeleteGeneration ||
      pendingSeriesDelete ||
      modalNavSteps.length <= 1 ||
      modalNavIndex < 0
    ) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepModalItem(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepModalItem(1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    showInspector,
    currentLightboxItem,
    refLightbox,
    pendingDeleteItem,
    pendingDeleteGeneration,
    pendingSeriesDelete,
    modalNavSteps,
    modalNavIndex,
  ]);

  return (
    <div className="flex h-full overflow-hidden">
      {/* Main Grid */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="atelier-header flex flex-wrap items-center justify-between gap-2.5 px-5 py-3.5">
          <div className="relative min-w-52 max-w-sm flex-1">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("gallery.toolbar.searchPlaceholder")}
              className="atelier-input h-8 w-full rounded-full pl-8 pr-3.5 text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 text-xs">
              {(
                [
                  { id: "all", label: t("gallery.toolbar.filterAll") },
                  { id: "single", label: t("gallery.toolbar.filterSingle") },
                  { id: "series", label: t("gallery.toolbar.filterSeries") },
                ] as Array<{ id: GalleryFilterType; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterType(tab.id)}
                  className={cn(
                    "rounded-lg px-3 py-1 text-[11px] font-medium transition-all duration-150 cursor-pointer",
                    filterType === tab.id
                      ? "bg-[var(--bg-surface)] text-[var(--accent)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <Button
              size="sm"
              variant={stackSeries ? "primary" : "secondary"}
              className="min-w-[106px] whitespace-nowrap"
              onClick={() => setStackSeries(!stackSeries)}
              title={t("gallery.toolbar.stackToggleTitle")}
            >
              {stackSeries ? (
                <>
                  <Layers className="h-3.5 w-3.5" />
                  {t("gallery.toolbar.stackSeries")}
                </>
              ) : (
                <>
                  <LayoutGrid className="h-3.5 w-3.5" />
                  {t("gallery.toolbar.expandSingles")}
                </>
              )}
            </Button>

            <Button
              size="sm"
              variant={favoritesOnly ? "primary" : "secondary"}
              onClick={() => setFavoritesOnly(!favoritesOnly)}
            >
              <Heart className={`h-3.5 w-3.5 ${favoritesOnly ? "fill-current" : ""}`} />
              {t("gallery.toolbar.favoritesOnly")}
            </Button>

            <span className="min-w-[116px] text-right text-xs tabular-nums whitespace-nowrap text-[var(--text-muted)]">
              {t("gallery.toolbar.counts", { entries: entries.length, images: imageCount })}
            </span>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-5">
          {entries.length === 0 && !hasMore ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
              <p>{t(loading ? "common.loading" : "gallery.empty")}</p>
            </div>
          ) : (
            <MasonryGrid
              items={entries}
              getKey={(entry) => entry.id}
              minColumnWidth={215}
              maxColumns={10}
              gap={14}
              getItemWeight={(entry) => {
                if (entry.kind === "single") {
                  return dimensionsToWeight(entry.item.asset.width, entry.item.asset.height, 1) + 0.35;
                }
                if (entry.kind === "series_stack") {
                  const imgW = entry.coverItem
                    ? dimensionsToWeight(entry.coverItem.asset.width, entry.coverItem.asset.height, 1)
                    : 0.75;
                  return imgW + 0.4;
                }
                return 1.1;
              }}
              renderItem={(entry) => {
                if (entry.kind === "series_stack") {
                  const isSelected = activeStack?.seriesId === entry.seriesId;
                  const totalPages = entry.pages.length || entry.items.length;
                  const badgeLabel =
                    entry.generatedCount === 0
                      ? t("gallery.card.stackBadgePending", { total: totalPages })
                      : entry.generatedCount < totalPages
                        ? t("gallery.card.stackBadgePartial", {
                            done: entry.generatedCount,
                            total: totalPages,
                          })
                        : t("gallery.card.stackBadgeFull", { count: entry.items.length });

                  return (
                    <div
                      onClick={() => {
                        setSelectedGenerationId(null);
                        setSelectedStackSeriesId(entry.seriesId);
                        const firstPage = entry.pages[0] ?? null;
                        setSelectedPageId(firstPage?.id ?? null);
                        setSelectedItem(firstPage ? galleryPageItem(firstPage, entry.assetMap) : entry.coverItem);
                      }}
                      className="group relative flex flex-col cursor-pointer"
                    >
                      <div className="mx-4 h-1 rounded-t-md border border-b-0 border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 transition-transform duration-200 group-hover:-translate-y-0.5" />
                      <div className="mx-2 h-1.5 rounded-t-lg border border-b-0 border-[var(--border-subtle)] bg-[var(--bg-elevated)] transition-transform duration-200 group-hover:-translate-y-0.5" />
                      <div
                        className={cn(
                          "flex flex-1 flex-col overflow-hidden rounded-2xl border shadow-[var(--shadow-card)] transition-all duration-200",
                          isSelected
                            ? "border-[var(--accent)] bg-[var(--bg-elevated)] ring-2 ring-[var(--accent-soft)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:shadow-lg",
                        )}
                      >
                        <div className="relative overflow-hidden bg-[var(--bg-canvas)]">
                          {entry.coverItem ? (
                            <img
                              src={vaultAssetUrl(entry.coverItem.asset.thumb_path)}
                              alt={entry.seriesTitle}
                              loading="lazy"
                              style={
                                entry.coverItem.asset.width && entry.coverItem.asset.height
                                  ? {
                                      aspectRatio: `${entry.coverItem.asset.width} / ${entry.coverItem.asset.height}`,
                                    }
                                  : undefined
                              }
                              className="block h-auto w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                            />
                          ) : (
                            <div className="atelier-grid-bg flex aspect-[4/3] flex-col items-center justify-center gap-2 p-4 text-center">
                              <Layers className="h-6 w-6 text-[var(--text-muted)]" />
                              <span className="line-clamp-2 text-[11px] text-[var(--text-secondary)]">
                                {entry.project.topic || entry.seriesTitle}
                              </span>
                            </div>
                          )}
                          <div className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/70 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-md">
                            <Layers className="h-3 w-3 text-[var(--accent)]" />
                            {badgeLabel}
                          </div>
                          <div className="absolute right-2.5 top-2.5 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                            {entry.items.length > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openLightbox(entry.items, 0);
                                }}
                                className="rounded-full border border-white/15 bg-black/65 p-1.5 text-white backdrop-blur-md hover:bg-black/85 cursor-pointer"
                                title={t("gallery.card.slideshowTitle")}
                              >
                                <Maximize2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleRequestDeleteSeries(entry.seriesId);
                              }}
                              className="rounded-full border border-white/15 bg-black/65 p-1.5 text-white backdrop-blur-md hover:bg-[var(--status-danger)] cursor-pointer"
                              title={t("gallery.card.deleteSeriesTitle")}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="p-2.5">
                          <p className="line-clamp-1 text-xs font-medium text-[var(--text-primary)]">
                            {entry.seriesTitle}
                          </p>
                          <div className="mt-1 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                            <span className="truncate">
                              {entry.coverItem?.generation.image_model_id || t("gallery.card.noImageYet")}
                            </span>
                            <span>{formatTimestamp(entry.latestCreatedAt, locale)}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                }

                if (entry.kind === "series_draft_page") {
                  const isSelected = !activeStack && activeDraftEntry?.page.id === entry.page.id;
                  return (
                    <div
                      onClick={() => {
                        setSelectedStackSeriesId(null);
                        setSelectedGenerationId(null);
                        setSelectedItem(null);
                        setSelectedPageId(entry.page.id);
                      }}
                      className={cn(
                        "group flex flex-col overflow-hidden rounded-2xl border shadow-[var(--shadow-card)] transition-all duration-200 cursor-pointer",
                        isSelected
                          ? "border-[var(--accent)] bg-[var(--bg-elevated)] ring-2 ring-[var(--accent-soft)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:shadow-lg",
                      )}
                    >
                      <div className="atelier-grid-bg relative flex aspect-[4/3] flex-col items-center justify-center gap-2 p-3 text-center">
                        {entry.page.status === "running" ? (
                          <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
                        ) : (
                          <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                            {t("gallery.card.pending")}
                          </span>
                        )}
                        <p className="line-clamp-2 text-[11px] text-[var(--text-muted)]">
                          {entry.page.prompt || entry.page.title}
                        </p>
                        <span className="absolute bottom-2 left-2 rounded-full border border-white/10 bg-black/70 px-2 py-0.5 text-[10px] text-white backdrop-blur-xs">
                          {entry.series.title} #{entry.page.page_index + 1}
                        </span>
                      </div>
                      <div className="p-2.5">
                        <p className="line-clamp-2 text-xs leading-snug text-[var(--text-primary)]">
                          {entry.page.title}
                        </p>
                        <div className="mt-1.5 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                          <span>{getPageRoleLabel(entry.page.page_role, locale)}</span>
                          <span>{formatTimestamp(entry.latestCreatedAt, locale)}</span>
                        </div>
                      </div>
                    </div>
                  );
                }

                if (entry.kind === "single_draft") {
                  const gen = entry.generation;
                  const isSelected = !activeStack && activeDraftGeneration?.id === gen.id;
                  const isRunning = gen.status === "running";
                  return (
                    <div
                      onClick={() => {
                        setSelectedStackSeriesId(null);
                        setSelectedPageId(null);
                        setSelectedItem(null);
                        setSelectedGenerationId(gen.id);
                      }}
                      className={cn(
                        "group flex flex-col overflow-hidden rounded-2xl border shadow-[var(--shadow-card)] transition-all duration-200 cursor-pointer",
                        isSelected
                          ? "border-[var(--accent)] bg-[var(--bg-elevated)] ring-2 ring-[var(--accent-soft)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:shadow-lg",
                      )}
                    >
                      <div className="atelier-grid-bg relative flex aspect-[4/3] flex-col items-center justify-center gap-2 p-3 text-center">
                        {isRunning ? (
                          <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
                        ) : (
                          <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                            {gen.status === "failed"
                              ? t("gallery.card.prevFailed")
                              : t("gallery.card.pending")}
                          </span>
                        )}
                        <p className="line-clamp-3 text-[11px] text-[var(--text-muted)]">
                          {gen.raw_prompt || gen.refined_prompt || t("gallery.card.unnamedRecipe")}
                        </p>
                        {!isRunning && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void regenerateGeneration(gen.id);
                            }}
                            className="mt-1 inline-flex items-center gap-1 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-1 text-[11px] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white cursor-pointer"
                          >
                            <Play className="h-3 w-3" />
                            {t("gallery.card.generateNow")}
                          </button>
                        )}
                      </div>
                      <div className="p-2.5">
                        <p className="line-clamp-2 text-xs leading-snug text-[var(--text-primary)]">
                          {gen.raw_prompt ||
                            gen.refined_prompt ||
                            t("gallery.card.singleDraftTitle")}
                        </p>
                        <div className="mt-1.5 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                          <span className="truncate">{gen.image_model_id}</span>
                          <span>{formatTimestamp(gen.created_at, locale)}</span>
                        </div>
                      </div>
                    </div>
                  );
                }

                const item = entry.item;
                const isSelected = !activeStack && inspectedItem?.asset.id === item.asset.id;
                return (
                  <div
                    onClick={() => {
                      setSelectedStackSeriesId(null);
                      setSelectedPageId(null);
                      setSelectedGenerationId(null);
                      setSelectedItem(item);
                    }}
                    className={cn(
                      "group flex flex-col overflow-hidden rounded-2xl border shadow-[var(--shadow-card)] transition-all duration-200 cursor-pointer",
                      isSelected
                        ? "border-[var(--accent)] bg-[var(--bg-elevated)] ring-2 ring-[var(--accent-soft)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:shadow-lg",
                    )}
                  >
                    <div className="relative overflow-hidden bg-[var(--bg-canvas)]">
                      <img
                        src={vaultAssetUrl(item.asset.thumb_path)}
                        alt={item.generation.raw_prompt}
                        loading="lazy"
                        style={
                          item.asset.width && item.asset.height
                            ? { aspectRatio: `${item.asset.width} / ${item.asset.height}` }
                            : undefined
                        }
                        className="block h-auto w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                      {item.series_id && (
                        <span className="absolute bottom-2 left-2 rounded-full border border-white/15 bg-black/70 px-2 py-0.5 text-[10px] text-white backdrop-blur-md">
                          {t("gallery.card.seriesPageTag", {
                            num: (item.series_page_index ?? 0) + 1,
                          })}
                        </span>
                      )}
                      <div className="absolute right-2 top-2 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openLightbox([item], 0);
                          }}
                          className="rounded-full border border-white/15 bg-black/65 p-1.5 text-white backdrop-blur-md hover:bg-black/85 cursor-pointer"
                          title={t("gallery.card.lightboxTitle")}
                        >
                          <Maximize2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingDeleteItem(item);
                          }}
                          className="rounded-full border border-white/15 bg-black/65 p-1.5 text-white backdrop-blur-md hover:bg-[var(--status-danger)] cursor-pointer"
                          title={t("gallery.card.deleteImageTitle")}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void toggleFavorite(item.asset.id);
                        }}
                        aria-pressed={item.asset.is_favorite}
                        title={item.asset.is_favorite ? t("gallery.modal.favorited") : t("gallery.modal.favorite")}
                        className="absolute left-2 top-2 rounded-full border border-white/15 bg-black/60 p-1.5 text-white backdrop-blur-md transition-colors hover:bg-black/80 cursor-pointer"
                      >
                        <Heart
                          className={`h-3.5 w-3.5 ${
                            item.asset.is_favorite ? "fill-rose-400 text-rose-400" : ""
                          }`}
                        />
                      </button>
                    </div>

                    <div className="p-2.5">
                      <p className="line-clamp-2 text-xs leading-snug text-[var(--text-primary)]">
                        {item.series_page_title ||
                          item.generation.raw_prompt ||
                          item.generation.refined_prompt}
                      </p>
                      <div className="mt-1.5 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                        <span className="truncate">{item.generation.image_model_id}</span>
                        <span>{formatTimestamp(item.asset.created_at, locale)}</span>
                      </div>
                    </div>
                  </div>
                );
              }}
            />
          )}
          {hasMore && (
            <div className="flex justify-center pt-4">
              <Button variant="secondary" disabled={loading} onClick={() => void loadGallery(limit + galleryPageSize)}>
                {loading ? <Loader2 className="size-4 animate-spin" /> : <ChevronDown className="size-4" />}
                {t(loading ? "common.loading" : "gallery.loadMore")}
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Detail Inspector Modal */}
      <Dialog
        open={showInspector}
        onOpenChange={(open) => {
          if (!open) closeInspector();
        }}
      >
        <DialogContent className="flex h-[86vh] max-h-[86vh] w-[94vw] max-w-5xl flex-col overflow-hidden p-0">
          {activeStack ? (
            <div className="shrink-0 space-y-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3 pr-12">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{activeStack.seriesTitle}</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {t("gallery.modal.stackMeta", {
                      done: activeStack.generatedCount,
                      total: activeStack.pages.length || activeStack.items.length,
                      takes: activeStack.items.length,
                    })}
                    {modalNavSteps.length > 1 && modalNavIndex >= 0
                      ? t("gallery.modal.overviewPos", {
                          index: modalNavIndex + 1,
                          total: modalNavSteps.length,
                        })
                      : ""}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {favoriteButton}
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={activeStack.generatedCount === 0}
                    onClick={() => void handleExportSeries(activeStack.seriesId)}
                  >
                    <Download className="h-3 w-3" />
                    {t("gallery.modal.exportSeries")}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => void handleOpenInSeries(activeStack.seriesId)}
                  >
                    <ExternalLink className="h-3 w-3" />
                    {t("gallery.modal.openInSeries")}
                  </Button>
                </div>
              </div>

              {/* Filmstrip of ALL pages in stack (generated + ungenerated) */}
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {activeStack.pages.length > 0
                  ? activeStack.pages.map((page) => {
                      const active = activeStackPage?.id === page.id;
                      const pageItem = galleryPageItem(page, activeStack.assetMap);
                      const thumb = pageItem?.asset.thumb_path ?? page.thumb_path;
                      const takes = page.history_assets.filter((take) => activeStack.assetMap[take.asset_id]).length;
                      return (
                        <button
                          key={page.id}
                          type="button"
                          onClick={() => {
                            setSelectedPageId(page.id);
                            setSelectedItem(pageItem);
                          }}
                          className={cn(
                            "relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-[var(--bg-canvas)] cursor-pointer transition-all",
                            active
                              ? "border-[var(--accent)] ring-2 ring-[var(--accent-soft)]"
                              : "border-[var(--border-subtle)] opacity-75 hover:opacity-100",
                          )}
                          title={page.title}
                        >
                          {thumb ? (
                            <img
                              src={vaultAssetUrl(thumb)}
                              alt={page.title}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <span className="px-1 text-center text-[9px] text-[var(--text-muted)]">
                              {t("gallery.card.pending")}
                            </span>
                          )}
                          <span className="absolute bottom-0 right-0 bg-black/75 px-1 text-[9px] text-white">
                            #{page.page_index + 1}
                          </span>
                          {takes > 1 && (
                            <span className="absolute left-0 top-0 bg-black/75 px-1 text-[9px] text-white">
                              ×{takes}
                            </span>
                          )}
                        </button>
                      );
                    })
                  : activeStack.items.map((pageItem, idx) => {
                      const active = pageItem.asset.id === inspectedItem?.asset.id;
                      return (
                        <button
                          key={pageItem.asset.id}
                          type="button"
                          onClick={() => setSelectedItem(pageItem)}
                          className={cn(
                            "relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border cursor-pointer transition-all",
                            active
                              ? "border-[var(--accent)] ring-2 ring-[var(--accent-soft)]"
                              : "border-[var(--border-subtle)] opacity-75 hover:opacity-100",
                          )}
                        >
                          <img
                            src={vaultAssetUrl(pageItem.asset.thumb_path)}
                            alt={pageItem.series_page_title || ""}
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute bottom-0 right-0 bg-black/75 px-1 text-[9px] text-white">
                            #{idx + 1}
                          </span>
                        </button>
                      );
                    })}
              </div>
            </div>
          ) : (
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3 pr-12">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold">
                  {draftPageToShow
                    ? t("gallery.modal.titleSeriesDraft")
                    : activeDraftGeneration
                      ? t("gallery.modal.titleSingleDraft")
                      : t("gallery.modal.titleDetail")}
                </span>
                {modalNavSteps.length > 1 && modalNavIndex >= 0 ? (
                  <span className="text-xs text-[var(--text-muted)]">
                    {modalNavIndex + 1} / {modalNavSteps.length}
                  </span>
                ) : null}
              </div>
              <div className="flex items-center gap-1.5">
                {(inspectedItem?.series_id || draftSeriesId) && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      void handleOpenInSeries((inspectedItem?.series_id || draftSeriesId)!)
                    }
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {t("gallery.modal.belongingSeries")}
                  </Button>
                )}
                {favoriteButton}
                {(inspectedItem || activeDraftGeneration) && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() =>
                      handleRemixAndClose(
                        inspectedItem ? inspectedItem.generation : activeDraftGeneration!,
                      )
                    }
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t("gallery.modal.remixRecipe")}
                  </Button>
                )}
              </div>
            </div>
          )}

          {inspectedItem ? (
            <div className="grid min-h-0 flex-1 overflow-hidden md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
              {/* Left: Full Image Preview + History Versions */}
              <div className="flex min-h-0 flex-col gap-3 overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 md:border-b-0 md:border-r">
                <div className="atelier-grid-bg relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-xl border border-[var(--border-subtle)] p-3">
                  {modalNavSteps.length > 1 && modalNavIndex >= 0 ? (
                    <button
                      type="button"
                      onClick={() => stepModalItem(-1)}
                      title={t("gallery.modal.prevItem")}
                      className="absolute left-3 z-10 rounded-full border border-white/15 bg-black/65 p-2 text-white backdrop-blur-md transition-colors hover:bg-black/85 cursor-pointer"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                  ) : null}

                  <img
                    src={vaultAssetUrl(inspectedItem.asset.file_path)}
                    alt={inspectedItem.generation.raw_prompt}
                    onClick={() => {
                      if (activeStack && activeStack.items.length > 0) {
                        const idx = activeStack.items.findIndex(
                          (i) => i.asset.id === inspectedItem.asset.id,
                        );
                        openLightbox(activeStack.items, idx >= 0 ? idx : 0);
                      } else {
                        openLightbox([inspectedItem], 0);
                      }
                    }}
                    title={t("gallery.modal.zoomLightbox")}
                    className="max-h-full max-w-full cursor-zoom-in rounded-lg object-contain shadow-xl"
                  />

                  {modalNavSteps.length > 1 && modalNavIndex >= 0 ? (
                    <button
                      type="button"
                      onClick={() => stepModalItem(1)}
                      title={t("gallery.modal.nextItem")}
                      className="absolute right-3 z-10 rounded-full border border-white/15 bg-black/65 p-2 text-white backdrop-blur-md transition-colors hover:bg-black/85 cursor-pointer"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>

                {/* Per-Item Historical Versions inside Gallery */}
                {activeStackPage && activeStackPage.history_assets.length > 1 && (
                  <div className="shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
                    <div className="mb-2 flex items-center justify-between text-[11px]">
                      <span className="inline-flex items-center gap-1 font-medium text-[var(--text-secondary)]">
                        <History className="h-3.5 w-3.5" />
                        {t("gallery.modal.pageVersions", {
                          count: activeStackPage.history_assets.filter((take) => activeStack?.assetMap[take.asset_id]).length,
                        })}
                      </span>
                      {inspectedItem.asset.id !== activeStackPage.asset_id && (
                        <Button
                          size="sm"
                          variant="primary"
                          className="h-6 px-2 text-[10px]"
                          onClick={() =>
                            void (async () => {
                              await setPageActiveAsset(
                                activeStackPage.id,
                                inspectedItem.asset.id,
                              );
                              await loadGallery();
                              pushToast("success", t("gallery.toast.setActiveTake"));
                            })()
                          }
                        >
                          <Check className="h-3 w-3" />
                          {t("gallery.modal.setActiveTake")}
                        </Button>
                      )}
                    </div>
                    <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                      {activeStackPage.history_assets.map((hist, idx) => {
                        const isViewing = hist.asset_id === inspectedItem.asset.id;
                        const isActiveTake = hist.asset_id === activeStackPage.asset_id;
                        const ver = activeStackPage.history_assets.length - idx;
                        const fullHistItem = activeStack?.assetMap[hist.asset_id];
                        if (!fullHistItem) return null;
                        return (
                          <button
                            key={hist.asset_id}
                            type="button"
                            onClick={() => setSelectedItem(fullHistItem)}
                            className={cn(
                              "relative h-12 w-12 shrink-0 overflow-hidden rounded border cursor-pointer",
                              isViewing
                                ? "border-[var(--cta-bg)] ring-1 ring-[var(--cta-bg)]"
                                : "border-[var(--border-subtle)] opacity-75 hover:opacity-100",
                            )}
                          >
                            <img
                              src={vaultAssetUrl(hist.thumb_path)}
                              alt={`v${ver}`}
                              className="h-full w-full object-cover"
                            />
                            <span className="absolute bottom-0 left-0 bg-black/75 px-1 text-[9px] text-white">
                              v{ver}
                            </span>
                            {isActiveTake && (
                              <span className="absolute right-0 top-0 bg-[var(--cta-bg)] px-1 text-[8px] font-semibold text-[var(--cta-text)]">
                                {t("gallery.modal.activeTakeTag")}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Right: Scrollable Metadata + Fixed Actions */}
              <div className="flex min-h-0 flex-col overflow-hidden bg-[var(--bg-surface)]">
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden p-4 text-xs">
                  <div className="flex flex-wrap gap-1.5">
                    {inspectedItem.series_page_title && (
                      <Badge>
                        #{(inspectedItem.series_page_index ?? 0) + 1}{" "}
                        {inspectedItem.series_page_title}
                      </Badge>
                    )}
                    <Badge>{inspectedItem.generation.image_model_id}</Badge>
                    <Badge>{inspectedItem.generation.image_protocol}</Badge>
                    {inspectedItem.asset.width && inspectedItem.asset.height && (
                      <Badge>
                        {inspectedItem.asset.width} × {inspectedItem.asset.height}
                      </Badge>
                    )}
                    <Badge>{formatBytes(inspectedItem.asset.file_size)}</Badge>
                    {inspectedItem.generation.duration_ms && (
                      <Badge>{(inspectedItem.generation.duration_ms / 1000).toFixed(1)}s</Badge>
                    )}
                  </div>

                  <ReferenceImagesSection
                    refs={inspectedRefs}
                    onPreview={(url, label) => setRefLightbox({ url, label })}
                  />

                  <div>
                    <div className="mb-1 text-[11px] font-medium text-[var(--text-muted)]">
                      {t("gallery.modal.rawIdea")}
                    </div>
                    <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 leading-relaxed">
                      {inspectedItem.generation.raw_prompt || t("gallery.modal.noneValue")}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 text-[11px] font-medium text-[var(--text-muted)]">
                      {t("gallery.modal.refinedPrompt")}
                    </div>
                    <div className="max-h-40 overflow-y-auto rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      {inspectedItem.generation.refined_prompt || t("gallery.modal.usedRawDirectly")}
                    </div>
                  </div>

                  {inspectedTurns.length > 0 && (
                    <details className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
                      <summary className="cursor-pointer select-none text-[11px] font-medium text-[var(--text-secondary)]">
                        {t("gallery.modal.polishTurns", {
                          rounds: Math.ceil(inspectedTurns.length / 2),
                        })}
                      </summary>
                      <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto pr-1">
                        {inspectedTurns.map((turn, idx) => (
                          <div
                            key={`${turn.created_at}-${idx}`}
                            className={
                              turn.role === "user"
                                ? "rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 text-[11px]"
                                : "rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 font-mono text-[10px] leading-relaxed text-[var(--text-secondary)]"
                            }
                          >
                            <div className="mb-0.5 text-[10px] text-[var(--text-muted)]">
                              {turn.role === "user"
                                ? t("gallery.modal.turnUser")
                                : t("gallery.modal.turnAssistant")}
                            </div>
                            <div className="whitespace-pre-wrap">{turn.content}</div>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}

                  {inspectedItem.generation.source_generation_id && (
                    <div>
                      <div className="mb-1 flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
                        <GitBranch className="h-3 w-3" />
                        {t("gallery.modal.remixSource")}
                      </div>
                      {parentLineageItem ? (
                        <button
                          type="button"
                          onClick={() => handleInspectRelatedItem(parentLineageItem)}
                          className="flex w-full items-center gap-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2 text-left hover:border-[var(--border-strong)] cursor-pointer"
                        >
                          <img
                            src={vaultAssetUrl(parentLineageItem.asset.thumb_path)}
                            alt={parentLineageItem.generation.raw_prompt}
                            className="h-10 w-10 shrink-0 rounded object-cover"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[11px] font-medium text-[var(--text-primary)]">
                              {parentLineageItem.generation.raw_prompt ||
                                parentLineageItem.generation.refined_prompt ||
                                t("gallery.modal.viewOriginal")}
                            </div>
                            <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                              {formatTimestamp(parentLineageItem.asset.created_at, locale)} ·{" "}
                              {t("gallery.modal.clickToOpenOriginal")}
                            </div>
                          </div>
                        </button>
                      ) : (
                        <div className="rounded-md border border-dashed border-[var(--border-subtle)] px-2.5 py-2 text-[11px] text-[var(--text-muted)]">
                          {t("gallery.modal.originalUnavailable")}
                        </div>
                      )}
                    </div>
                  )}

                  {derivedLineageItems.length > 0 && (
                    <div>
                      <div className="mb-1.5 flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
                        <GitBranch className="h-3 w-3" />
                        {t("gallery.modal.derived", { count: derivedLineageItems.length })}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {derivedLineageItems.map((child) => (
                          <button
                            key={child.asset.id}
                            type="button"
                            onClick={() => handleInspectRelatedItem(child)}
                            title={child.generation.raw_prompt || child.generation.refined_prompt}
                            className="group relative h-12 w-12 overflow-hidden rounded border border-[var(--border-subtle)] hover:border-[var(--border-strong)] cursor-pointer"
                          >
                            <img
                              src={vaultAssetUrl(child.asset.thumb_path)}
                              alt={child.generation.raw_prompt}
                              className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-105"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="mb-1 text-[11px] font-medium text-[var(--text-muted)]">
                      {t("gallery.modal.params")}
                    </div>
                    <pre className="overflow-x-auto rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 font-mono text-[11px] text-[var(--text-secondary)]">
                      {JSON.stringify(
                        JSON.parse(inspectedItem.generation.params_json || "{}"),
                        null,
                        2,
                      )}
                    </pre>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 border-t border-[var(--border-subtle)] p-3">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => handleRemixAndClose(inspectedItem.generation)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t("gallery.modal.remixThis")}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      handleUseAsReference(
                        inspectedItem.asset.id,
                        inspectedItem.asset.file_path,
                        inspectedItem.generation.raw_prompt,
                      )
                    }
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    {t("gallery.modal.useAsRef")}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleCopy(inspectedItem.asset.id)}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {t("gallery.modal.copyImage")}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void api.revealAssetInFolder(inspectedItem.asset.id)}
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    {t("gallery.modal.revealFolder")}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      void handleExport(inspectedItem.asset.id, inspectedItem.asset.mime_type)
                    }
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t("gallery.modal.exportOriginal")}
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setPendingDeleteItem(inspectedItem)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t("gallery.modal.deleteImage")}
                  </Button>
                </div>
              </div>
            </div>
          ) : draftPageToShow && draftSeriesId ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden p-5 text-xs">
                <div className="relative flex h-44 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-center">
                  {modalNavSteps.length > 1 && modalNavIndex >= 0 ? (
                    <button
                      type="button"
                      onClick={() => stepModalItem(-1)}
                      title={t("gallery.modal.prevEntry")}
                      className="absolute left-2 z-10 rounded-full border border-[var(--border-strong)] bg-black/70 p-1.5 text-white hover:bg-black cursor-pointer"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                  ) : null}
                  {draftPageToShow.status === "running" ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin text-[var(--text-secondary)]" />
                      <span className="text-[var(--text-secondary)]">
                        {t("gallery.draftPage.generating")}
                      </span>
                    </>
                  ) : (
                    <>
                      <Badge>
                        #{draftPageToShow.page_index + 1}{" "}
                        {getPageRoleLabel(draftPageToShow.page_role, locale)}
                      </Badge>
                      <span className="text-[var(--text-muted)]">
                        {t("gallery.draftPage.noImage")}
                      </span>
                    </>
                  )}
                  {modalNavSteps.length > 1 && modalNavIndex >= 0 ? (
                    <button
                      type="button"
                      onClick={() => stepModalItem(1)}
                      title={t("gallery.modal.nextEntry")}
                      className="absolute right-2 z-10 rounded-full border border-[var(--border-strong)] bg-black/70 p-1.5 text-white hover:bg-black cursor-pointer"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>

                <div>
                  <div className="mb-1 text-[11px] font-medium text-[var(--text-muted)]">
                    {t("gallery.draftPage.titleLabel")}
                  </div>
                  <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
                    {draftPageToShow.title}
                  </div>
                </div>

                {draftPageToShow.copy_text && (
                  <div>
                    <div className="mb-1 text-[11px] font-medium text-[var(--text-muted)]">
                      {t("gallery.draftPage.copyLabel")}
                    </div>
                    <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
                      {draftPageToShow.copy_text}
                    </div>
                  </div>
                )}

                <ReferenceImagesSection
                  refs={draftPageRefs}
                  onPreview={(url, label) => setRefLightbox({ url, label })}
                />

                <div>
                  <div className="mb-1 text-[11px] font-medium text-[var(--text-muted)]">
                    {t("gallery.draftPage.promptLabel")}
                  </div>
                  <div className="max-h-48 overflow-y-auto rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]">
                    {draftPageToShow.prompt || t("gallery.draftPage.noPrompt")}
                  </div>
                </div>
              </div>

              <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                <Button
                  size="lg"
                  variant="primary"
                  className="w-full"
                  disabled={draftPageToShow.status === "running"}
                  onClick={() => void handleGenerateDraftPage(draftPageToShow.id, draftSeriesId)}
                >
                  <Play className="h-4 w-4" />
                  {t("gallery.draftPage.generateBtn")}
                </Button>
              </div>
            </div>
          ) : activeDraftGeneration ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden p-5 text-xs">
                <div className="relative flex h-44 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-center">
                  {modalNavSteps.length > 1 && modalNavIndex >= 0 ? (
                    <button
                      type="button"
                      onClick={() => stepModalItem(-1)}
                      title={t("gallery.modal.prevEntry")}
                      className="absolute left-2 z-10 rounded-full border border-[var(--border-strong)] bg-black/70 p-1.5 text-white hover:bg-black cursor-pointer"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                  ) : null}
                  {activeDraftGeneration.status === "running" ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin text-[var(--text-secondary)]" />
                      <span className="text-[var(--text-secondary)]">
                        {t("gallery.draftGen.generating")}
                      </span>
                    </>
                  ) : (
                    <>
                      <Badge variant={activeDraftGeneration.status === "failed" ? "danger" : "neutral"}>
                        {activeDraftGeneration.status === "failed"
                          ? t("gallery.draftGen.failed")
                          : t("gallery.draftGen.pending")}
                      </Badge>
                      <span className="text-[var(--text-muted)]">
                        {t("gallery.draftGen.hint")}
                      </span>
                      {activeDraftGeneration.error_message && (
                        <span className="line-clamp-2 text-[11px] text-[var(--status-danger)]">
                          {formatAppError(activeDraftGeneration.error_message, locale)}
                        </span>
                      )}
                    </>
                  )}
                  {modalNavSteps.length > 1 && modalNavIndex >= 0 ? (
                    <button
                      type="button"
                      onClick={() => stepModalItem(1)}
                      title={t("gallery.modal.nextEntry")}
                      className="absolute right-2 z-10 rounded-full border border-[var(--border-strong)] bg-black/70 p-1.5 text-white hover:bg-black cursor-pointer"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <Badge>{activeDraftGeneration.image_model_id}</Badge>
                  <Badge>{activeDraftGeneration.image_protocol}</Badge>
                </div>

                <ReferenceImagesSection
                  refs={draftGenerationRefs}
                  onPreview={(url, label) => setRefLightbox({ url, label })}
                />

                <div>
                  <div className="mb-1 text-[11px] font-medium text-[var(--text-muted)]">
                    {t("gallery.modal.rawIdea")}
                  </div>
                  <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 leading-relaxed">
                    {activeDraftGeneration.raw_prompt || t("gallery.modal.noneValue")}
                  </div>
                </div>

                <div>
                  <div className="mb-1 text-[11px] font-medium text-[var(--text-muted)]">
                    {t("gallery.modal.refinedPrompt")}
                  </div>
                  <div className="max-h-40 overflow-y-auto rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]">
                    {activeDraftGeneration.refined_prompt || t("gallery.modal.usedRawDirectly")}
                  </div>
                </div>

                <div>
                  <div className="mb-1 text-[11px] font-medium text-[var(--text-muted)]">
                    {t("gallery.modal.params")}
                  </div>
                  <pre className="overflow-x-auto rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 font-mono text-[11px] text-[var(--text-secondary)]">
                    {JSON.stringify(
                      JSON.parse(activeDraftGeneration.params_json || "{}"),
                      null,
                      2,
                    )}
                  </pre>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                <Button
                  size="sm"
                  variant="primary"
                  disabled={activeDraftGeneration.status === "running"}
                  onClick={() => void regenerateGeneration(activeDraftGeneration.id)}
                >
                  <Play className="h-3.5 w-3.5" />
                  {t("gallery.card.generateNow")}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={activeDraftGeneration.status === "running"}
                  onClick={() =>
                    setPendingDeleteGeneration({
                      assetId: activeDraftGeneration.id,
                      thumbPath: null,
                      title:
                        activeDraftGeneration.raw_prompt ||
                        activeDraftGeneration.refined_prompt ||
                        t("gallery.card.singleDraftTitle"),
                      subtitle: activeDraftGeneration.image_model_id,
                      dialogTitle: t("gallery.draftGen.deleteRecipeTitle"),
                      dialogDescription: t("gallery.draftGen.deleteRecipeDesc"),
                      confirmLabel: t("gallery.draftGen.deleteRecipeConfirm"),
                    })
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {t("gallery.draftGen.deleteRecipeBtn")}
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Lightbox Modal (supports multi-page navigation) */}
      <Dialog
        open={Boolean(currentLightboxItem)}
        onOpenChange={(open) => {
          if (!open) closeLightbox();
        }}
      >
        <DialogContent className="max-w-5xl bg-[#0b0a09] p-3.5">
          {currentLightboxItem && (
            <div className="relative flex flex-col items-center gap-2.5">
              <div className="relative flex w-full items-center justify-center">
                {lightboxItems.length > 1 && (
                  <button
                    type="button"
                    onClick={() => stepLightbox(-1)}
                    className="absolute left-2.5 z-10 rounded-full border border-white/15 bg-black/70 p-2 text-white backdrop-blur-md transition-colors hover:bg-black/90 cursor-pointer"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                )}

                <img
                  src={vaultAssetUrl(currentLightboxItem.asset.file_path)}
                  alt={currentLightboxItem.generation.raw_prompt}
                  className="max-h-[78vh] w-full rounded-xl object-contain"
                />

                {lightboxItems.length > 1 && (
                  <button
                    type="button"
                    onClick={() => stepLightbox(1)}
                    className="absolute right-2.5 z-10 rounded-full border border-white/15 bg-black/70 p-2 text-white backdrop-blur-md transition-colors hover:bg-black/90 cursor-pointer"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                )}
              </div>

              {lightboxItems.length > 1 && (
                <div className="rounded-full bg-white/10 px-3 py-1 text-xs text-white/85">
                  {lightboxIndex + 1} / {lightboxItems.length}
                  {currentLightboxItem.series_page_title
                    ? ` · ${currentLightboxItem.series_page_title}`
                    : ""}
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <DeleteAssetDialog
        item={pendingDeleteItem}
        deleting={deleting}
        onCancel={() => setPendingDeleteItem(null)}
        onConfirm={handleConfirmDelete}
      />

      <DeleteAssetDialog
        preview={pendingDeleteGeneration}
        deleting={deletingGen}
        onCancel={() => setPendingDeleteGeneration(null)}
        onConfirm={async (genId) => {
          setDeletingGen(true);
          try {
            await deleteGeneration(genId);
            setPendingDeleteGeneration(null);
          } finally {
            setDeletingGen(false);
          }
        }}
      />

      <DeleteSeriesDialog
        summary={pendingSeriesDelete}
        deleting={deletingSeries}
        onCancel={() => setPendingSeriesDelete(null)}
        onConfirm={async (seriesId) => {
          setDeletingSeries(true);
          try {
            await deleteSeries(seriesId);
            if (selectedStackSeriesId === seriesId) {
              setSelectedStackSeriesId(null);
              setSelectedPageId(null);
            }
            if (selectedItem?.series_id === seriesId) {
              setSelectedItem(null);
            }
            setPendingSeriesDelete(null);
          } catch {
            // Error toast is already displayed by store
          } finally {
            setDeletingSeries(false);
          }
        }}
      />

      <Dialog
        open={Boolean(refLightbox)}
        onOpenChange={(open) => {
          if (!open) setRefLightbox(null);
        }}
      >
        <DialogContent className="max-w-3xl bg-[var(--bg-canvas)] p-3">
          {refLightbox && (
            <div className="flex flex-col items-center gap-2">
              <img
                src={refLightbox.url}
                alt={refLightbox.label}
                className="max-h-[75vh] w-full object-contain"
              />
              <div className="text-xs text-[var(--text-secondary)]">{refLightbox.label}</div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
