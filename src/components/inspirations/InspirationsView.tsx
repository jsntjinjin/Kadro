import { useEffect, useMemo, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  ExternalLink,
  Heart,
  Image as ImageIcon,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  parseInspirationRefsJson,
  parseInspirationSamplesJson,
  parseTagsJson,
  parseVariablesJson,
  renderTemplatePrompt,
} from "@/lib/inspiration-template";
import { aspectRatioToWeight } from "@/lib/masonry";
import { vaultAssetUrl } from "@/lib/tauri-api";
import { useInspirationStore } from "@/stores/inspirationStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useStudioStore } from "@/stores/studioStore";
import type { InspirationSampleImage, InspirationTemplate } from "@/types";
import { Button } from "@/components/ui/Button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { MasonryGrid } from "@/components/ui/MasonryGrid";
import { Badge } from "@/components/ui/Primitives";
import { InspirationApplyDialog } from "./InspirationApplyDialog";
import { InspirationEditorDialog } from "./InspirationEditorDialog";

export function InspirationsView() {
  const { setActiveTab, pushToast } = useSettingsStore();
  const { applyInspirationToStudio } = useStudioStore();
  const {
    items,
    search,
    selectedCategory,
    favoritesOnly,
    loading,
    setSearch,
    setSelectedCategory,
    setFavoritesOnly,
    loadInspirations,
    deleteInspiration,
    toggleFavorite,
    markUsed,
  } = useInspirationStore();

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InspirationTemplate | null>(null);
  const [applyingItem, setApplyingItem] = useState<InspirationTemplate | null>(null);
  const [pendingDelete, setPendingDelete] = useState<InspirationTemplate | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [cardSampleIndex, setCardSampleIndex] = useState<Record<string, number>>({});

  const didMountRef = useRef(false);

  useEffect(() => {
    void loadInspirations();
  }, [selectedCategory, favoritesOnly]);

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    const timer = setTimeout(() => {
      void loadInspirations();
    }, 180);
    return () => clearTimeout(timer);
  }, [search]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const it of items) {
      if (it.category.trim()) set.add(it.category.trim());
    }
    return Array.from(set);
  }, [items]);

  const handleQuickPromptOnly = (item: InspirationTemplate) => {
    const vars = parseVariablesJson(item.variables_json);
    const tpl = item.template_prompt.trim() || item.original_prompt.trim();
    if (!tpl) {
      pushToast("error", "该模板未包含文本 Prompt");
      return;
    }
    const rendered = renderTemplatePrompt(tpl, {}, vars);
    applyInspirationToStudio({
      prompt: rendered,
      promptTarget: "raw",
      promptMode: "replace",
      refMode: "keep",
      negativePrompt: item.negative_prompt || null,
    });
    void markUsed(item.id);
    setActiveTab("studio");
    pushToast("success", `已套用 Prompt「${item.title}」到创作台`);
  };

  const handleQuickRefOnly = (
    item: InspirationTemplate,
    activeSample?: InspirationSampleImage | null,
  ) => {
    const refs = parseInspirationRefsJson(item.reference_images_json);
    if (refs.length > 0) {
      applyInspirationToStudio({
        refImages: refs.map((r) => ({
          imagePath: r.image_path,
          label: r.label || item.title || "模板参考图",
          role: r.role,
        })),
      });
      void markUsed(item.id);
      setActiveTab("studio");
      pushToast("success", `已将 ${refs.length} 张参考图加入创作台`);
      return;
    }
    const targetPath = activeSample?.image_path || item.image_path;
    if (!targetPath) return;
    applyInspirationToStudio({
      refImages: [
        {
          imagePath: targetPath,
          label: item.title || "示例图参考",
          role: item.default_ref_role || "style",
        },
      ],
    });
    void markUsed(item.id);
    setActiveTab("studio");
    pushToast("success", `已将示例图「${item.title}」复用为参考图并加入创作台`);
  };

  const handleCopyPrompt = async (item: InspirationTemplate) => {
    const text = item.template_prompt.trim() || item.original_prompt.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      pushToast("success", "Prompt 已复制到剪贴板");
    } catch {
      pushToast("error", "复制失败");
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await deleteInspiration(pendingDelete.id);
      setPendingDelete(null);
    } catch (err) {
      pushToast("error", `删除失败: ${String(err)}`);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {/* Header Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-semibold">灵感模板库</h1>
            <Badge>{items.length} 条收藏</Badge>
          </div>
          <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
            沉淀优秀示例图与 Prompt，抽离 {"{{变量}}"} 后一键复刻或换主体生成
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索标题、Prompt、标签、作者..."
              className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] pl-8 pr-2.5 text-xs placeholder:text-[var(--text-muted)]"
            />
          </div>

          <Button
            size="sm"
            variant={favoritesOnly ? "primary" : "secondary"}
            onClick={() => setFavoritesOnly(!favoritesOnly)}
          >
            <Heart className={`h-3.5 w-3.5 ${favoritesOnly ? "fill-current" : ""}`} />
            仅收藏
          </Button>

          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              setEditingItem(null);
              setEditorOpen(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            新建灵感模板
          </Button>
        </div>
      </header>

      {/* Category Filter Bar */}
      {categories.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-2 text-xs">
          <button
            type="button"
            onClick={() => setSelectedCategory(null)}
            className={`rounded-md px-2.5 py-1 text-[11px] cursor-pointer transition-colors ${
              selectedCategory === null
                ? "bg-[var(--cta-bg)] text-[var(--cta-text)] font-medium"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            }`}
          >
            全部
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(selectedCategory === cat ? null : cat)}
              className={`rounded-md px-2.5 py-1 text-[11px] cursor-pointer transition-colors ${
                selectedCategory === cat
                  ? "bg-[var(--cta-bg)] text-[var(--cta-text)] font-medium"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {/* Grid Content */}
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-5">
        {loading && items.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
            加载灵感模板中...
          </div>
        ) : items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <Bookmark className="h-10 w-10 text-[var(--text-muted)]" />
            <div>
              <div className="text-sm font-medium">还没有收藏的灵感模板</div>
              <p className="mt-1 max-w-md text-xs text-[var(--text-muted)]">
                点击右上角「新建灵感模板」，保存示例图与 Prompt，支持直接 Cmd+V 粘贴图片并用 AI 抽离可替换变量。
              </p>
            </div>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setEditingItem(null);
                setEditorOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              立即收藏第一条
            </Button>
          </div>
        ) : (
          <MasonryGrid
            items={items}
            getKey={(item) => item.id}
            minColumnWidth={260}
            maxColumns={8}
            gap={16}
            getItemWeight={(item) =>
              (item.image_path ? aspectRatioToWeight(item.aspect_ratio, 1.0) : 0.4) + 0.75
            }
            renderItem={(item) => {
              const tags = parseTagsJson(item.tags_json);
              const vars = parseVariablesJson(item.variables_json);
              const refs = parseInspirationRefsJson(item.reference_images_json);
              const samples = parseInspirationSamplesJson(
                item.sample_images_json,
                item.image_path,
                item.thumb_path,
              );
              const rawSampleIdx = cardSampleIndex[item.id] ?? 0;
              const activeSampleIdx =
                samples.length > 0 ? Math.min(rawSampleIdx, samples.length - 1) : 0;
              const activeSample = samples[activeSampleIdx] ?? null;
              const displayPrompt = item.template_prompt.trim() || item.original_prompt.trim();
              return (
                <div className="flex flex-col overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] transition-colors hover:border-[var(--border-strong)]">
                  {/* Visual Preview (natural aspect ratio masonry) */}
                  <div className="group/preview relative w-full overflow-hidden bg-[var(--bg-canvas)]">
                    {activeSample ? (
                      <img
                        src={vaultAssetUrl(activeSample.thumb_path || activeSample.image_path)}
                        alt={item.title}
                        loading="lazy"
                        className="block h-auto w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-28 w-full flex-col items-center justify-center gap-1.5 text-[var(--text-muted)]">
                        <ImageIcon className="h-6 w-6 opacity-40" />
                        <span className="text-[10px]">纯文字 Prompt 模板</span>
                      </div>
                    )}

                    <div className="absolute left-2 right-11 top-2 flex flex-wrap gap-1">
                      <Badge className="bg-[var(--bg-canvas)]/85 backdrop-blur-xs">
                        {item.category || "通用"}
                      </Badge>
                      {vars.length > 0 && (
                        <Badge
                          variant="success"
                          className="bg-[var(--bg-canvas)]/85 backdrop-blur-xs"
                        >
                          {vars.length} 变量
                        </Badge>
                      )}
                      {refs.length > 0 && (
                        <Badge className="bg-[var(--bg-canvas)]/85 backdrop-blur-xs">
                          {refs.length} 参考图
                        </Badge>
                      )}
                      {item.aspect_ratio && item.aspect_ratio !== "auto" && (
                        <Badge className="bg-[var(--bg-canvas)]/85 backdrop-blur-xs">
                          {item.aspect_ratio}
                        </Badge>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => void toggleFavorite(item.id)}
                      title={item.is_favorite ? "取消收藏" : "收藏置顶"}
                      className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/85 text-[var(--text-secondary)] backdrop-blur-xs hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Heart
                        className={`h-3.5 w-3.5 ${
                          item.is_favorite ? "fill-[var(--status-danger)] text-[var(--status-danger)]" : ""
                        }`}
                      />
                    </button>

                    {samples.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCardSampleIndex((prev) => ({
                              ...prev,
                              [item.id]: (activeSampleIdx - 1 + samples.length) % samples.length,
                            }));
                          }}
                          title="上一张示例图"
                          className="absolute left-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white opacity-0 transition-opacity hover:bg-black/80 group-hover/preview:opacity-100 cursor-pointer"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCardSampleIndex((prev) => ({
                              ...prev,
                              [item.id]: (activeSampleIdx + 1) % samples.length,
                            }));
                          }}
                          title="下一张示例图"
                          className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white opacity-0 transition-opacity hover:bg-black/80 group-hover/preview:opacity-100 cursor-pointer"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                        <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black/55 px-1.5 py-1 backdrop-blur-xs">
                          {samples.map((s, sIdx) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setCardSampleIndex((prev) => ({ ...prev, [item.id]: sIdx }));
                              }}
                              title={`查看第 ${sIdx + 1} 张示例图`}
                              className={`h-1.5 rounded-full transition-all cursor-pointer ${
                                sIdx === activeSampleIdx
                                  ? "w-3.5 bg-white"
                                  : "w-1.5 bg-white/50 hover:bg-white/80"
                              }`}
                            />
                          ))}
                        </div>
                        <span className="pointer-events-none absolute bottom-2 right-2 rounded bg-black/65 px-1.5 py-0.5 text-[10px] tabular-nums text-white">
                          {activeSampleIdx + 1}/{samples.length}
                        </span>
                      </>
                    )}
                  </div>

                  {/* Body */}
                  <div className="flex flex-1 flex-col justify-between space-y-2.5 p-3">
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="line-clamp-1 text-xs font-semibold text-[var(--text-primary)]">
                          {item.title}
                        </h3>
                        {item.usage_count > 0 && (
                          <span className="shrink-0 text-[10px] text-[var(--text-muted)]">
                            用过 {item.usage_count} 次
                          </span>
                        )}
                      </div>

                      {(item.source_author || item.source_url) && (
                        <div className="flex flex-wrap items-center gap-2 text-[10px] text-[var(--text-muted)]">
                          {item.source_author && <span>{item.source_author}</span>}
                          {item.source_url && (
                            <button
                              type="button"
                              onClick={() => void openUrl(item.source_url)}
                              className="inline-flex items-center gap-0.5 hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              <ExternalLink className="h-2.5 w-2.5" />
                              来源
                            </button>
                          )}
                        </div>
                      )}

                      <p className="line-clamp-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2 font-mono text-[10px] leading-relaxed text-[var(--text-secondary)]">
                        {displayPrompt || "（无文本 Prompt）"}
                      </p>

                      {tags.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {tags.slice(0, 4).map((tag) => (
                            <span
                              key={tag}
                              className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Actions */}
                    <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2">
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="primary"
                          className="min-w-0 flex-1 px-2.5"
                          onClick={() => setApplyingItem(item)}
                        >
                          <Sparkles className="h-3 w-3 shrink-0" />
                          <span className="truncate">套用模板</span>
                        </Button>

                        <div className="flex shrink-0 items-center gap-0.5">
                          {displayPrompt && (
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              onClick={() => void handleCopyPrompt(item)}
                              title="复制 Prompt"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            onClick={() => {
                              setEditingItem(item);
                              setEditorOpen(true);
                            }}
                            title="编辑模板"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-[var(--status-danger)]"
                            onClick={() => setPendingDelete(item)}
                            title="删除模板"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>

                      {(displayPrompt || refs.length > 0 || activeSample) && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {displayPrompt && (
                            <Button
                              size="sm"
                              variant="secondary"
                              className="min-w-0 flex-1 px-2"
                              onClick={() => handleQuickPromptOnly(item)}
                              title="直接将 Prompt 写入创作台"
                            >
                              <span className="truncate">仅 Prompt</span>
                            </Button>
                          )}
                          {refs.length > 0 ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              className="min-w-0 flex-1 px-2"
                              onClick={() => handleQuickRefOnly(item, activeSample)}
                              title="仅将模板参考图添加到创作台"
                            >
                              <span className="truncate">仅参考图</span>
                            </Button>
                          ) : (
                            activeSample && (
                              <Button
                                size="sm"
                                variant="secondary"
                                className="min-w-0 flex-1 px-2"
                                onClick={() => handleQuickRefOnly(item, activeSample)}
                                title="将当前示例图复用为参考图并添加到创作台"
                              >
                                <span className="truncate">复用示例图</span>
                              </Button>
                            )
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            }}
          />
        )}
      </div>

      {/* Create / Edit Modal */}
      <InspirationEditorDialog
        open={editorOpen}
        editing={editingItem}
        onOpenChange={(open) => {
          setEditorOpen(open);
          if (!open) setEditingItem(null);
        }}
      />

      {/* Apply to Studio Modal */}
      <InspirationApplyDialog item={applyingItem} onClose={() => setApplyingItem(null)} />

      {/* Secondary Confirmation Dialog for Deleting Template */}
      <Dialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open && !deleting) setPendingDelete(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>确认删除灵感模板</DialogTitle>
            <DialogDescription>
              删除后将从灵感模板库移除此条目，此操作无法撤销。
            </DialogDescription>
          </DialogHeader>
          {pendingDelete && (
            <div className="space-y-4">
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs">
                <div className="font-medium text-[var(--text-primary)]">{pendingDelete.title}</div>
                <div className="mt-1 line-clamp-2 text-[11px] text-[var(--text-muted)]">
                  {pendingDelete.template_prompt || pendingDelete.original_prompt || "无 Prompt 文本"}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  variant="secondary"
                  disabled={deleting}
                  onClick={() => setPendingDelete(null)}
                >
                  取消
                </Button>
                <Button
                  variant="danger"
                  disabled={deleting}
                  onClick={() => void handleConfirmDelete()}
                >
                  {deleting ? "删除中..." : "确认删除"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
