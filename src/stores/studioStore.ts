import { create } from "zustand";
import { t } from "@/i18n";
import { localizeDefaultRefLabel } from "@/i18n/domainHelpers";
import { formatAppError } from "@/i18n/errorTranslator";
import { api } from "@/lib/tauri-api";
import type {
  ActiveJobInfo,
  GenerationParams,
  GenerationRecord,
  PackItem,
  PromptTurn,
  RecipeBlocks,
  ReferenceImageSlot,
  ReferenceRole,
  TargetLang,
} from "@/types";
import {
  DEFAULT_ASPECT_RATIO,
  normalizeAspectRatioSize,
  syncRecipeSocialSize,
} from "@/lib/presets";
import { parseExtraBodyJson } from "@/lib/utils";
import { useSettingsStore } from "./settingsStore";

export interface PromptRevision {
  id: string;
  label: string;
  text: string;
  createdAt: number;
}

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

interface StudioState {
  rawPrompt: string;
  refinedPrompt: string;
  negativePrompt: string;
  templateId: string;
  targetLang: TargetLang;
  targetLangInitialized: boolean;
  promptModelId: string;
  imageModelId: string;
  recipeBlocks: RecipeBlocks;
  referenceImages: ReferenceImageSlot[];
  identityGuardEnabled: boolean;
  revisions: PromptRevision[];
  polishTurns: PromptTurn[];

  size: string;
  resolution: string;
  quality: string;
  background: string;
  n: number;
  extraBodyText: string;

  activeStreamId: string | null;
  streamBackup: Pick<StudioState, "refinedPrompt" | "polishTurns"> | null;
  activeStreamMode: "refine" | "polish" | null;
  streamingText: string;
  sourceGenerationId: string | null;
  sourceGenerationLabel: string | null;
  reversingSlotId: string | null;
  activeJobs: ActiveJobInfo[];
  polishDrawerOpen: boolean;
  packDrawerOpen: boolean;

  setRawPrompt: (v: string) => void;
  setRefinedPrompt: (v: string) => void;
  setNegativePrompt: (v: string) => void;
  setTemplateId: (v: string) => void;
  setTargetLang: (v: TargetLang) => void;
  setPromptModelId: (v: string) => void;
  setImageModelId: (v: string) => void;
  setRecipeBlocks: (patch: Partial<RecipeBlocks>) => void;
  setIdentityGuardEnabled: (v: boolean) => void;
  setSize: (v: string) => void;
  setResolution: (v: string) => void;
  setQuality: (v: string) => void;
  setBackground: (v: string) => void;
  setN: (v: number) => void;
  setExtraBodyText: (v: string) => void;
  setPolishDrawerOpen: (v: boolean) => void;
  setPackDrawerOpen: (v: boolean) => void;

  syncDefaultModels: () => void;
  resetStudio: () => void;
  clearSourceGeneration: () => void;
  addReferenceSlot: (slot: ReferenceImageSlot) => void;
  updateReferenceRole: (id: string, role: ReferenceRole) => void;
  removeReferenceSlot: (id: string) => void;
  injectPackItem: (item: PackItem) => void;
  applyInspirationToStudio: (opts: {
    prompt?: string | null;
    promptTarget?: "raw" | "refined";
    promptMode?: "replace" | "append";
    negativePrompt?: string | null;
    refImage?: { imagePath: string; label: string; role: ReferenceRole } | null;
    refImages?: Array<{ imagePath: string; label: string; role: ReferenceRole }>;
    refMode?: "keep" | "replace" | "append";
    aspectRatio?: string | null;
  }) => void;

  startRefine: () => Promise<void>;
  startPolish: (instruction: string) => Promise<void>;
  cancelStream: () => Promise<void>;
  reversePrompt: (slot: ReferenceImageSlot) => Promise<void>;
  restoreRevision: (rev: PromptRevision) => void;

  submitGeneration: () => Promise<string | null>;
  cancelJob: (jobId: string) => Promise<void>;
  refreshJobs: () => Promise<void>;
  remixFromGeneration: (gen: GenerationRecord) => void;
  handleStreamEvent: (streamId: string, fullText: string, done: boolean, error: string | null) => void;
}

function resolveEffectivePromptModelId(currentModelId: string): string {
  const { models, settings } = useSettingsStore.getState();
  const promptModels = models.filter((m) => m.role === "prompt_llm");
  if (currentModelId && promptModels.some((m) => m.id === currentModelId)) {
    return currentModelId;
  }
  if (
    settings.default_prompt_model_id &&
    promptModels.some((m) => m.id === settings.default_prompt_model_id)
  ) {
    return settings.default_prompt_model_id;
  }
  return promptModels[0]?.id || "";
}

function rollbackStream(state: StudioState) {
  return {
    activeStreamId: null,
    activeStreamMode: null,
    streamingText: "",
    streamBackup: null,
    polishTurns: state.polishTurns.slice(0, -1),
    ...state.streamBackup,
  };
}

function prependRevisionSnapshot(
  revisions: PromptRevision[],
  refinedPrompt: string,
  label: string,
  createdAt: number,
): PromptRevision[] {
  const trimmed = refinedPrompt.trim();
  if (!trimmed || revisions[0]?.text.trim() === trimmed) {
    return revisions;
  }
  return [
    {
      id: crypto.randomUUID(),
      label,
      text: trimmed,
      createdAt,
    },
    ...revisions,
  ].slice(0, 12);
}

export const useStudioStore = create<StudioState>((set, get) => ({
  rawPrompt: "",
  refinedPrompt: "",
  negativePrompt: "",
  templateId: "tpl-general",
  targetLang: "en",
  targetLangInitialized: false,
  promptModelId: "",
  imageModelId: "",
  recipeBlocks: EMPTY_RECIPE,
  referenceImages: [],
  identityGuardEnabled: true,
  revisions: [],
  polishTurns: [],

  size: DEFAULT_ASPECT_RATIO,
  resolution: "auto",
  quality: "auto",
  background: "auto",
  n: 1,
  extraBodyText: "{}",

  activeStreamId: null,
  streamBackup: null,
  activeStreamMode: null,
  streamingText: "",
  sourceGenerationId: null,
  sourceGenerationLabel: null,
  reversingSlotId: null,
  activeJobs: [],
  polishDrawerOpen: false,
  packDrawerOpen: false,

  setRawPrompt: (rawPrompt) => set({ rawPrompt }),
  setRefinedPrompt: (refinedPrompt) => set({ refinedPrompt }),
  setNegativePrompt: (negativePrompt) => set({ negativePrompt }),
  setTemplateId: (templateId) => set({ templateId }),
  setTargetLang: (targetLang) => set({ targetLang, targetLangInitialized: true }),
  setPromptModelId: (promptModelId) => set({ promptModelId }),
  setImageModelId: (imageModelId) => set({ imageModelId }),
  setRecipeBlocks: (patch) =>
    set((s) => ({ recipeBlocks: { ...s.recipeBlocks, ...patch } })),
  setIdentityGuardEnabled: (identityGuardEnabled) => set({ identityGuardEnabled }),
  setSize: (size) =>
    set((s) => {
      const normalized = normalizeAspectRatioSize(size);
      return {
        size: normalized,
        recipeBlocks: syncRecipeSocialSize(s.recipeBlocks, normalized),
      };
    }),
  setResolution: (resolution) => set({ resolution }),
  setQuality: (quality) => set({ quality }),
  setBackground: (background) => set({ background }),
  setN: (n) => set({ n }),
  setExtraBodyText: (extraBodyText) => set({ extraBodyText }),
  setPolishDrawerOpen: (polishDrawerOpen) => set({ polishDrawerOpen }),
  setPackDrawerOpen: (packDrawerOpen) => set({ packDrawerOpen }),

  syncDefaultModels: () => {
    const { initialized, models, settings } = useSettingsStore.getState();
    const promptModels = models.filter((m) => m.role === "prompt_llm");
    const imageModels = models.filter((m) => m.role === "image_gen");
    const state = get();
    const validDefaultPrompt =
      settings.default_prompt_model_id &&
      promptModels.some((m) => m.id === settings.default_prompt_model_id)
        ? settings.default_prompt_model_id
        : null;
    const validDefaultImage =
      settings.default_image_model_id &&
      imageModels.some((m) => m.id === settings.default_image_model_id)
        ? settings.default_image_model_id
        : null;
    const nextPrompt =
      (state.promptModelId && promptModels.some((m) => m.id === state.promptModelId)
        ? state.promptModelId
        : validDefaultPrompt || promptModels[0]?.id) || "";
    const nextImage =
      (state.imageModelId && imageModels.some((m) => m.id === state.imageModelId)
        ? state.imageModelId
        : validDefaultImage || imageModels[0]?.id) || "";
    const shouldInitLang = initialized && !state.targetLangInitialized;
    const nextTargetLang = shouldInitLang
      ? settings.default_prompt_lang || "en"
      : state.targetLang;
    const nextLangInitialized = state.targetLangInitialized || initialized;
    if (
      nextPrompt !== state.promptModelId ||
      nextImage !== state.imageModelId ||
      state.identityGuardEnabled !== settings.identity_guard_default ||
      shouldInitLang
    ) {
      set({
        promptModelId: nextPrompt,
        imageModelId: nextImage,
        identityGuardEnabled: settings.identity_guard_default,
        targetLang: nextTargetLang,
        targetLangInitialized: nextLangInitialized,
      });
    }
  },

  resetStudio: () => {
    const activeId = get().activeStreamId;
    if (activeId) {
      void api.cancelPromptStream(activeId);
    }
    const { initialized, models, settings, pushToast } = useSettingsStore.getState();
    const promptModels = models.filter((m) => m.role === "prompt_llm");
    const imageModels = models.filter((m) => m.role === "image_gen");
    const defaultPromptModel =
      (settings.default_prompt_model_id &&
      promptModels.some((m) => m.id === settings.default_prompt_model_id)
        ? settings.default_prompt_model_id
        : promptModels[0]?.id) || "";
    const defaultImageModel =
      (settings.default_image_model_id &&
      imageModels.some((m) => m.id === settings.default_image_model_id)
        ? settings.default_image_model_id
        : imageModels[0]?.id) || "";

    set({
      rawPrompt: "",
      refinedPrompt: "",
      negativePrompt: "",
      templateId: "tpl-general",
      targetLang: settings.default_prompt_lang || "en",
      targetLangInitialized: initialized,
      promptModelId: defaultPromptModel,
      imageModelId: defaultImageModel,
      recipeBlocks: EMPTY_RECIPE,
      referenceImages: [],
      identityGuardEnabled: settings.identity_guard_default,
      revisions: [],
      polishTurns: [],
      size: DEFAULT_ASPECT_RATIO,
      resolution: "auto",
      quality: "auto",
      background: "auto",
      n: 1,
      extraBodyText: "{}",
      activeStreamId: null,
      streamBackup: null,
      activeStreamMode: null,
      streamingText: "",
      sourceGenerationId: null,
      sourceGenerationLabel: null,
      polishDrawerOpen: false,
      packDrawerOpen: false,
    });
    pushToast("info", t("studio.toast.reset"));
  },

  clearSourceGeneration: () => set({ sourceGenerationId: null, sourceGenerationLabel: null }),

  addReferenceSlot: (slot) =>
    set((s) => ({ referenceImages: [...s.referenceImages, slot] })),

  updateReferenceRole: (id, role) =>
    set((s) => ({
      referenceImages: s.referenceImages.map((item) =>
        item.id === id ? { ...item, role } : item,
      ),
    })),

  removeReferenceSlot: (id) =>
    set((s) => ({
      referenceImages: s.referenceImages.filter((item) => item.id !== id),
    })),

  applyInspirationToStudio: (opts) => {
    if (get().activeStreamId) void get().cancelStream();
    set((s) => {
      const updates: Partial<StudioState> = {};

      if (opts.promptMode === "replace") {
        updates.rawPrompt = "";
        updates.refinedPrompt = "";
        updates.negativePrompt = (opts.negativePrompt ?? "").trim();
        updates.recipeBlocks = EMPTY_RECIPE;
        updates.revisions = [];
        updates.polishTurns = [];
        updates.size = DEFAULT_ASPECT_RATIO;
        updates.resolution = "auto";
        updates.quality = "auto";
        updates.background = "auto";
        updates.n = 1;
        updates.extraBodyText = "{}";
        updates.polishDrawerOpen = false;
        updates.sourceGenerationId = null;
        updates.sourceGenerationLabel = null;
      } else if (opts.negativePrompt && opts.negativePrompt.trim()) {
        updates.negativePrompt = opts.negativePrompt.trim();
      }

      if (opts.prompt && opts.prompt.trim()) {
        const cleanPrompt = opts.prompt.trim();
        const target = opts.promptTarget ?? "raw";
        const mode = opts.promptMode ?? "replace";
        if (target === "refined") {
          const prev = (updates.refinedPrompt ?? s.refinedPrompt).trim();
          updates.refinedPrompt =
            mode === "append" && prev ? `${prev}\n${cleanPrompt}` : cleanPrompt;
        } else {
          const prev = (updates.rawPrompt ?? s.rawPrompt).trim();
          updates.rawPrompt =
            mode === "append" && prev ? `${prev}\n${cleanPrompt}` : cleanPrompt;
        }
      }

      const incomingRefs = [
        ...(opts.refImages ?? []),
        ...(opts.refImage ? [opts.refImage] : []),
      ];
      const effectiveRefMode = opts.refMode ?? (incomingRefs.length > 0 ? "append" : "keep");
      if (effectiveRefMode !== "keep") {
        const nextRefs = effectiveRefMode === "replace" ? [] : [...s.referenceImages];
        for (const incoming of incomingRefs) {
          if (!incoming.imagePath.trim()) continue;
          const already = nextRefs.some(
            (item) => item.local_path === incoming.imagePath && item.role === incoming.role,
          );
          if (!already) {
            nextRefs.push({
              id: crypto.randomUUID(),
              role: incoming.role,
              source: "vault",
              local_path: incoming.imagePath,
              pack_id: null,
              pack_item_id: null,
              label: incoming.label || t("common.referenceImage"),
            });
          }
        }
        updates.referenceImages = nextRefs;
      }

      if (opts.aspectRatio && opts.aspectRatio !== "auto") {
        const normalized = normalizeAspectRatioSize(opts.aspectRatio);
        updates.size = normalized;
        updates.recipeBlocks = syncRecipeSocialSize(
          updates.recipeBlocks ?? s.recipeBlocks,
          normalized,
        );
      }

      return updates;
    });
  },

  injectPackItem: (item) => {
    const { pushToast } = useSettingsStore.getState();
    if (item.kind === "style_block") {
      set((s) => ({
        recipeBlocks: {
          ...s.recipeBlocks,
          style_id: item.id,
          style_label: item.title,
          style_prompt: item.prompt_snippet || item.title,
        },
      }));
      pushToast("success", t("studio.toast.appliedStyle", { title: item.title }));
      return;
    }
    if (item.kind === "color_block") {
      set((s) => ({
        recipeBlocks: {
          ...s.recipeBlocks,
          color_id: item.id,
          color_label: item.title,
          color_prompt: item.prompt_snippet || item.title,
        },
      }));
      pushToast("success", t("studio.toast.appliedColor", { title: item.title }));
      return;
    }
    if (item.kind === "layout_block") {
      set((s) => ({
        recipeBlocks: {
          ...s.recipeBlocks,
          layout_id: item.id,
          layout_label: item.title,
          layout_prompt: item.prompt_snippet || item.title,
        },
      }));
      pushToast("success", t("studio.toast.appliedLayout", { title: item.title }));
      return;
    }

    if (item.image_rel_path) {
      const normalizedRole: ReferenceRole =
        item.role === "face"
          ? "subject"
          : (["subject", "pose", "clothes", "style", "general"].includes(item.role)
              ? (item.role as ReferenceRole)
              : "general");
      const slot: ReferenceImageSlot = {
        id: crypto.randomUUID(),
        role: normalizedRole,
        source: "pack",
        local_path: item.image_rel_path,
        pack_id: item.pack_id,
        pack_item_id: item.id || null,
        label: item.title,
      };
      set((s) => ({
        referenceImages: [...s.referenceImages, slot],
        rawPrompt:
          !s.rawPrompt.trim() && item.prompt_snippet ? item.prompt_snippet : s.rawPrompt,
      }));
      pushToast("success", t("studio.toast.addedRef", { title: item.title }));
    }
  },

  startRefine: async () => {
    const s = get();
    if (s.activeStreamId) return;
    const { pushToast } = useSettingsStore.getState();
    const effectivePromptModelId = resolveEffectivePromptModelId(s.promptModelId);
    if (!effectivePromptModelId) {
      pushToast("error", t("studio.toast.bindPromptModel"));
      return;
    }
    if (!s.rawPrompt.trim()) {
      pushToast("error", t("studio.toast.enterRawIdea"));
      return;
    }
    const streamId = crypto.randomUUID();
    const now = Date.now();
    const normalizedSize = normalizeAspectRatioSize(s.size);
    const syncedRecipe = syncRecipeSocialSize(s.recipeBlocks, normalizedSize);
    if (s.refinedPrompt.trim()) {
      set((prev) => ({
        revisions: prependRevisionSnapshot(
          prev.revisions,
          prev.refinedPrompt,
          t("studio.rev.beforeRefine", { index: prev.revisions.length + 1 }),
          now,
        ),
      }));
    }
    set({
      promptModelId: effectivePromptModelId,
      polishTurns: [{ role: "user", content: s.rawPrompt.trim(), created_at: now }],
      activeStreamId: streamId,
      activeStreamMode: "refine",
      streamBackup: { refinedPrompt: s.refinedPrompt, polishTurns: s.polishTurns },
      streamingText: "",
      refinedPrompt: "",
    });
    try {
      await api.startPromptRefine({
        stream_id: streamId,
        model_record_id: effectivePromptModelId,
        raw_prompt: s.rawPrompt,
        template_id: s.templateId || null,
        target_lang: s.targetLang,
        recipe_blocks: syncedRecipe,
        reference_images: s.referenceImages,
        identity_guard_enabled: s.identityGuardEnabled,
      });
    } catch (err) {
      if (get().activeStreamId !== streamId) return;
      set(rollbackStream);
      pushToast("error", t("studio.toast.startRefineFailed", { error: formatAppError(err) }));
    }
  },

  startPolish: async (instruction) => {
    const s = get();
    if (s.activeStreamId || !instruction.trim()) return;
    const { pushToast } = useSettingsStore.getState();
    const effectivePromptModelId = resolveEffectivePromptModelId(s.promptModelId);
    if (!effectivePromptModelId) {
      pushToast("error", t("studio.toast.bindPromptModel"));
      return;
    }
    const basePrompt = s.refinedPrompt.trim() || s.rawPrompt.trim();
    if (!basePrompt) {
      pushToast("error", t("studio.toast.enterIdeaOrPrompt"));
      return;
    }
    const streamId = crypto.randomUUID();
    const now = Date.now();
    const nextTurns: PromptTurn[] = [
      ...s.polishTurns,
      { role: "user", content: instruction, created_at: now },
    ];
    set((prev) => ({
      promptModelId: effectivePromptModelId,
      revisions: prependRevisionSnapshot(
        prev.revisions,
        prev.refinedPrompt,
        t("studio.rev.beforePolish", { index: prev.revisions.length + 1 }),
        now,
      ),
      polishTurns: nextTurns,
      activeStreamId: streamId,
      activeStreamMode: "polish",
      streamBackup: { refinedPrompt: s.refinedPrompt, polishTurns: s.polishTurns },
      streamingText: "",
    }));

    try {
      await api.startPromptPolish({
        stream_id: streamId,
        model_record_id: effectivePromptModelId,
        current_prompt: basePrompt,
        instruction,
        history: s.polishTurns,
        target_lang: s.targetLang,
      });
    } catch (err) {
      if (get().activeStreamId !== streamId) return;
      set(rollbackStream);
      pushToast("error", t("studio.toast.polishFailed", { error: formatAppError(err) }));
    }
  },

  cancelStream: async () => {
    const id = get().activeStreamId;
    if (id) {
      set(rollbackStream);
      await api.cancelPromptStream(id).catch((error) => {
        useSettingsStore.getState().pushToast("error", formatAppError(error));
      });
    }
  },

  reversePrompt: async (slot) => {
    const s = get();
    const { models, pushToast } = useSettingsStore.getState();
    const visionModel =
      models.find((m) => m.id === s.promptModelId && m.supports_vision) ||
      models.find((m) => m.role === "prompt_llm" && m.supports_vision) ||
      models.find((m) => m.id === s.promptModelId);

    if (!visionModel) {
      pushToast("error", t("studio.toast.needVisionModel"));
      return;
    }

    set({ reversingSlotId: slot.id });
    try {
      const prompt = await api.reversePromptFromImage(visionModel.id, slot, s.targetLang);
      set((prev) => ({
        reversingSlotId: null,
        refinedPrompt: prompt,
        revisions: [
          {
            id: crypto.randomUUID(),
            label: t("studio.rev.reverse", { label: localizeDefaultRefLabel(slot.label) }),
            text: prompt,
            createdAt: Date.now(),
          },
          ...prev.revisions,
        ].slice(0, 12),
      }));
      pushToast("success", t("studio.toast.reverseSuccess"));
    } catch (err) {
      set({ reversingSlotId: null });
      pushToast("error", t("studio.toast.reverseFailed", { error: formatAppError(err) }));
    }
  },

  restoreRevision: (rev) => {
    set({ refinedPrompt: rev.text });
    useSettingsStore.getState().pushToast("info", t("studio.toast.restoredRevision", { label: rev.label }));
  },

  submitGeneration: async () => {
    const s = get();
    const { pushToast } = useSettingsStore.getState();
    if (!s.imageModelId) {
      pushToast("error", t("studio.toast.selectImageModel"));
      return null;
    }
    if (!s.rawPrompt.trim() && !s.refinedPrompt.trim()) {
      pushToast("error", t("studio.toast.enterPromptBeforeGen"));
      return null;
    }
    const parsedExtra = parseExtraBodyJson(s.extraBodyText);
    if (!parsedExtra.valid) {
      pushToast("error", t("studio.toast.extraJsonError", { error: parsedExtra.error }));
      return null;
    }

    const normalizedSize = normalizeAspectRatioSize(s.size);
    const syncedRecipe = syncRecipeSocialSize(s.recipeBlocks, normalizedSize);

    const params: GenerationParams = {
      size: normalizedSize,
      resolution: s.resolution === "auto" ? null : s.resolution,
      quality: s.quality === "auto" ? null : s.quality,
      background: s.background === "auto" ? null : s.background,
      n: s.n,
      extra_body: parsedExtra.value,
    };

    try {
      const jobId = await api.startImageGeneration({
        raw_prompt: s.rawPrompt,
        refined_prompt: s.refinedPrompt,
        negative_prompt: s.negativePrompt,
        recipe_blocks: syncedRecipe,
        identity_guard_enabled: s.identityGuardEnabled,
        prompt_turns: s.polishTurns,
        template_id: s.templateId || null,
        prompt_model_ref: s.promptModelId || null,
        image_model_id: s.imageModelId,
        params,
        reference_images: s.referenceImages,
        source_generation_id: s.sourceGenerationId,
      });
      await get().refreshJobs();
      pushToast("info", t("studio.toast.jobSubmitted"));
      return jobId;
    } catch (err) {
      pushToast("error", t("studio.toast.jobSubmitFailed", { error: formatAppError(err) }));
      return null;
    }
  },

  cancelJob: async (jobId) => {
    await api.cancelGenerationJob(jobId);
    await get().refreshJobs();
  },

  refreshJobs: async () => {
    const activeJobs = await api.listActiveJobs();
    set({ activeJobs });
  },

  remixFromGeneration: (gen) => {
    const activeId = get().activeStreamId;
    if (activeId) {
      void api.cancelPromptStream(activeId);
    }
    const { models, setActiveTab, pushToast } = useSettingsStore.getState();
    let recipeBlocks = EMPTY_RECIPE;
    try {
      recipeBlocks = { ...EMPTY_RECIPE, ...JSON.parse(gen.recipe_blocks_json || "{}") };
    } catch {
      recipeBlocks = EMPTY_RECIPE;
    }

    let params: Partial<GenerationParams> = {};
    try {
      params = JSON.parse(gen.params_json || "{}");
    } catch {
      params = {};
    }

    let refs: ReferenceImageSlot[] = [];
    try {
      refs = JSON.parse(gen.reference_images_json || "[]");
    } catch {
      refs = [];
    }

    const matchedImageModel = models.find(
      (m) =>
        m.model_id === gen.image_model_id &&
        (!gen.image_provider_id || m.provider_id === gen.image_provider_id),
    );

    const normalizedSize = normalizeAspectRatioSize(params.size);
    const sourceLabel =
      (gen.raw_prompt || gen.refined_prompt || "").trim().slice(0, 32) || gen.image_model_id;
    set({
      rawPrompt: gen.raw_prompt,
      refinedPrompt: gen.refined_prompt,
      negativePrompt: gen.negative_prompt,
      templateId: gen.template_id || "tpl-general",
      recipeBlocks: syncRecipeSocialSize(recipeBlocks, normalizedSize),
      identityGuardEnabled: gen.identity_guard_enabled,
      referenceImages: refs,
      revisions: [],
      polishTurns: [],
      sourceGenerationId: gen.id,
      sourceGenerationLabel: sourceLabel,
      imageModelId: matchedImageModel?.id || get().imageModelId,
      size: normalizedSize,
      resolution: params.resolution || "auto",
      quality: params.quality || "auto",
      background: params.background || "auto",
      n: params.n || 1,
      extraBodyText: JSON.stringify(params.extra_body ?? {}, null, 2),
      activeStreamId: null,
      streamBackup: null,
      activeStreamMode: null,
      streamingText: "",
      polishDrawerOpen: false,
    });

    setActiveTab("studio");
    pushToast("success", t("studio.toast.remixed"));
  },

  handleStreamEvent: (streamId, fullText, done, error) => {
    const s = get();
    if (s.activeStreamId !== streamId) return;
    if (error || (done && !fullText.trim())) {
      set(rollbackStream);
      if (!error) return;
      useSettingsStore
        .getState()
        .pushToast("error", t("studio.toast.streamError", { error: formatAppError(error) }));
      return;
    }
    if (fullText) {
      set({ refinedPrompt: fullText, streamingText: fullText });
    }
    if (done) {
      const mode = s.activeStreamMode;
      const trimmed = fullText.trim();
      set((prev) => ({
        streamBackup: null,
        activeStreamId: null,
        activeStreamMode: null,
        streamingText: "",
        polishTurns:
          (mode === "polish" || mode === "refine") && trimmed
            ? [
                ...prev.polishTurns,
                { role: "assistant", content: trimmed, created_at: Date.now() },
              ]
            : prev.polishTurns,
        revisions: trimmed
          ? [
              {
                id: crypto.randomUUID(),
                label:
                  mode === "polish" ? t("studio.rev.polishResult") : t("studio.rev.refineResult"),
                text: trimmed,
                createdAt: Date.now(),
              },
              ...prev.revisions,
            ].slice(0, 12)
          : prev.revisions,
      }));
    }
  },
}));
