import { create } from "zustand";
import { t } from "@/i18n";
import { formatAppError } from "@/i18n/errorTranslator";
import { api } from "@/lib/tauri-api";
import type { InspirationTemplate, InspirationTemplateInput } from "@/types";
import { useSettingsStore } from "./settingsStore";

let latestRequest = 0;

interface InspirationState {
  items: InspirationTemplate[];
  search: string;
  selectedCategory: string | null;
  favoritesOnly: boolean;
  loading: boolean;
  saving: boolean;

  setSearch: (v: string) => void;
  setSelectedCategory: (v: string | null) => void;
  setFavoritesOnly: (v: boolean) => void;
  loadInspirations: () => Promise<void>;
  saveInspiration: (input: InspirationTemplateInput) => Promise<InspirationTemplate>;
  deleteInspiration: (id: string) => Promise<void>;
  toggleFavorite: (id: string) => Promise<void>;
  markUsed: (id: string) => Promise<void>;
}

export const useInspirationStore = create<InspirationState>((set, get) => ({
  items: [],
  search: "",
  selectedCategory: null,
  favoritesOnly: false,
  loading: false,
  saving: false,

  setSearch: (search) => set({ search }),
  setSelectedCategory: (selectedCategory) => set({ selectedCategory }),
  setFavoritesOnly: (favoritesOnly) => set({ favoritesOnly }),

  loadInspirations: async () => {
    const request = ++latestRequest;
    const { search, selectedCategory, favoritesOnly } = get();
    const stale = () => request !== latestRequest || search !== get().search ||
      selectedCategory !== get().selectedCategory || favoritesOnly !== get().favoritesOnly;
    set({ loading: true });
    try {
      const items = await api.listInspirations({
        search: search.trim() || null,
        category: selectedCategory,
        favorites_only: favoritesOnly,
        limit: 300,
      });
      if (!stale()) set({ items, loading: false });
    } catch (err) {
      if (stale()) return;
      set({ loading: false });
      useSettingsStore
        .getState()
        .pushToast("error", t("inspirations.toast.loadFailed", { error: formatAppError(err) }));
    }
  },

  saveInspiration: async (input) => {
    set({ saving: true });
    try {
      const saved = await api.saveInspiration(input);
      set({ saving: false });
      await get().loadInspirations();
      return saved;
    } catch (err) {
      set({ saving: false });
      throw err;
    }
  },

  deleteInspiration: async (id) => {
    await api.deleteInspiration(id);
    set((s) => ({ items: s.items.filter((item) => item.id !== id) }));
    if (get().loading) await get().loadInspirations();
    useSettingsStore.getState().pushToast("info", t("inspirations.toast.deleted"));
  },

  toggleFavorite: async (id) => {
    const next = await api.toggleInspirationFavorite(id);
    set((s) => ({
      items: s.favoritesOnly && !next ? s.items.filter((item) => item.id !== id)
        : s.items.map((item) => item.id === id ? { ...item, is_favorite: next } : item),
    }));
    if (get().loading) await get().loadInspirations();
  },

  markUsed: async (id) => {
    try {
      const nextCount = await api.incrementInspirationUsage(id);
      set((s) => ({
        items: s.items.map((item) =>
          item.id === id ? { ...item, usage_count: nextCount } : item,
        ),
      }));
    } catch {
      // Usage count update is non-blocking
    }
  },
}));
