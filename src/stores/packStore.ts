import { create } from "zustand";
import { api } from "@/lib/tauri-api";
import type { AssetPack, PackFacets, PackItem } from "@/types";
import { useSettingsStore } from "./settingsStore";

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

  setSelectedPackId: (selectedPackId) => set({ selectedPackId, selectedCategory: null }),
  setSearch: (search) => set({ search }),
  setSelectedCategory: (selectedCategory) => set({ selectedCategory }),
  setSelectedRole: (selectedRole) => set({ selectedRole }),

  loadPacksAndSearch: async () => {
    const sfwOnly = useSettingsStore.getState().settings.sfw_only;
    const [packs, facets] = await Promise.all([
      api.listAssetPacks(),
      api.getPackFacets(get().selectedPackId, sfwOnly),
    ]);
    set({ packs, facets });
    await get().searchItems(0, false);
  },

  searchItems: async (offset = 0, append = false) => {
    const { selectedPackId, search, selectedCategory, selectedRole } = get();
    const sfwOnly = useSettingsStore.getState().settings.sfw_only;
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
      set((s) => ({
        items: append ? [...s.items, ...res.items] : res.items,
        total: res.total,
        loading: false,
      }));
    } catch (err) {
      set({ loading: false });
      useSettingsStore.getState().pushToast("error", `检索素材失败: ${String(err)}`);
    }
  },

  mountPack: async (folderPath) => {
    const { pushToast } = useSettingsStore.getState();
    set({ scanning: true });
    try {
      const pack = await api.mountAssetPack(folderPath);
      set({ scanning: false, selectedPackId: pack.id });
      await get().loadPacksAndSearch();
      pushToast("success", `已挂载「${pack.name}」，共索引 ${pack.item_count} 条素材`);
    } catch (err) {
      set({ scanning: false });
      pushToast("error", `挂载失败: ${String(err)}`);
    }
  },

  rescanPack: async (packId) => {
    const { pushToast } = useSettingsStore.getState();
    set({ scanning: true });
    try {
      const pack = await api.rescanAssetPack(packId);
      set({ scanning: false });
      await get().loadPacksAndSearch();
      pushToast("success", `已重新扫描「${pack.name}」(${pack.item_count} 条)`);
    } catch (err) {
      set({ scanning: false });
      pushToast("error", `重新扫描失败: ${String(err)}`);
    }
  },

  unmountPack: async (packId) => {
    await api.unmountAssetPack(packId);
    if (get().selectedPackId === packId) {
      set({ selectedPackId: null, selectedCategory: null });
    }
    await get().loadPacksAndSearch();
    useSettingsStore.getState().pushToast("info", "已卸载外挂素材包");
  },
}));
