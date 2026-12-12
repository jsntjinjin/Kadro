import { create } from "zustand";
import { t } from "@/i18n";
import { formatAppError } from "@/i18n/errorTranslator";
import { filterRecentGalleryItems, type GalleryFilterType } from "@/lib/gallery-grouping";
import { api } from "@/lib/tauri-api";
import type { GalleryItem, GenerationRecord, SeriesWithPages } from "@/types";
import { useSettingsStore } from "./settingsStore";

export const galleryPageSize = 500;
let latestRequest = 0;

interface GalleryState {
  items: GalleryItem[];
  recentItems: GalleryItem[];
  seriesList: SeriesWithPages[];
  draftGenerations: GenerationRecord[];
  search: string;
  favoritesOnly: boolean;
  stackSeries: boolean;
  filterType: GalleryFilterType;
  loading: boolean;
  hasMore: boolean;
  limit: number;
  selectedItem: GalleryItem | null;
  selectedStackSeriesId: string | null;
  selectedPageId: string | null;
  selectedGenerationId: string | null;
  lightboxItems: GalleryItem[];
  lightboxIndex: number;

  setSearch: (v: string) => void;
  setFavoritesOnly: (v: boolean) => void;
  setStackSeries: (v: boolean) => void;
  setFilterType: (v: GalleryFilterType) => void;
  setSelectedItem: (item: GalleryItem | null) => void;
  setSelectedStackSeriesId: (seriesId: string | null) => void;
  setSelectedPageId: (pageId: string | null) => void;
  setSelectedGenerationId: (generationId: string | null) => void;
  openLightbox: (items: GalleryItem[], startIndex?: number) => void;
  closeLightbox: () => void;
  stepLightbox: (delta: number) => void;
  loadGallery: (limit?: number) => Promise<void>;
  toggleFavorite: (assetId: string) => Promise<void>;
  deleteAsset: (assetId: string) => Promise<void>;
  regenerateGeneration: (generationId: string) => Promise<void>;
  deleteGeneration: (generationId: string) => Promise<void>;
}

export const useGalleryStore = create<GalleryState>((set, get) => ({
  items: [],
  recentItems: [],
  seriesList: [],
  draftGenerations: [],
  search: "",
  favoritesOnly: false,
  stackSeries: true,
  filterType: "all",
  loading: false,
  hasMore: false,
  limit: galleryPageSize,
  selectedItem: null,
  selectedStackSeriesId: null,
  selectedPageId: null,
  selectedGenerationId: null,
  lightboxItems: [],
  lightboxIndex: 0,

  setSearch: (search) => {
    if (get().search !== search) set({ search, limit: galleryPageSize, hasMore: false, loading: false });
  },
  setFavoritesOnly: (favoritesOnly) => {
    if (get().favoritesOnly !== favoritesOnly) set({ favoritesOnly, limit: galleryPageSize, hasMore: false, loading: false });
  },
  setStackSeries: (stackSeries) =>
    set((s) => ({
      stackSeries,
      selectedStackSeriesId: stackSeries ? s.selectedStackSeriesId : null,
      selectedPageId: stackSeries ? s.selectedPageId : null,
    })),
  setFilterType: (filterType) => set({ filterType }),
  setSelectedItem: (selectedItem) => set({ selectedItem }),
  setSelectedStackSeriesId: (selectedStackSeriesId) => set({ selectedStackSeriesId }),
  setSelectedPageId: (selectedPageId) => set({ selectedPageId }),
  setSelectedGenerationId: (selectedGenerationId) => set({ selectedGenerationId }),

  openLightbox: (lightboxItems, startIndex = 0) =>
    set({
      lightboxItems,
      lightboxIndex: Math.max(0, Math.min(startIndex, lightboxItems.length - 1)),
    }),

  closeLightbox: () => set({ lightboxItems: [], lightboxIndex: 0 }),

  stepLightbox: (delta) =>
    set((s) => {
      if (s.lightboxItems.length <= 1) return s;
      const len = s.lightboxItems.length;
      return { lightboxIndex: ((s.lightboxIndex + delta) % len + len) % len };
    }),

  loadGallery: async (limit = get().limit) => {
    const request = ++latestRequest;
    const { search, favoritesOnly } = get();
    const stale = () => request !== latestRequest || search !== get().search || favoritesOnly !== get().favoritesOnly;
    const isFiltered = Boolean(search.trim()) || favoritesOnly;
    set({ loading: true });
    try {
      const [items, seriesList, draftGenerations, unfilteredItems] = await Promise.all([
        api.listGallery({
          search: search.trim() || null,
          favorites_only: favoritesOnly,
          limit: limit + 1,
          offset: 0,
        }),
        api.listAllSeriesWithPages(),
        favoritesOnly
          ? Promise.resolve<GenerationRecord[]>([])
          : api.listUngeneratedGenerations(search.trim() || null, limit + 1),
        isFiltered
          ? api.listGallery({
              search: null,
              favorites_only: false,
              limit: 500,
              offset: 0,
            })
          : Promise.resolve<GalleryItem[] | null>(null),
      ]);
      if (stale()) return;
      const hasMore = items.length > limit || draftGenerations.length > limit;
      if (items.length > limit) items.pop();
      if (draftGenerations.length > limit) draftGenerations.pop();
      const recentItems = filterRecentGalleryItems(unfilteredItems ?? items, 3);
      set((s) => {
        const nextSelectedGenId =
          s.selectedGenerationId && draftGenerations.some((g) => g.id === s.selectedGenerationId)
            ? s.selectedGenerationId
            : null;
        const promotedItem =
          !nextSelectedGenId && s.selectedGenerationId
            ? items.find((i) => i.generation.id === s.selectedGenerationId) ?? null
            : null;
        const nextSelectedItem = s.selectedItem
          ? items.find((i) => i.asset.id === s.selectedItem?.asset.id) ?? null
          : promotedItem;

        return {
          items,
          limit,
          hasMore,
          recentItems,
          seriesList,
          draftGenerations,
          loading: false,
          selectedItem: nextSelectedItem,
          selectedGenerationId: nextSelectedGenId,
        };
      });
    } catch (err) {
      if (stale()) return;
      set({ loading: false });
      useSettingsStore
        .getState()
        .pushToast("error", t("gallery.toast.loadFailed", { error: formatAppError(err) }));
    }
  },

  toggleFavorite: async (assetId) => {
    const is_favorite = await api.toggleAssetFavorite(assetId);
    const update = (item: GalleryItem) => item.asset.id === assetId
      ? { ...item, asset: { ...item.asset, is_favorite } } : item;
    set((state) => ({
      items: state.items.map(update),
      recentItems: state.recentItems.map(update),
      selectedItem: state.selectedItem && update(state.selectedItem),
      lightboxItems: state.lightboxItems.map(update),
    }));
    if (get().favoritesOnly || get().loading) await get().loadGallery();
  },

  deleteAsset: async (assetId) => {
    const targetItem =
      get().items.find((i) => i.asset.id === assetId) ??
      (get().selectedItem?.asset.id === assetId ? get().selectedItem : null);
    await api.deleteAsset(assetId);

    set((s) => ({
      selectedItem: s.selectedItem?.asset.id === assetId ? null : s.selectedItem,
      selectedGenerationId:
        targetItem && s.selectedGenerationId === targetItem.generation.id
          ? null
          : s.selectedGenerationId,
    }));
    await get().loadGallery();
    useSettingsStore.getState().pushToast("info", t("gallery.toast.deletedAsset"));
  },

  regenerateGeneration: async (generationId) => {
    try {
      await api.regenerateFromGeneration(generationId);
      await get().loadGallery();
      useSettingsStore.getState().pushToast("info", t("gallery.toast.regenStarted"));
    } catch (err) {
      useSettingsStore
        .getState()
        .pushToast("error", t("gallery.toast.regenFailed", { error: formatAppError(err) }));
    }
  },

  deleteGeneration: async (generationId) => {
    try {
      await api.deleteGeneration(generationId);
      set((s) => ({
        selectedGenerationId:
          s.selectedGenerationId === generationId ? null : s.selectedGenerationId,
      }));
      await get().loadGallery();
      useSettingsStore.getState().pushToast("info", t("gallery.toast.deletedGen"));
    } catch (err) {
      useSettingsStore
        .getState()
        .pushToast("error", t("gallery.toast.deleteGenFailed", { error: formatAppError(err) }));
    }
  },
}));
