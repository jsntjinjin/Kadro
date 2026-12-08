import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  ChevronDown,
  ChevronRight,
  Download,
  FolderPlus,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useI18n } from "@/i18n";
import {
  getReferenceRoleLabel,
  localizeDefaultRefLabel,
  localizeRecipeBlockLabel,
  localizeSeriesTypePreset,
  localizeSocialSizeOption,
} from "@/i18n/domainHelpers";
import { formatAppError } from "@/i18n/errorTranslator";
import {
  BUILTIN_COLOR_BLOCKS,
  BUILTIN_STYLE_BLOCKS,
  normalizeAspectRatioSize,
  REFERENCE_ROLE_LABELS,
  SERIES_TYPE_PRESETS,
  SOCIAL_SIZE_OPTIONS,
  syncRecipeSocialSize,
} from "@/lib/presets";
import { api, packThumbUrl, vaultAssetUrl } from "@/lib/tauri-api";
import { parseJsonSafe, useSeriesStore } from "@/stores/seriesStore";
import { useSettingsStore } from "@/stores/settingsStore";
import type {
  GenerationParams,
  RecipeBlocks,
  ReferenceImageSlot,
  ReferenceRole,
  SeriesDeleteSummary,
  SeriesPage,
  SeriesPageAsset,
  SeriesPageDeleteSummary,
} from "@/types";
import { DeleteAssetDialog, type DeleteAssetPreview } from "@/components/gallery/DeleteAssetDialog";
import { DeleteSeriesDialog } from "./DeleteSeriesDialog";
import { DeleteSeriesPageDialog } from "./DeleteSeriesPageDialog";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent } from "@/components/ui/Dialog";
import { MasonryGrid } from "@/components/ui/MasonryGrid";
import {
  Badge,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from "@/components/ui/Primitives";
import { SeriesPackPickerDialog } from "./SeriesPackPickerDialog";
import { SeriesPageCard } from "./SeriesPageCard";

function globalRefUrl(slot: ReferenceImageSlot): string {
  if (slot.source === "pack" && slot.pack_id && slot.pack_item_id) {
    return packThumbUrl(slot.pack_id, slot.pack_item_id);
  }
  const idx = slot.local_path.indexOf("/vault/");
  if (idx >= 0) return vaultAssetUrl(slot.local_path.slice(idx + "/vault/".length));
  return vaultAssetUrl(slot.local_path);
}

export function SeriesView() {
  const { locale, t } = useI18n();
  const { models, recipeBlocks: presetBlocks, initialized, pushToast } = useSettingsStore();
  const promptModels = models.filter((m) => m.role === "prompt_llm");
  const imageModels = models.filter((m) => m.role === "image_gen");
  const styleOptions =
    initialized || presetBlocks.length > 0
      ? presetBlocks
          .filter((b) => b.block_type === "style")
          .map((b) => ({
            id: b.id,
            label: b.label,
            displayLabel: localizeRecipeBlockLabel(b.id, b.label, locale),
            prompt: b.prompt,
          }))
      : BUILTIN_STYLE_BLOCKS.map((b) => ({
          ...b,
          displayLabel: localizeRecipeBlockLabel(b.id, b.label, locale),
        }));
  const colorOptions =
    initialized || presetBlocks.length > 0
      ? presetBlocks
          .filter((b) => b.block_type === "color")
          .map((b) => ({
            id: b.id,
            label: b.label,
            displayLabel: localizeRecipeBlockLabel(b.id, b.label, locale),
            prompt: b.prompt,
          }))
      : BUILTIN_COLOR_BLOCKS.map((b) => ({
          ...b,
          displayLabel: localizeRecipeBlockLabel(b.id, b.label, locale),
        }));

  const {
    seriesList,
    activeSeries,
    planning,
    activeBatchJobId,
    lightboxUrl,
    setLightboxUrl,
    setPackPickerTarget,
    loadSeriesList,
    selectSeries,
    createNewSeries,
    saveProjectPatch,
    deleteSeries,
    runAiPlan,
    addBlankPage,
    addGlobalRef,
    updateGlobalRefRole,
    removeGlobalRef,
    startBatch,
    cancelBatch,
    exportSeries,
    deletePageAsset,
    deletePage,
  } = useSeriesStore();

  const [consistencyOpen, setConsistencyOpen] = useState(true);
  const [topicDraft, setTopicDraft] = useState("");
  const [titleDraft, setTitleDraft] = useState("");
  const [bibleDraft, setBibleDraft] = useState("");
  const [pendingHistoryDelete, setPendingHistoryDelete] = useState<DeleteAssetPreview | null>(null);
  const [deletingHistory, setDeletingHistory] = useState(false);
  const [pendingSeriesDelete, setPendingSeriesDelete] = useState<SeriesDeleteSummary | null>(null);
  const [deletingSeries, setDeletingSeries] = useState(false);
  const [pendingPageDelete, setPendingPageDelete] = useState<SeriesPageDeleteSummary | null>(null);
  const [deletingPage, setDeletingPage] = useState(false);

  useEffect(() => {
    void loadSeriesList();
  }, []);

  useEffect(() => {
    if (activeSeries) {
      setTopicDraft(activeSeries.project.topic);
      setTitleDraft(activeSeries.project.title);
      setBibleDraft(activeSeries.project.style_bible);
    }
  }, [activeSeries?.project.id, activeSeries?.project.topic, activeSeries?.project.title, activeSeries?.project.style_bible]);

  const project = activeSeries?.project;
  const pages = activeSeries?.pages ?? [];
  const succeededCount = pages.filter((p) => p.status === "succeeded").length;

  const recipeBlocks = project
    ? parseJsonSafe<RecipeBlocks>(project.recipe_blocks_json, {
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
      })
    : null;

  const globalRefs = project
    ? parseJsonSafe<ReferenceImageSlot[]>(project.global_refs_json, [])
    : [];

  const params = project
    ? parseJsonSafe<GenerationParams>(project.params_json, {
        size: "3:4",
        resolution: null,
        quality: null,
        background: null,
        n: 1,
        extra_body: {},
      })
    : null;

  const formatProjectStatus = (status: string): string => {
    if (status === "draft") return t("series.status.draft");
    if (status === "running") return t("series.status.running");
    if (status === "completed") return t("series.status.completed");
    if (status === "cancelled") return t("series.status.cancelled");
    if (status === "failed") return t("series.status.failed");
    return status;
  };

  const handleUploadGlobalRef = async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
      });
      if (typeof selected === "string") {
        const slot = await api.importReferenceImage(selected, "subject");
        await addGlobalRef(slot);
      }
    } catch (err) {
      pushToast("error", t("series.toast.importGlobalRefFailed", { error: formatAppError(err) }));
    }
  };

  const handleExportFolder = async () => {
    const dir = await open({ directory: true, multiple: false });
    if (typeof dir === "string" && dir.trim()) {
      await exportSeries(dir);
    }
  };

  const handleRequestDeleteSeries = async (seriesId: string) => {
    try {
      const summary = await api.getSeriesDeleteSummary(seriesId);
      setPendingSeriesDelete(summary);
    } catch (err) {
      pushToast("error", t("series.toast.getSeriesSummaryFailed", { error: formatAppError(err) }));
    }
  };

  const handleRequestDeletePage = async (targetPage: SeriesPage) => {
    try {
      const summary = await api.getSeriesPageDeleteSummary(targetPage.id);
      setPendingPageDelete(summary);
    } catch (err) {
      pushToast("error", t("series.toast.getPageSummaryFailed", { error: formatAppError(err) }));
    }
  };

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left Series Projects Sidebar */}
      <aside className="flex w-68 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]/80">
        <div className="atelier-header flex items-center justify-between p-4">
          <div>
            <h2 className="text-sm font-semibold tracking-tight">{t("series.sidebar.title")}</h2>
            <p className="text-[11px] text-[var(--text-muted)]">{t("series.sidebar.subtitle")}</p>
          </div>
          <Button size="sm" variant="primary" onClick={() => void createNewSeries()}>
            <Plus className="h-3.5 w-3.5" />
            {t("series.sidebar.new")}
          </Button>
        </div>

        <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overflow-x-hidden p-3">
          {seriesList.length === 0 ? (
            <p className="px-2 py-6 text-center text-xs text-[var(--text-muted)]">
              {t("series.sidebar.empty")}
            </p>
          ) : (
            seriesList.map((item) => {
              const active = project?.id === item.id;
              return (
                <div
                  key={item.id}
                  onClick={() => void selectSeries(item.id)}
                  className={`group relative flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs transition-all duration-150 cursor-pointer ${
                    active
                      ? "border-[var(--accent-border)] bg-[var(--accent-soft)] font-medium shadow-xs"
                      : "border-transparent hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  {active && (
                    <span className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-[var(--accent)]" />
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-[var(--text-primary)]">{item.title}</div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                      <span>{t("series.sidebar.pageCount", { count: item.target_count })}</span>
                      <span>· {formatProjectStatus(item.status)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    title={t("series.sidebar.deleteTip")}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleRequestDeleteSeries(item.id);
                    }}
                    className="rounded-md p-1 opacity-0 transition-opacity group-hover:opacity-100 text-[var(--text-muted)] hover:bg-black/10 hover:text-[var(--status-danger)] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Workspace */}
      {!project || !recipeBlocks || !params ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
            {t("series.empty.desc")}
          </p>
          <Button variant="primary" onClick={() => void createNewSeries()}>
            <Plus className="h-4 w-4" />
            {t("series.empty.cta")}
          </Button>
        </div>
      ) : (
        <div className="min-w-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden p-5">
          {/* Top Planner Card */}
          <div className="atelier-panel space-y-3.5 rounded-2xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-subtle)] pb-3">
              <input
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => {
                  if (titleDraft !== project.title) {
                    void saveProjectPatch({ title: titleDraft });
                  }
                }}
                placeholder={t("series.planner.titlePlaceholder")}
                className="atelier-input h-9 w-72 rounded-xl px-3 text-sm font-semibold"
              />

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="w-40">
                  <Select
                    value={project.prompt_model_id ?? "__none"}
                    onValueChange={(v) =>
                      void saveProjectPatch({ prompt_model_id: v === "__none" ? null : v })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("series.planner.promptModelPlaceholder")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none">
                        {t("series.planner.selectPromptModel")}
                      </SelectItem>
                      {promptModels.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.display_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="w-44">
                  <Select
                    value={project.image_model_id ?? "__none"}
                    onValueChange={(v) =>
                      void saveProjectPatch({ image_model_id: v === "__none" ? null : v })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("series.planner.imageModelPlaceholder")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none">
                        {t("series.planner.selectImageModel")}
                      </SelectItem>
                      {imageModels.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.display_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
              <div className="flex flex-col lg:col-span-4">
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                  {t("series.planner.topicLabel")}
                </label>
                <textarea
                  rows={3}
                  value={topicDraft}
                  onChange={(e) => setTopicDraft(e.target.value)}
                  onBlur={() => {
                    if (topicDraft !== project.topic) {
                      void saveProjectPatch({ topic: topicDraft });
                    }
                  }}
                  placeholder={t("series.planner.topicPlaceholder")}
                  className="atelier-input w-full flex-1 resize-none rounded-xl p-2.5 text-xs leading-relaxed"
                />
              </div>

              <div className="flex flex-col gap-2.5 xl:flex-row xl:items-end lg:col-span-8">
                <div className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                      {t("series.planner.typeLabel")}
                    </label>
                    <Select
                      value={project.series_type}
                      onValueChange={(v) => {
                        const preset = SERIES_TYPE_PRESETS.find((p) => p.id === v);
                        const nextSize = preset?.defaultSize ?? params.size;
                        const nextParams = { ...params, size: nextSize };
                        const nextRecipe = syncRecipeSocialSize(recipeBlocks, nextSize);
                        void saveProjectPatch({
                          series_type: v,
                          target_count: preset?.defaultCount ?? project.target_count,
                          params_json: JSON.stringify(nextParams),
                          recipe_blocks_json: JSON.stringify(nextRecipe),
                        });
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SERIES_TYPE_PRESETS.map((rawPreset) => {
                          const p = localizeSeriesTypePreset(rawPreset, locale);
                          return (
                            <SelectItem key={p.id} value={p.id}>
                              {p.label}
                            </SelectItem>
                          );
                        })}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                      {t("series.planner.countLabel")}
                    </label>
                    <Select
                      value={String(project.target_count)}
                      onValueChange={(v) => void saveProjectPatch({ target_count: Number(v) })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {[2, 3, 4, 5, 6, 8, 9, 12].map((num) => (
                          <SelectItem key={num} value={String(num)}>
                            {t("series.planner.countUnit", { num })}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                      {t("series.planner.langLabel")}
                    </label>
                    <Select
                      value={project.target_lang || "zh"}
                      onValueChange={(v) => void saveProjectPatch({ target_lang: v })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="zh">{t("settings.defaults.promptLangZh")}</SelectItem>
                        <SelectItem value="bilingual">
                          {t("settings.defaults.promptLangBilingual")}
                        </SelectItem>
                        <SelectItem value="en">{t("settings.defaults.promptLangEn")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                      {t("series.planner.globalStyle")}
                    </label>
                    <Select
                      value={recipeBlocks.style_id ?? "__none"}
                      onValueChange={(v) => {
                        const found = styleOptions.find((b) => b.id === v);
                        const next: RecipeBlocks = found
                          ? {
                              ...recipeBlocks,
                              style_id: found.id,
                              style_label: found.label,
                              style_prompt: found.prompt,
                            }
                          : { ...recipeBlocks, style_id: null, style_label: null, style_prompt: null };
                        void saveProjectPatch({ recipe_blocks_json: JSON.stringify(next) });
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={t("series.planner.unspecified")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none">{t("series.planner.unspecified")}</SelectItem>
                        {styleOptions.map((b) => (
                          <SelectItem key={b.id} value={b.id}>
                            {b.displayLabel}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                      {t("series.planner.globalColor")}
                    </label>
                    <Select
                      value={recipeBlocks.color_id ?? "__none"}
                      onValueChange={(v) => {
                        const found = colorOptions.find((b) => b.id === v);
                        const next: RecipeBlocks = found
                          ? {
                              ...recipeBlocks,
                              color_id: found.id,
                              color_label: found.label,
                              color_prompt: found.prompt,
                            }
                          : { ...recipeBlocks, color_id: null, color_label: null, color_prompt: null };
                        void saveProjectPatch({ recipe_blocks_json: JSON.stringify(next) });
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={t("series.planner.unspecified")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none">{t("series.planner.unspecified")}</SelectItem>
                        {colorOptions.map((b) => (
                          <SelectItem key={b.id} value={b.id}>
                            {b.displayLabel}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                      {t("series.planner.aspectRatio")}
                    </label>
                    <Select
                      value={normalizeAspectRatioSize(params.size, "3:4")}
                      onValueChange={(v) => {
                        const nextSize = normalizeAspectRatioSize(v, "3:4");
                        const nextParams = { ...params, size: nextSize };
                        const nextRecipe = syncRecipeSocialSize(recipeBlocks, nextSize);
                        void saveProjectPatch({
                          params_json: JSON.stringify(nextParams),
                          recipe_blocks_json: JSON.stringify(nextRecipe),
                        });
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SOCIAL_SIZE_OPTIONS.map((rawOpt) => {
                          const o = localizeSocialSizeOption(rawOpt, locale);
                          return (
                            <SelectItem key={o.id} value={o.sizeValue}>
                              {o.label}
                            </SelectItem>
                          );
                        })}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <Button
                  size="lg"
                  variant="primary"
                  disabled={planning}
                  className="w-full shrink-0 whitespace-nowrap sm:w-auto sm:self-end xl:self-auto sm:px-5"
                  onClick={async () => {
                    if (topicDraft !== project.topic) {
                      await saveProjectPatch({ topic: topicDraft });
                    }
                    await runAiPlan();
                  }}
                >
                  {planning ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  {planning ? t("series.planner.planning") : t("series.planner.aiPlan")}
                </Button>
              </div>
            </div>
          </div>

          {/* Collapsible Global Consistency & Generation Settings */}
          <div className="atelier-panel overflow-hidden rounded-2xl">
            <button
              type="button"
              onClick={() => setConsistencyOpen((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                {consistencyOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                {t("series.consistency.title")}
              </span>
              <div className="flex items-center gap-2">
                {recipeBlocks.style_label && (
                  <Badge>
                    {localizeRecipeBlockLabel(
                      recipeBlocks.style_id,
                      recipeBlocks.style_label,
                      locale,
                    )}
                  </Badge>
                )}
                {params.resolution && <Badge>{params.resolution}</Badge>}
                {globalRefs.length > 0 && (
                  <Badge>
                    {t("series.consistency.globalRefCount", { count: globalRefs.length })}
                  </Badge>
                )}
              </div>
            </button>

            {consistencyOpen && (
              <div className="grid grid-cols-1 gap-3 border-t border-[var(--border-subtle)] p-4 text-xs lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_164px]">
                {/* Left: Global Style Bible */}
                <div className="flex flex-col">
                  <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                    {t("series.consistency.styleBibleLabel")}
                  </label>
                  <textarea
                    rows={5}
                    value={bibleDraft}
                    onChange={(e) => setBibleDraft(e.target.value)}
                    onBlur={() => {
                      if (bibleDraft !== project.style_bible) {
                        void saveProjectPatch({ style_bible: bibleDraft });
                      }
                    }}
                    placeholder={t("series.consistency.styleBiblePlaceholder")}
                    className="atelier-input min-h-[128px] w-full flex-1 resize-y rounded-xl p-2.5 font-mono text-[11px] leading-relaxed"
                  />
                </div>

                {/* Middle: Global Locked Refs */}
                <div className="flex flex-col">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {t("series.consistency.globalRefsLabel")}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Switch
                        checked={project.identity_guard_enabled}
                        onCheckedChange={(v) =>
                          void saveProjectPatch({ identity_guard_enabled: v })
                        }
                      />
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {t("series.consistency.identityGuard")}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-1 flex-col justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-3">
                    {globalRefs.length === 0 ? (
                      <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                        {t("series.consistency.globalRefsEmpty")}
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {globalRefs.map((slot) => (
                          <div
                            key={slot.id}
                            className="flex items-center gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5"
                          >
                            <img
                              src={globalRefUrl(slot)}
                              alt={slot.label}
                              className="h-10 w-10 rounded object-cover"
                            />
                            <div className="space-y-1">
                              <div className="max-w-28 truncate text-[11px] font-medium">
                                {localizeDefaultRefLabel(slot.label, locale)}
                              </div>
                              <Select
                                value={slot.role}
                                onValueChange={(v) =>
                                  void updateGlobalRefRole(slot.id, v as ReferenceRole)
                                }
                              >
                                <SelectTrigger className="h-6 w-28 text-[10px]">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {(Object.keys(REFERENCE_ROLE_LABELS) as ReferenceRole[]).map(
                                    (r) => (
                                      <SelectItem key={r} value={r}>
                                        {getReferenceRoleLabel(r, locale)}
                                      </SelectItem>
                                    ),
                                  )}
                                </SelectContent>
                              </Select>
                            </div>
                            <button
                              type="button"
                              onClick={() => void removeGlobalRef(slot.id)}
                              className="text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setPackPickerTarget({ type: "global" })}
                      >
                        <FolderPlus className="h-3.5 w-3.5" />
                        {t("series.consistency.pickPack")}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void handleUploadGlobalRef()}
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {t("series.consistency.uploadGlobalRef")}
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Right: Resolution & Concurrency */}
                <div className="flex flex-col gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                      {t("series.consistency.resolution")}
                    </label>
                    <Select
                      value={params.resolution ?? "auto"}
                      onValueChange={(v) => {
                        const nextParams = { ...params, resolution: v === "auto" ? null : v };
                        void saveProjectPatch({ params_json: JSON.stringify(nextParams) });
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">auto</SelectItem>
                        <SelectItem value="1K">1K</SelectItem>
                        <SelectItem value="2K">2K</SelectItem>
                        <SelectItem value="4K">4K</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                      {t("series.consistency.concurrency")}
                    </label>
                    <Select
                      value={String(project.concurrency)}
                      onValueChange={(v) => void saveProjectPatch({ concurrency: Number(v) })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1">{t("settings.defaults.concurrencySerial")}</SelectItem>
                        <SelectItem value="2">{t("settings.defaults.concurrencyN", { n: 2 })}</SelectItem>
                        <SelectItem value="3">{t("settings.defaults.concurrencyN", { n: 3 })}</SelectItem>
                        <SelectItem value="4">{t("settings.defaults.concurrencyN", { n: 4 })}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Batch Action Toolbar */}
          <div className="atelier-panel flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-semibold">
                {t("series.toolbar.pagesSummary", {
                  total: pages.length,
                  done: succeededCount,
                })}
              </span>
              {activeBatchJobId && (
                <Badge variant="accent" className="animate-pulse">
                  {t("series.toolbar.batchRunning")}
                </Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => void addBlankPage()}>
                <Plus className="h-3.5 w-3.5" />
                {t("series.toolbar.addPage")}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={succeededCount === 0}
                onClick={() => void handleExportFolder()}
              >
                <Download className="h-3.5 w-3.5" />
                {t("series.toolbar.batchExport")}
              </Button>
              {activeBatchJobId ? (
                <Button size="sm" variant="danger" onClick={() => void cancelBatch()}>
                  <Square className="h-3 w-3 fill-current" />
                  {t("series.toolbar.stopBatch")}
                </Button>
              ) : (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={pages.length === 0}
                    onClick={() => void startBatch(true)}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {t("series.toolbar.rerunAll")}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={pages.length === 0 || succeededCount === pages.length}
                    onClick={() => void startBatch(false)}
                  >
                    <Play className="h-3.5 w-3.5" />
                    {t("series.toolbar.runRemaining")}
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Pages Masonry Grid */}
          {pages.length === 0 ? (
            <div className="atelier-grid-bg rounded-2xl border border-dashed border-[var(--border-subtle)] py-16 text-center text-xs text-[var(--text-muted)]">
              {t("series.toolbar.emptyPages")}
            </div>
          ) : (
            <MasonryGrid
              items={pages}
              getKey={(page) => page.id}
              fixedColumnWidth={340}
              maxColumns={10}
              gap={12}
              strategy="row-order"
              renderItem={(page) => (
                <SeriesPageCard
                  page={page}
                  total={pages.length}
                  onRequestDeletePage={(targetPage: SeriesPage) =>
                    void handleRequestDeletePage(targetPage)
                  }
                  onRequestDeleteHistoryAsset={(targetPage: SeriesPage, asset: SeriesPageAsset) =>
                    setPendingHistoryDelete({
                      assetId: asset.asset_id,
                      thumbPath: asset.thumb_path || asset.file_path,
                      title: t("series.historyDelete.title", {
                        index: targetPage.page_index + 1,
                        title: targetPage.title,
                      }),
                      subtitle: t("series.historyDelete.subtitle"),
                    })
                  }
                />
              )}
            />
          )}
        </div>
      )}

      <SeriesPackPickerDialog />

      <DeleteAssetDialog
        preview={pendingHistoryDelete}
        deleting={deletingHistory}
        onCancel={() => setPendingHistoryDelete(null)}
        onConfirm={async (assetId) => {
          setDeletingHistory(true);
          try {
            await deletePageAsset(assetId);
            setPendingHistoryDelete(null);
          } finally {
            setDeletingHistory(false);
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
            setPendingSeriesDelete(null);
          } catch {
            // Error toast is already displayed by store
          } finally {
            setDeletingSeries(false);
          }
        }}
      />

      <DeleteSeriesPageDialog
        summary={pendingPageDelete}
        deleting={deletingPage}
        onCancel={() => setPendingPageDelete(null)}
        onConfirm={async (pageId) => {
          setDeletingPage(true);
          try {
            await deletePage(pageId);
            setPendingPageDelete(null);
          } catch {
            // Error toast is already displayed by store
          } finally {
            setDeletingPage(false);
          }
        }}
      />

      <Dialog
        open={Boolean(lightboxUrl)}
        onOpenChange={(o) => {
          if (!o) setLightboxUrl(null);
        }}
      >
        <DialogContent className="max-w-4xl bg-[var(--bg-canvas)] p-2.5">
          {lightboxUrl && (
            <img
              src={lightboxUrl}
              alt={t("series.lightboxAlt")}
              className="max-h-[82vh] w-full rounded-xl object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
