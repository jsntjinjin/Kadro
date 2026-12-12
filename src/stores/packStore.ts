import { create } from "zustand";
import { t } from "@/i18n";
import { formatAppError } from "@/i18n/errorTranslator";
import { api } from "@/lib/tauri-api";
import type { AssetPack, PackFacets, PackItem } from "@/types";
import { useSettingsStore } from "./settingsStore";

let latestSearch = 0;
let latestFacets = 0;

interface PackState {
  packs: AssetPack[];
  items: PackItem[];
  total: number;
  facets: PackFacets;
  selectedPackId: string | null;
  search: string;
  selectedCategory: string | null;
  selectedRole: string | null;
  loading: boolean;
  scanning: boolean;

  setSelectedPackId: (id: string | null) => void;
  setSearch: (v: string) => void;
  setSelectedCategory: (v: string | null) => void;
  setSelectedRole: (v: string | null) => void;
  loadPacksAndSearch: () => Promise<void>;
  searchItems: (offset?: number, append?: boolean) => Promise<void>;
  mountPack: (folderPath: string) => Promise<void>;
  rescanPack: (packId: string) => Promise<void>;
  unmountPack: (packId: string) => Promise<void>;
}

export const usePackStore = create<PackState>((set, get) => ({
  packs: [],
  items: [],
  total: 0,
  facets: { categories: [], roles: [], kinds: [] },
  selectedPackId: null,
  search: "",
  selectedCategory: null,
  selectedRole: null,
  loading: false,
  scanning: false,

  setSelectedPackId: (selectedPackId) => {
    if (selectedPackId !== get().selectedPackId || get().selectedCategory !== null)
      set({ selectedPackId, selectedCategory: null, items: [], total: 0, loading: false });
  },
  setSearch: (search) => {
    if (search !== get().search) set({ search, items: [], total: 0, loading: false });
  },
  setSelectedCategory: (selectedCategory) => {
    if (selectedCategory !== get().selectedCategory) set({ selectedCategory, items: [], total: 0, loading: false });
  },
  setSelectedRole: (selectedRole) => {
    if (selectedRole !== get().selectedRole) set({ selectedRole, items: [], total: 0, loading: false });
  },

  loadPacksAndSearch: async () => {
    const request = ++latestFacets;
    const { selectedPackId } = get();
    const sfwOnly = useSettingsStore.getState().settings.sfw_only;
    const [packs, facets] = await Promise.all([
      api.listAssetPacks(),
      api.getPackFacets(selectedPackId, sfwOnly),
    ]);
    if (request !== latestFacets || selectedPackId !== get().selectedPackId ||
        sfwOnly !== useSettingsStore.getState().settings.sfw_only) return;
    set({ packs, facets });
    await get().searchItems(0, false);
  },

  searchItems: async (offset = 0, append = false) => {
    const { selectedPackId, search, selectedCategory, selectedRole, items, loading } = get();
    if (append && (loading || offset !== items.length)) return;
    const request = ++latestSearch;
    const sfwOnly = useSettingsStore.getState().settings.sfw_only;
    const stale = () => request !== latestSearch || items !== get().items ||
      sfwOnly !== useSettingsStore.getState().settings.sfw_only;
    set({ loading: true });
    try {
      const res = await api.searchPackItems({
        pack_id: selectedPackId,
        search: search.trim() || null,
        category: selectedCategory,
        role: selectedRole,
        kind: null,
        sfw_only: sfwOnly,
        limit: 120,
        offset,
      });
      if (stale()) return;
      set({
        items: append ? [...items, ...res.items] : res.items,
        total: res.total,
        loading: false,
      });
    } catch (err) {
      if (stale()) return;
      set({ loading: false });
      useSettingsStore
        .getState()
        .pushToast("error", t("packs.toast.searchFailed", { error: formatAppError(err) }));
    }
  },

  mountPack: async (folderPath) => {
    const { pushToast } = useSettingsStore.getState();
    set({ scanning: true });
    try {
      const pack = await api.mountAssetPack(folderPath);
      set({ scanning: false });
      get().setSelectedPackId(pack.id);
      await get().loadPacksAndSearch();
      pushToast("success", t("packs.toast.mounted", { name: pack.name, count: pack.item_count }));
    } catch (err) {
      set({ scanning: false });
      pushToast("error", t("packs.toast.mountFailed", { error: formatAppError(err) }));
    }
  },

  rescanPack: async (packId) => {
    const { pushToast } = useSettingsStore.getState();
    set({ scanning: true });
    try {
      const pack = await api.rescanAssetPack(packId);
      set({ scanning: false });
      await get().loadPacksAndSearch();
      pushToast(
        "success",
        t("packs.toast.rescanned", { name: pack.name, count: pack.item_count }),
      );
    } catch (err) {
      set({ scanning: false });
      pushToast("error", t("packs.toast.rescanFailed", { error: formatAppError(err) }));
    }
  },

  unmountPack: async (packId) => {
    await api.unmountAssetPack(packId);
    if (get().selectedPackId === packId) {
      get().setSelectedPackId(null);
    }
    await get().loadPacksAndSearch();
    useSettingsStore.getState().pushToast("info", t("packs.toast.unmounted"));
  },
}));
