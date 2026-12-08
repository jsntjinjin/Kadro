import { create } from "zustand";
import { t } from "@/i18n";
import { formatAppError } from "@/i18n/errorTranslator";
import { SERIES_TYPE_PRESETS, syncRecipeSocialSize } from "@/lib/presets";
import { api } from "@/lib/tauri-api";
import type {
  GenerationParams,
  PackItem,
  RecipeBlocks,
  ReferenceImageSlot,
  ReferenceRole,
  SeriesPage,
  SeriesPageEvent,
  SeriesPageInput,
  SeriesProject,
  SeriesProjectInput,
  SeriesWithPages,
} from "@/types";
import { useSettingsStore } from "./settingsStore";
import { useStudioStore } from "./studioStore";
import { useGalleryStore } from "./galleryStore";

export type SeriesPackTarget = { type: "global" } | { type: "page"; pageId: string } | null;

const EMPTY_RECIPE: RecipeBlocks = {
  style_id: null,
  style_label: null,
  style_prompt: null,
  color_id: null,
  color_label: null,
  color_prompt: null,
  layout_id: null,
  layout_label: null,
  layout_prompt: null,
  social_size_id: "size-3-4",
  social_size_label: "3:4 竖版",
};

interface SeriesState {
  seriesList: SeriesProject[];
  activeSeries: SeriesWithPages | null;
  planning: boolean;
  activeBatchJobId: string | null;
  packPickerTarget: SeriesPackTarget;
  lightboxUrl: string | null;

  setPackPickerTarget: (target: SeriesPackTarget) => void;
  setLightboxUrl: (url: string | null) => void;

  loadSeriesList: () => Promise<void>;
  selectSeries: (seriesId: string) => Promise<void>;
  createNewSeries: () => Promise<SeriesWithPages | null>;
  saveProjectPatch: (patch: Partial<SeriesProjectInput>) => Promise<void>;
  deleteSeries: (seriesId: string) => Promise<void>;

  runAiPlan: () => Promise<void>;
  savePage: (page: SeriesPage) => Promise<void>;
  addBlankPage: () => Promise<void>;
  deletePage: (pageId: string) => Promise<void>;
  movePage: (pageId: string, direction: -1 | 1) => Promise<void>;

  addGlobalRef: (slot: ReferenceImageSlot) => Promise<void>;
  updateGlobalRefRole: (slotId: string, role: ReferenceRole) => Promise<void>;
  removeGlobalRef: (slotId: string) => Promise<void>;
  addPageRef: (pageId: string, slot: ReferenceImageSlot) => Promise<void>;
  removePageRef: (pageId: string, slotId: string) => Promise<void>;
  injectPackItemToTarget: (item: PackItem) => Promise<void>;

  startBatch: (forceAll: boolean) => Promise<void>;
  generateSinglePage: (pageId: string, seriesIdOverride?: string) => Promise<void>;
  setPageActiveAsset: (pageId: string, assetId: string) => Promise<void>;
  deletePageAsset: (assetId: string) => Promise<void>;
  cancelBatch: () => Promise<void>;
  exportSeries: (targetDir: string) => Promise<void>;

  handlePageEvent: (ev: SeriesPageEvent) => void;
  setBatchJobFinished: (jobId: string) => void;
}

function projectToInput(p: SeriesProject, patch: Partial<SeriesProjectInput> = {}): SeriesProjectInput {
  return {
    id: p.id,
    title: patch.title ?? p.title,
    topic: patch.topic ?? p.topic,
    series_type: patch.series_type ?? p.series_type,
    target_count: patch.target_count ?? p.target_count,
    target_lang: patch.target_lang ?? p.target_lang,
    style_bible: patch.style_bible ?? p.style_bible,
    recipe_blocks_json: patch.recipe_blocks_json ?? p.recipe_blocks_json,
    global_refs_json: patch.global_refs_json ?? p.global_refs_json,
    identity_guard_enabled: patch.identity_guard_enabled ?? p.identity_guard_enabled,
    prompt_model_id: patch.prompt_model_id !== undefined ? patch.prompt_model_id : p.prompt_model_id,
    image_model_id: patch.image_model_id !== undefined ? patch.image_model_id : p.image_model_id,
    params_json: patch.params_json ?? p.params_json,
    concurrency: patch.concurrency ?? p.concurrency,
  };
}

export function parseJsonSafe<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export const useSeriesStore = create<SeriesState>((set, get) => ({
  seriesList: [],
  activeSeries: null,
  planning: false,
  activeBatchJobId: null,
  packPickerTarget: null,
  lightboxUrl: null,

  setPackPickerTarget: (packPickerTarget) => set({ packPickerTarget }),
  setLightboxUrl: (lightboxUrl) => set({ lightboxUrl }),

  loadSeriesList: async () => {
    const list = await api.listSeries();
    set({ seriesList: list });
    const current = get().activeSeries;
    if (!current && list.length > 0) {
      await get().selectSeries(list[0].id);
    } else if (current && !list.some((s) => s.id === current.project.id)) {
      set({ activeSeries: list[0] ? await api.getSeriesWithPages(list[0].id) : null });
    }
  },

  selectSeries: async (seriesId) => {
    const data = await api.getSeriesWithPages(seriesId);
    set({ activeSeries: data });
  },

  createNewSeries: async () => {
    const { models, settings, pushToast } = useSettingsStore.getState();
    const promptModelId =
      settings.default_prompt_model_id ||
      models.find((m) => m.role === "prompt_llm")?.id ||
      null;
    const imageModelId =
      settings.default_image_model_id ||
      models.find((m) => m.role === "image_gen")?.id ||
      null;
    const preset = SERIES_TYPE_PRESETS[0];
    const params: GenerationParams = {
      size: preset.defaultSize,
      resolution: null,
      quality: null,
      background: null,
      n: 1,
      extra_body: {},
    };

    try {
      const created = await api.saveSeries({
        title: t("series.defaultTitle"),
        topic: "",
        series_type: preset.id,
        target_count: preset.defaultCount,
        target_lang: settings.default_prompt_lang || "en",
        style_bible: "",
        recipe_blocks_json: JSON.stringify(syncRecipeSocialSize(EMPTY_RECIPE, preset.defaultSize)),
        global_refs_json: "[]",
        identity_guard_enabled: settings.identity_guard_default,
        prompt_model_id: promptModelId,
        image_model_id: imageModelId,
        params_json: JSON.stringify(params),
        concurrency: Math.min(4, Math.max(1, settings.default_concurrency || 2)),
      });
      const full = await api.getSeriesWithPages(created.id);
      const list = await api.listSeries();
      set({ seriesList: list, activeSeries: full });
      return full;
    } catch (err) {
      pushToast("error", t("series.toast.createFailed", { error: formatAppError(err) }));
      return null;
    }
  },

  saveProjectPatch: async (patch) => {
    const active = get().activeSeries;
    if (!active) return;
    const updated = await api.saveSeries(projectToInput(active.project, patch));
    set((s) => ({
      activeSeries: s.activeSeries ? { ...s.activeSeries, project: updated } : null,
      seriesList: s.seriesList.map((item) => (item.id === updated.id ? updated : item)),
    }));
  },

  deleteSeries: async (seriesId) => {
    const { pushToast } = useSettingsStore.getState();
    try {
      const deletedCount = await api.deleteSeries(seriesId);
      const list = await api.listSeries();
      const wasActive = get().activeSeries?.project.id === seriesId;
      const nextActive =
        wasActive && list[0]
          ? await api.getSeriesWithPages(list[0].id)
          : wasActive
            ? null
            : get().activeSeries;
      set({ seriesList: list, activeSeries: nextActive });
      await useGalleryStore.getState().loadGallery();
      pushToast(
        "info",
        deletedCount > 0
          ? t("series.toast.deletedWithImages", { count: deletedCount })
          : t("series.toast.deletedProject"),
      );
    } catch (err) {
      pushToast("error", t("series.toast.deleteFailed", { error: formatAppError(err) }));
      throw err;
    }
  },

  runAiPlan: async () => {
    const { pushToast, models, settings } = useSettingsStore.getState();
    let active = get().activeSeries;
    if (!active) {
      active = await get().createNewSeries();
      if (!active) return;
    }
    const p = active.project;
    if (!p.topic.trim()) {
      pushToast("error", t("series.toast.enterTopic"));
      return;
    }
    const promptModelId =
      p.prompt_model_id ||
      settings.default_prompt_model_id ||
      models.find((m) => m.role === "prompt_llm")?.id;
    if (!promptModelId) {
      pushToast("error", t("series.toast.bindPromptModel"));
      return;
    }

    set({ planning: true });
    try {
      const parsedRecipe = parseJsonSafe<RecipeBlocks>(p.recipe_blocks_json, EMPTY_RECIPE);
      const parsedParams = parseJsonSafe<GenerationParams>(p.params_json, {
        size: "3:4",
        resolution: null,
        quality: null,
        background: null,
        n: 1,
        extra_body: {},
      });
      const syncedRecipe = syncRecipeSocialSize(parsedRecipe, parsedParams.size);
      if (
        syncedRecipe.social_size_id !== parsedRecipe.social_size_id ||
        syncedRecipe.social_size_label !== parsedRecipe.social_size_label
      ) {
        const updatedProject = await api.saveSeries(
          projectToInput(p, { recipe_blocks_json: JSON.stringify(syncedRecipe) }),
        );
        set((s) => ({
          activeSeries: s.activeSeries ? { ...s.activeSeries, project: updatedProject } : null,
          seriesList: s.seriesList.map((item) =>
            item.id === updatedProject.id ? updatedProject : item,
          ),
        }));
      }

      const planned = await api.planSeriesWithAi({
        series_id: p.id,
        topic: p.topic,
        series_type: p.series_type,
        target_count: p.target_count,
        target_lang: p.target_lang,
        prompt_model_id: promptModelId,
        recipe_blocks: syncedRecipe,
        global_refs: parseJsonSafe<ReferenceImageSlot[]>(p.global_refs_json, []),
      });
      const list = await api.listSeries();
      set({ activeSeries: planned, seriesList: list, planning: false });
      void useGalleryStore.getState().loadGallery();
      if (planned.project.id !== p.id) {
        pushToast(
          "success",
          t("series.toast.plannedAsNew", {
            title: planned.project.title,
            count: planned.pages.length,
          }),
        );
      } else {
        pushToast(
          "success",
          t("series.toast.planned", {
            title: planned.project.title,
            count: planned.pages.length,
          }),
        );
      }
    } catch (err) {
      set({ planning: false });
      pushToast("error", t("series.toast.planFailed", { error: formatAppError(err) }));
    }
  },

  savePage: async (page) => {
    const input: SeriesPageInput = {
      id: page.id,
      series_id: page.series_id,
      page_index: page.page_index,
      page_role: page.page_role,
      title: page.title,
      copy_text: page.copy_text,
      layout_hint: page.layout_hint,
      prompt: page.prompt,
      negative_prompt: page.negative_prompt,
      page_refs_json: page.page_refs_json,
    };
    const saved = await api.saveSeriesPage(input);
    set((s) => ({
      activeSeries: s.activeSeries
        ? {
            ...s.activeSeries,
            pages: s.activeSeries.pages.map((p) => (p.id === saved.id ? saved : p)),
          }
        : null,
    }));
  },

  addBlankPage: async () => {
    const active = get().activeSeries;
    if (!active) return;
    const nextIdx = active.pages.length;
    const created = await api.saveSeriesPage({
      series_id: active.project.id,
      page_index: nextIdx,
      page_role: nextIdx === 0 ? "cover" : "step",
      title: t("series.defaultPageTitle", { num: nextIdx + 1 }),
      copy_text: "",
      layout_hint: "",
      prompt: "",
      negative_prompt: "",
      page_refs_json: "[]",
    });
    set((s) => ({
      activeSeries: s.activeSeries
        ? { ...s.activeSeries, pages: [...s.activeSeries.pages, created] }
        : null,
    }));
  },

  deletePage: async (pageId) => {
    const active = get().activeSeries;
    if (!active) return;
    const { pushToast } = useSettingsStore.getState();
    try {
      const deletedCount = await api.deleteSeriesPage(pageId);
      const remaining = active.pages.filter((p) => p.id !== pageId).map((p) => p.id);
      const reordered = await api.reorderSeriesPages(active.project.id, remaining);
      set((s) => ({
        activeSeries: s.activeSeries ? { ...s.activeSeries, pages: reordered } : null,
      }));
      await useGalleryStore.getState().loadGallery();
      pushToast(
        "info",
        deletedCount > 0
          ? t("series.toast.deletedPageWithImages", { count: deletedCount })
          : t("series.toast.deletedPage"),
      );
    } catch (err) {
      pushToast("error", t("series.toast.deletePageFailed", { error: formatAppError(err) }));
      throw err;
    }
  },

  movePage: async (pageId, direction) => {
    const active = get().activeSeries;
    if (!active) return;
    const idx = active.pages.findIndex((p) => p.id === pageId);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= active.pages.length) return;
    const copy = [...active.pages];
    const [moved] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, moved);
    const reordered = await api.reorderSeriesPages(
      active.project.id,
      copy.map((p) => p.id),
    );
    set((s) => ({
      activeSeries: s.activeSeries ? { ...s.activeSeries, pages: reordered } : null,
    }));
  },

  addGlobalRef: async (slot) => {
    const active = get().activeSeries;
    if (!active) return;
    const current = parseJsonSafe<ReferenceImageSlot[]>(active.project.global_refs_json, []);
    await get().saveProjectPatch({ global_refs_json: JSON.stringify([...current, slot]) });
  },

  updateGlobalRefRole: async (slotId, role) => {
    const active = get().activeSeries;
    if (!active) return;
    const current = parseJsonSafe<ReferenceImageSlot[]>(active.project.global_refs_json, []);
    const next = current.map((r) => (r.id === slotId ? { ...r, role } : r));
    await get().saveProjectPatch({ global_refs_json: JSON.stringify(next) });
  },

  removeGlobalRef: async (slotId) => {
    const active = get().activeSeries;
    if (!active) return;
    const current = parseJsonSafe<ReferenceImageSlot[]>(active.project.global_refs_json, []);
    await get().saveProjectPatch({
      global_refs_json: JSON.stringify(current.filter((r) => r.id !== slotId)),
    });
  },

  addPageRef: async (pageId, slot) => {
    const active = get().activeSeries;
    const page = active?.pages.find((p) => p.id === pageId);
    if (!page) return;
    const refs = parseJsonSafe<ReferenceImageSlot[]>(page.page_refs_json, []);
    await get().savePage({
      ...page,
      page_refs_json: JSON.stringify([...refs, slot]),
    });
  },

  removePageRef: async (pageId, slotId) => {
    const active = get().activeSeries;
    const page = active?.pages.find((p) => p.id === pageId);
    if (!page) return;
    const refs = parseJsonSafe<ReferenceImageSlot[]>(page.page_refs_json, []);
    await get().savePage({
      ...page,
      page_refs_json: JSON.stringify(refs.filter((r) => r.id !== slotId)),
    });
  },

  injectPackItemToTarget: async (item) => {
    const target = get().packPickerTarget;
    const active = get().activeSeries;
    const { pushToast } = useSettingsStore.getState();
    if (!active || !target) return;

    if (item.kind === "style_block" || item.kind === "color_block" || item.kind === "layout_block") {
      const blocks = parseJsonSafe<RecipeBlocks>(active.project.recipe_blocks_json, EMPTY_RECIPE);
      if (item.kind === "style_block") {
        blocks.style_id = item.id;
        blocks.style_label = item.title;
        blocks.style_prompt = item.prompt_snippet || item.title;
      } else if (item.kind === "color_block") {
        blocks.color_id = item.id;
        blocks.color_label = item.title;
        blocks.color_prompt = item.prompt_snippet || item.title;
      } else {
        blocks.layout_id = item.id;
        blocks.layout_label = item.title;
        blocks.layout_prompt = item.prompt_snippet || item.title;
      }
      await get().saveProjectPatch({ recipe_blocks_json: JSON.stringify(blocks) });
      pushToast("success", t("series.toast.appliedBlock", { title: item.title }));
      return;
    }

    if (!item.image_rel_path) return;
    const role: ReferenceRole =
      item.role === "face"
        ? "subject"
        : (["subject", "pose", "clothes", "style", "general"].includes(item.role)
            ? (item.role as ReferenceRole)
            : "general");
    const slot: ReferenceImageSlot = {
      id: crypto.randomUUID(),
      role,
      source: "pack",
      local_path: item.image_rel_path,
      pack_id: item.pack_id,
      pack_item_id: item.id || null,
      label: item.title,
    };

    if (target.type === "global") {
      await get().addGlobalRef(slot);
      pushToast("success", t("series.toast.addedGlobalRef", { title: item.title }));
    } else {
      await get().addPageRef(target.pageId, slot);
      pushToast("success", t("series.toast.addedPageRef", { title: item.title }));
    }
  },

  startBatch: async (forceAll) => {
    const active = get().activeSeries;
    const { pushToast } = useSettingsStore.getState();
    if (!active || active.pages.length === 0) {
      pushToast("error", t("series.toast.needPages"));
      return;
    }
    try {
      const jobId = await api.startSeriesBatchGeneration({
        series_id: active.project.id,
        page_ids: null,
        force_all: forceAll,
      });
      set({ activeBatchJobId: jobId });
      await useStudioStore.getState().refreshJobs();
      pushToast("info", t("series.toast.batchStarted"));
    } catch (err) {
      pushToast("error", t("series.toast.batchStartFailed", { error: formatAppError(err) }));
    }
  },

  generateSinglePage: async (pageId, seriesIdOverride) => {
    const active = get().activeSeries;
    const targetSeriesId = seriesIdOverride || active?.project.id;
    const { pushToast } = useSettingsStore.getState();
    if (!targetSeriesId) return;
    try {
      const jobId = await api.startSeriesBatchGeneration({
        series_id: targetSeriesId,
        page_ids: [pageId],
        force_all: true,
      });
      set({ activeBatchJobId: jobId });
      await useStudioStore.getState().refreshJobs();
    } catch (err) {
      pushToast("error", t("series.toast.pageGenFailed", { error: formatAppError(err) }));
    }
  },

  setPageActiveAsset: async (pageId, assetId) => {
    const updatedPage = await api.setSeriesPageActiveAsset(pageId, assetId);
    set((s) => ({
      activeSeries: s.activeSeries
        ? {
            ...s.activeSeries,
            pages: s.activeSeries.pages.map((p) => (p.id === updatedPage.id ? updatedPage : p)),
          }
        : null,
    }));
    void useGalleryStore.getState().loadGallery();
  },

  deletePageAsset: async (assetId) => {
    await useGalleryStore.getState().deleteAsset(assetId);
    const activeId = get().activeSeries?.project.id;
    if (activeId) {
      await get().selectSeries(activeId);
    }
  },

  cancelBatch: async () => {
    const jobId = get().activeBatchJobId;
    if (jobId) {
      await api.cancelSeriesBatch(jobId);
      set({ activeBatchJobId: null });
      await useStudioStore.getState().refreshJobs();
    }
  },

  exportSeries: async (targetDir) => {
    const active = get().activeSeries;
    const { pushToast } = useSettingsStore.getState();
    if (!active) return;
    try {
      const count = await api.exportSeriesFolder(active.project.id, targetDir);
      pushToast("success", t("series.toast.exported", { count }));
    } catch (err) {
      pushToast("error", t("series.toast.exportFailed", { error: formatAppError(err) }));
    }
  },

  handlePageEvent: (ev) => {
    set((s) => {
      if (!s.activeSeries || s.activeSeries.project.id !== ev.series_id) return s;
      return {
        activeSeries: {
          ...s.activeSeries,
          pages: s.activeSeries.pages.map((p) =>
            p.id === ev.page_id
              ? {
                  ...p,
                  status: ev.status,
                  generation_id: ev.generation_id ?? p.generation_id,
                  asset_id: ev.asset_id ?? p.asset_id,
                  file_path: ev.file_path ?? p.file_path,
                  thumb_path: ev.thumb_path ?? p.thumb_path,
                  error_message: ev.error_message,
                }
              : p,
          ),
        },
      };
    });
    if (ev.status === "succeeded" && get().activeSeries?.project.id === ev.series_id) {
      void get().selectSeries(ev.series_id);
    }
  },

  setBatchJobFinished: (jobId) => {
    if (get().activeBatchJobId === jobId) {
      set({ activeBatchJobId: null });
      const activeId = get().activeSeries?.project.id;
      if (activeId) {
        void get().selectSeries(activeId);
        void get().loadSeriesList();
      }
    }
  },
}));
