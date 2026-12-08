import { create } from "zustand";
import { getLocale, setUiLanguage, t } from "@/i18n";
import { formatAppError } from "@/i18n/errorTranslator";
import { api } from "@/lib/tauri-api";
import type {
  AppSettings,
  ModelInput,
  ModelRecord,
  PromptTemplate,
  PromptTemplateInput,
  Provider,
  ProviderInput,
  RecipeBlockPreset,
  RecipeBlockPresetInput,
  StorageLocationInfo,
} from "@/types";

export type NavTab = "studio" | "series" | "gallery" | "inspirations" | "packs" | "settings";

export interface ToastItem {
  id: string;
  type: "info" | "success" | "error";
  message: string;
}

interface SettingsState {
  activeTab: NavTab;
  providers: Provider[];
  models: ModelRecord[];
  templates: PromptTemplate[];
  recipeBlocks: RecipeBlockPreset[];
  settings: AppSettings;
  dataDirPath: string;
  storageInfo: StorageLocationInfo | null;
  switchingStorage: boolean;
  loading: boolean;
  initialized: boolean;
  toasts: ToastItem[];

  setActiveTab: (tab: NavTab) => void;
  pushToast: (type: ToastItem["type"], message: string) => void;
  dismissToast: (id: string) => void;
  bootstrap: () => Promise<void>;
  setCustomStorageDir: (
    targetDir: string,
    migrateExisting: boolean,
  ) => Promise<StorageLocationInfo>;
  resetStorageDirToDefault: (migrateBack: boolean) => Promise<StorageLocationInfo>;
  saveProvider: (input: ProviderInput) => Promise<Provider>;
  deleteProvider: (id: string) => Promise<void>;
  saveModel: (input: ModelInput) => Promise<ModelRecord>;
  deleteModel: (id: string) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  saveTemplate: (input: PromptTemplateInput) => Promise<PromptTemplate>;
  deleteTemplate: (id: string) => Promise<void>;
  saveRecipeBlock: (input: RecipeBlockPresetInput) => Promise<RecipeBlockPreset>;
  deleteRecipeBlock: (id: string) => Promise<void>;
}

const DEFAULT_SETTINGS: AppSettings = {
  default_prompt_model_id: null,
  default_image_model_id: null,
  theme: "dark",
  sfw_only: true,
  identity_guard_default: true,
  default_prompt_lang: "en",
  default_concurrency: 2,
  ui_font_size: "standard",
  ui_language: "system",
};

function applyAppearance(settings: AppSettings) {
  document.documentElement.setAttribute("data-theme", settings.theme || "dark");
  document.documentElement.setAttribute("data-font-size", settings.ui_font_size || "standard");
  const resolved = setUiLanguage(settings.ui_language || "system");
  void api.syncUiLocale(resolved).catch(() => {});
}

function resolveValidDefaultPatch(
  models: ModelRecord[],
  settings: AppSettings,
): Partial<AppSettings> {
  const promptModels = models.filter((m) => m.role === "prompt_llm");
  const imageModels = models.filter((m) => m.role === "image_gen");
  const patch: Partial<AppSettings> = {};

  const hasValidPrompt =
    Boolean(settings.default_prompt_model_id) &&
    promptModels.some((m) => m.id === settings.default_prompt_model_id);
  if (!hasValidPrompt) {
    const next = promptModels[0]?.id ?? null;
    if (next !== settings.default_prompt_model_id) {
      patch.default_prompt_model_id = next;
    }
  }

  const hasValidImage =
    Boolean(settings.default_image_model_id) &&
    imageModels.some((m) => m.id === settings.default_image_model_id);
  if (!hasValidImage) {
    const next = imageModels[0]?.id ?? null;
    if (next !== settings.default_image_model_id) {
      patch.default_image_model_id = next;
    }
  }

  return patch;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  activeTab: "studio",
  providers: [],
  models: [],
  templates: [],
  recipeBlocks: [],
  settings: DEFAULT_SETTINGS,
  dataDirPath: "",
  storageInfo: null,
  switchingStorage: false,
  loading: false,
  initialized: false,
  toasts: [],

  setActiveTab: (tab) => set({ activeTab: tab }),

  pushToast: (type, message) => {
    const id = crypto.randomUUID();
    set((s) => ({ toasts: [...s.toasts.slice(-4), { id, type, message }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 3600);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  bootstrap: async () => {
    if (get().loading) return;
    set({ loading: true });
    try {
      const [providers, models, templates, recipeBlocks, loadedSettings, storageInfo] =
        await Promise.all([
          api.listProviders(),
          api.listModels(),
          api.listTemplates(),
          api.listRecipeBlocks(),
          api.getSettings(),
          api.getStorageLocation(),
        ]);
      const repairPatch = resolveValidDefaultPatch(models, loadedSettings);
      const settings =
        Object.keys(repairPatch).length > 0
          ? await api.saveSettings({ ...loadedSettings, ...repairPatch })
          : loadedSettings;
      applyAppearance(settings);
      set({
        providers,
        models,
        templates,
        recipeBlocks,
        settings,
        dataDirPath: storageInfo.active_dir,
        storageInfo,
        loading: false,
        initialized: true,
      });
    } catch (err) {
      set({ loading: false });
      get().pushToast(
        "error",
        t("toast.initFailed", { error: formatAppError(err, getLocale()) }),
      );
    }
  },

  setCustomStorageDir: async (targetDir, migrateExisting) => {
    set({ switchingStorage: true });
    try {
      const nextInfo = await api.setCustomDataDir(targetDir, migrateExisting);
      const [providers, models, templates, recipeBlocks, loadedSettings] = await Promise.all([
        api.listProviders(),
        api.listModels(),
        api.listTemplates(),
        api.listRecipeBlocks(),
        api.getSettings(),
      ]);
      const repairPatch = resolveValidDefaultPatch(models, loadedSettings);
      const settings =
        Object.keys(repairPatch).length > 0
          ? await api.saveSettings({ ...loadedSettings, ...repairPatch })
          : loadedSettings;
      applyAppearance(settings);
      set({
        providers,
        models,
        templates,
        recipeBlocks,
        settings,
        dataDirPath: nextInfo.active_dir,
        storageInfo: nextInfo,
        switchingStorage: false,
      });
      return nextInfo;
    } catch (err) {
      set({ switchingStorage: false });
      throw err;
    }
  },

  resetStorageDirToDefault: async (migrateBack) => {
    set({ switchingStorage: true });
    try {
      const nextInfo = await api.resetDataDirToDefault(migrateBack);
      const [providers, models, templates, recipeBlocks, loadedSettings] = await Promise.all([
        api.listProviders(),
        api.listModels(),
        api.listTemplates(),
        api.listRecipeBlocks(),
        api.getSettings(),
      ]);
      const repairPatch = resolveValidDefaultPatch(models, loadedSettings);
      const settings =
        Object.keys(repairPatch).length > 0
          ? await api.saveSettings({ ...loadedSettings, ...repairPatch })
          : loadedSettings;
      applyAppearance(settings);
      set({
        providers,
        models,
        templates,
        recipeBlocks,
        settings,
        dataDirPath: nextInfo.active_dir,
        storageInfo: nextInfo,
        switchingStorage: false,
      });
      return nextInfo;
    } catch (err) {
      set({ switchingStorage: false });
      throw err;
    }
  },

  saveProvider: async (input) => {
    const saved = await api.saveProvider(input);
    const providers = await api.listProviders();
    set({ providers });
    return saved;
  },

  deleteProvider: async (id) => {
    await api.deleteProvider(id);
    const [providers, models] = await Promise.all([api.listProviders(), api.listModels()]);
    const patch = resolveValidDefaultPatch(models, get().settings);
    set({ providers, models });
    if (Object.keys(patch).length > 0) {
      await get().updateSettings(patch);
    }
  },

  saveModel: async (input) => {
    const saved = await api.saveModel(input);
    const models = await api.listModels();
    const { settings } = get();
    const patch: Partial<AppSettings> = {};
    const promptValid =
      Boolean(settings.default_prompt_model_id) &&
      models.some((m) => m.role === "prompt_llm" && m.id === settings.default_prompt_model_id);
    if (saved.role === "prompt_llm" && !promptValid) {
      patch.default_prompt_model_id = saved.id;
    }
    const imageValid =
      Boolean(settings.default_image_model_id) &&
      models.some((m) => m.role === "image_gen" && m.id === settings.default_image_model_id);
    if (saved.role === "image_gen" && !imageValid) {
      patch.default_image_model_id = saved.id;
    }
    set({ models });
    if (Object.keys(patch).length > 0) {
      await get().updateSettings(patch);
    }
    return saved;
  },

  deleteModel: async (id) => {
    await api.deleteModel(id);
    const models = await api.listModels();
    const patch = resolveValidDefaultPatch(models, get().settings);
    set({ models });
    if (Object.keys(patch).length > 0) {
      await get().updateSettings(patch);
    }
  },

  updateSettings: async (patch) => {
    const merged = { ...get().settings, ...patch };
    const saved = await api.saveSettings(merged);
    applyAppearance(saved);
    set({ settings: saved });
  },

  saveTemplate: async (input) => {
    const saved = await api.saveTemplate(input);
    const templates = await api.listTemplates();
    set({ templates });
    return saved;
  },

  deleteTemplate: async (id) => {
    await api.deleteTemplate(id);
    const templates = await api.listTemplates();
    set({ templates });
  },

  saveRecipeBlock: async (input) => {
    const saved = await api.saveRecipeBlock(input);
    const recipeBlocks = await api.listRecipeBlocks();
    set({ recipeBlocks });
    return saved;
  },

  deleteRecipeBlock: async (id) => {
    await api.deleteRecipeBlock(id);
    const recipeBlocks = await api.listRecipeBlocks();
    set({ recipeBlocks });
  },
}));
