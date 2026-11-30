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
import {
  BUILTIN_COLOR_BLOCKS,
  BUILTIN_STYLE_BLOCKS,
  normalizeAspectRatioSize,
  REFERENCE_ROLE_LABELS,
  SERIES_TYPE_PRESETS,
  SOCIAL_SIZE_OPTIONS,
  syncRecipeSocialSize,
} from "@/lib/presets";
import { packThumbUrl, vaultAssetUrl } from "@/lib/tauri-api";
import { api } from "@/lib/tauri-api";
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
  const { models, recipeBlocks: presetBlocks, initialized, pushToast } = useSettingsStore();
  const promptModels = models.filter((m) => m.role === "prompt_llm");
  const imageModels = models.filter((m) => m.role === "image_gen");
  const styleOptions =
    initialized || presetBlocks.length > 0
      ? presetBlocks
          .filter((b) => b.block_type === "style")
          .map((b) => ({ id: b.id, label: b.label, prompt: b.prompt }))
      : BUILTIN_STYLE_BLOCKS;
  const colorOptions =
    initialized || presetBlocks.length > 0
      ? presetBlocks
          .filter((b) => b.block_type === "color")
          .map((b) => ({ id: b.id, label: b.label, prompt: b.prompt }))
      : BUILTIN_COLOR_BLOCKS;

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
      pushToast("error", `导入全局参考图失败: ${String(err)}`);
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
      pushToast("error", `获取套图信息失败: ${String(err)}`);
    }
  };

  const handleRequestDeletePage = async (targetPage: SeriesPage) => {
    try {
      const summary = await api.getSeriesPageDeleteSummary(targetPage.id);
      setPendingPageDelete(summary);
    } catch (err) {
      pushToast("error", `获取分镜信息失败: ${String(err)}`);
    }
  };

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left Series Projects Sidebar */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] p-3.5">
          <div>
            <h2 className="text-sm font-semibold">套图项目</h2>
            <p className="text-[11px] text-[var(--text-muted)]">风格锁定的批量套图</p>
          </div>
          <Button size="sm" variant="primary" onClick={() => void createNewSeries()}>
            <Plus className="h-3.5 w-3.5" />
            新建
          </Button>
        </div>

        <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overflow-x-hidden p-2.5">
          {seriesList.length === 0 ? (
            <p className="px-2 py-6 text-center text-xs text-[var(--text-muted)]">
              点击上方「新建」开始规划一套连贯作品
            </p>
          ) : (
            seriesList.map((item) => {
              const active = project?.id === item.id;
              return (
                <div
                  key={item.id}
                  onClick={() => void selectSeries(item.id)}
                  className={`group flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors cursor-pointer ${
                    active
                      ? "border-[var(--border-strong)] bg-[var(--bg-elevated)] font-medium"
                      : "border-transparent hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate">{item.title}</div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                      <span>{item.target_count} 页</span>
                      <span>· {item.status}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    title="删除套图"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleRequestDeleteSeries(item.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer"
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
            输入一句主题（如「雨天街拍姿势指南，复古手绘风，做 6 张」），AI 将自动规划封面、分步与总结页，锁定画风圣经与主角参考图，一键并发生成整套作品。
          </p>
          <Button variant="primary" onClick={() => void createNewSeries()}>
            <Plus className="h-4 w-4" />
            新建套图项目
          </Button>
        </div>
      ) : (
        <div className="min-w-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden p-4">
          {/* Top Planner Card */}
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => {
                  if (titleDraft !== project.title) {
                    void saveProjectPatch({ title: titleDraft });
                  }
                }}
                placeholder="套图名称"
                className="h-8 w-64 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-sm font-semibold"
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
                      <SelectValue placeholder="规划模型 (LLM)" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none">选择规划模型</SelectItem>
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
                      <SelectValue placeholder="生图模型" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none">选择生图模型</SelectItem>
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
                  一句话套图主题 / 创作要求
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
                  placeholder="例如：雨天街拍姿势指南，穿米色风衣的女生，暖色胶片手绘风，做 6 张小红书图文..."
                  className="w-full flex-1 resize-none rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 text-xs leading-relaxed"
                />
              </div>

              <div className="flex flex-col gap-2.5 xl:flex-row xl:items-end lg:col-span-8">
                <div className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">套图类型</label>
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
                        {SERIES_TYPE_PRESETS.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">页数</label>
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
                            {num} 页
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">Prompt 语言</label>
                    <Select
                      value={project.target_lang || "zh"}
                      onValueChange={(v) => void saveProjectPatch({ target_lang: v })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="zh">输出中文</SelectItem>
                        <SelectItem value="bilingual">中英混合</SelectItem>
                        <SelectItem value="en">输出英文</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">全局画风</label>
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
                        <SelectValue placeholder="不指定" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none">不指定</SelectItem>
                        {styleOptions.map((b) => (
                          <SelectItem key={b.id} value={b.id}>
                            {b.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">全局配色</label>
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
                        <SelectValue placeholder="不指定" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none">不指定</SelectItem>
                        {colorOptions.map((b) => (
                          <SelectItem key={b.id} value={b.id}>
                            {b.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">画面比例</label>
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
                        {SOCIAL_SIZE_OPTIONS.map((o) => (
                          <SelectItem key={o.id} value={o.sizeValue}>
                            {o.label}
                          </SelectItem>
                        ))}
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
                  {planning ? "规划中..." : "AI 规划"}
                </Button>
              </div>
            </div>
          </div>

          {/* Collapsible Global Consistency & Generation Settings */}
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <button
              type="button"
              onClick={() => setConsistencyOpen((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                {consistencyOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                全局一致性与出图设置（画风圣经 + 全局主角参考图 + 分辨率 / 并发）
              </span>
              <div className="flex items-center gap-2">
                {recipeBlocks.style_label && <Badge>{recipeBlocks.style_label}</Badge>}
                {params.resolution && <Badge>{params.resolution}</Badge>}
                {globalRefs.length > 0 && <Badge>全局参考 {globalRefs.length} 张</Badge>}
              </div>
            </button>

            {consistencyOpen && (
              <div className="grid grid-cols-1 gap-3 border-t border-[var(--border-subtle)] p-4 text-xs lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_164px]">
                {/* Left: 全局画风圣经 */}
                <div className="flex flex-col">
                  <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                    全局画风圣经 (Style Bible — 自动注入每页 Prompt)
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
                    placeholder="AI 规划后自动生成，也可手动补充统一的主角外貌、服装、画风、配色与光线描述..."
                    className="min-h-[128px] w-full flex-1 resize-y rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 font-mono text-[11px] leading-relaxed"
                  />
                </div>

                {/* Middle: 全局锁定参考图 */}
                <div className="flex flex-col">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-[var(--text-muted)]">
                      全局锁定参考图（每页自动携带）
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Switch
                        checked={project.identity_guard_enabled}
                        onCheckedChange={(v) =>
                          void saveProjectPatch({ identity_guard_enabled: v })
                        }
                      />
                      <span className="text-[11px] text-[var(--text-muted)]">主体守卫</span>
                    </div>
                  </div>

                  <div className="flex flex-1 flex-col justify-between gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
                    {globalRefs.length === 0 ? (
                      <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                        可在此添加主角人物或风格参考图，整套生成时每页自动引用并保持一致。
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
                                {slot.label}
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
                                        {REFERENCE_ROLE_LABELS[r]}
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
                        从素材包添加
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void handleUploadGlobalRef()}
                      >
                        <Upload className="h-3.5 w-3.5" />
                        上传主角/风格图
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Right: 分辨率 & 并发度 */}
                <div className="flex flex-col gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">分辨率</label>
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
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">并发度</label>
                    <Select
                      value={String(project.concurrency)}
                      onValueChange={(v) => void saveProjectPatch({ concurrency: Number(v) })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1">1 路串行</SelectItem>
                        <SelectItem value="2">2 路并发</SelectItem>
                        <SelectItem value="3">3 路并发</SelectItem>
                        <SelectItem value="4">4 路并发</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Batch Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-medium">
                分镜页面 ({pages.length} 页 · 已完成 {succeededCount} 页)
              </span>
              {activeBatchJobId && <Badge variant="warning">批量生成进行中...</Badge>}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => void addBlankPage()}>
                <Plus className="h-3.5 w-3.5" />
                新增一页
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={succeededCount === 0}
                onClick={() => void handleExportFolder()}
              >
                <Download className="h-3.5 w-3.5" />
                批量导出
              </Button>
              {activeBatchJobId ? (
                <Button size="sm" variant="danger" onClick={() => void cancelBatch()}>
                  <Square className="h-3 w-3 fill-current" />
                  停止批量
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
                    全部重跑
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={pages.length === 0 || succeededCount === pages.length}
                    onClick={() => void startBatch(false)}
                  >
                    <Play className="h-3.5 w-3.5" />
                    批量生成未完成页
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Pages Masonry Grid */}
          {pages.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border-subtle)] py-16 text-center text-xs text-[var(--text-muted)]">
              尚未规划页面。请在上方输入主题后点击「AI 规划」，或点击「新增一页」手动编排。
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
                      title: `删除 #${targetPage.page_index + 1} ${targetPage.title} 的历史版本`,
                      subtitle: "确认后将删除这张历史出图；如果它是当前采用版本，页面会自动回退到最近一张历史版本，没有其余版本时回到待生成状态。",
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
        <DialogContent className="max-w-4xl bg-[var(--bg-canvas)] p-2">
          {lightboxUrl && (
            <img src={lightboxUrl} alt="套图大图预览" className="max-h-[80vh] w-full object-contain" />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
