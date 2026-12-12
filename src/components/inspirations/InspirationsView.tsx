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
import { useI18n } from "@/i18n";
import { localizeDefaultRefLabel, localizeInspirationCategory } from "@/i18n/domainHelpers";
import { formatAppError } from "@/i18n/errorTranslator";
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
  const { locale, t } = useI18n();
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
      pushToast("error", t("inspirations.toast.noPromptText"));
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
    pushToast("success", t("inspirations.toast.appliedPrompt", { title: item.title }));
  };

  const handleQuickRefOnly = (
    item: InspirationTemplate,
    activeSample?: InspirationSampleImage | null,
  ) => {
    const refs = parseInspirationRefsJson(item.reference_images_json, t("common.referenceImage"));
    if (refs.length > 0) {
      applyInspirationToStudio({
        refImages: refs.map((r) => ({
          imagePath: r.image_path,
          label: localizeDefaultRefLabel(r.label, locale) || item.title || t("inspirations.fallback.templateRef"),
          role: r.role,
        })),
      });
      void markUsed(item.id);
      setActiveTab("studio");
      pushToast("success", t("inspirations.toast.addedRefs", { count: refs.length }));
      return;
    }
    const targetPath = activeSample?.image_path || item.image_path;
    if (!targetPath) return;
    applyInspirationToStudio({
      refImages: [
        {
          imagePath: targetPath,
          label: item.title || t("inspirations.fallback.exampleRef"),
          role: item.default_ref_role || "style",
        },
      ],
    });
    void markUsed(item.id);
    setActiveTab("studio");
    pushToast("success", t("inspirations.toast.reusedExampleRef", { title: item.title }));
  };

  const handleCopyPrompt = async (item: InspirationTemplate) => {
    const text = item.template_prompt.trim() || item.original_prompt.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      pushToast("success", t("inspirations.toast.copied"));
    } catch {
      pushToast("error", t("inspirations.toast.copyFailed"));
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await deleteInspiration(pendingDelete.id);
      setPendingDelete(null);
    } catch (err) {
      pushToast("error", t("inspirations.toast.deleteFailed", { error: formatAppError(err, locale) }));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-transparent">
      {/* Header Bar */}
      <header className="atelier-header flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-semibold tracking-tight">{t("inspirations.header.title")}</h1>
            <Badge variant="accent">{t("inspirations.header.countBadge", { count: items.length })}</Badge>
          </div>
          <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
            {t("inspirations.header.subtitle")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-3 top-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("inspirations.header.searchPlaceholder")}
              className="atelier-input h-8 w-full rounded-full pl-8 pr-3.5 text-xs placeholder:text-[var(--text-muted)]"
            />
          </div>

          <Button
            size="sm"
            variant={favoritesOnly ? "primary" : "secondary"}
            onClick={() => setFavoritesOnly(!favoritesOnly)}
          >
            <Heart className={`h-3.5 w-3.5 ${favoritesOnly ? "fill-current" : ""}`} />
            {t("inspirations.header.favoritesOnly")}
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
            {t("inspirations.header.newTemplate")}
          </Button>
        </div>
      </header>

      {/* Category Filter Bar */}
      {categories.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/75 px-5 py-2.5 text-xs">
          <button
            type="button"
            onClick={() => setSelectedCategory(null)}
            className={`rounded-full px-3 py-1 text-[11px] cursor-pointer transition-all duration-150 ${
              selectedCategory === null
                ? "border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            }`}
          >
            {t("common.all")}
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(selectedCategory === cat ? null : cat)}
              className={`rounded-full px-3 py-1 text-[11px] cursor-pointer transition-all duration-150 ${
                selectedCategory === cat
                  ? "border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              }`}
            >
              {localizeInspirationCategory(cat, locale)}
            </button>
          ))}
        </div>
      )}

      {/* Grid Content */}
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-5">
        {loading && items.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
            {t("inspirations.loading")}
          </div>
        ) : items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <Bookmark className="h-10 w-10 text-[var(--text-muted)]" />
            <div>
              <div className="text-sm font-medium">{t("inspirations.empty.title")}</div>
              <p className="mt-1 max-w-md text-xs text-[var(--text-muted)]">
                {t("inspirations.empty.desc")}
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
              {t("inspirations.empty.cta")}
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
              const refs = parseInspirationRefsJson(item.reference_images_json, t("common.referenceImage"));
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
                <div className="atelier-panel group flex flex-col overflow-hidden rounded-2xl transition-all duration-200 hover:border-[var(--border-strong)] hover:shadow-lg">
                  {/* Visual Preview (natural aspect ratio masonry) */}
                  <div className="group/preview relative w-full overflow-hidden bg-[var(--bg-canvas)]">
                    {activeSample ? (
                      <img
                        src={vaultAssetUrl(activeSample.thumb_path || activeSample.image_path)}
                        alt={item.title}
                        loading="lazy"
                        className="block h-auto w-full object-cover transition-transform duration-300 group-hover/preview:scale-[1.02]"
                      />
                    ) : (
                      <div className="atelier-grid-bg flex h-28 w-full flex-col items-center justify-center gap-1.5 text-[var(--text-muted)]">
                        <ImageIcon className="h-6 w-6 opacity-40" />
                        <span className="text-[10px]">{t("inspirations.card.textOnlyTemplate")}</span>
                      </div>
                    )}

                    <div className="absolute left-2.5 right-11 top-2.5 flex flex-wrap gap-1">
                      <Badge className="border-white/15 bg-black/65 text-white backdrop-blur-md">
                        {localizeInspirationCategory(item.category || "通用", locale)}
                      </Badge>
                      {vars.length > 0 && (
                        <Badge
                          variant="success"
                          className="bg-black/65 backdrop-blur-md"
                        >
                          {t("inspirations.card.varsBadge", { count: vars.length })}
                        </Badge>
                      )}
                      {refs.length > 0 && (
                        <Badge className="border-white/15 bg-black/65 text-white backdrop-blur-md">
                          {t("inspirations.card.refsBadge", { count: refs.length })}
                        </Badge>
                      )}
                      {item.aspect_ratio && item.aspect_ratio !== "auto" && (
                        <Badge className="border-white/15 bg-black/65 text-white backdrop-blur-md">
                          {item.aspect_ratio}
                        </Badge>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => void toggleFavorite(item.id)}
                      title={
                        item.is_favorite
                          ? t("inspirations.card.unfavorite")
                          : t("inspirations.card.favorite")
                      }
                      className="absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white backdrop-blur-md transition-colors hover:bg-black/80 cursor-pointer"
                    >
                      <Heart
                        className={`h-3.5 w-3.5 ${
                          item.is_favorite ? "fill-rose-400 text-rose-400" : ""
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
                          title={t("inspirations.card.prevSample")}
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
                          title={t("inspirations.card.nextSample")}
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
                              title={t("inspirations.card.viewSampleN", { index: sIdx + 1 })}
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
                            {t("inspirations.card.usedCount", { count: item.usage_count })}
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
                              {t("inspirations.card.source")}
                            </button>
                          )}
                        </div>
                      )}

                      <p className="line-clamp-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/80 p-2.5 font-mono text-[10px] leading-relaxed text-[var(--text-secondary)]">
                        {displayPrompt || t("inspirations.card.noTextPrompt")}
                      </p>

                      {tags.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {tags.slice(0, 4).map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]"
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
                          <span className="truncate">{t("inspirations.card.applyTemplate")}</span>
                        </Button>

                        <div className="flex shrink-0 items-center gap-0.5">
                          {displayPrompt && (
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              onClick={() => void handleCopyPrompt(item)}
                              title={t("inspirations.card.copyPrompt")}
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
                            title={t("inspirations.card.editTemplate")}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-[var(--status-danger)]"
                            onClick={() => setPendingDelete(item)}
                            title={t("inspirations.card.deleteTemplate")}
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
                              title={t("inspirations.card.onlyPromptTitle")}
                            >
                              <span className="truncate">{t("inspirations.card.onlyPrompt")}</span>
                            </Button>
                          )}
                          {refs.length > 0 ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              className="min-w-0 flex-1 px-2"
                              onClick={() => handleQuickRefOnly(item, activeSample)}
                              title={t("inspirations.card.onlyRefsTitle")}
                            >
                              <span className="truncate">{t("inspirations.card.onlyRefs")}</span>
                            </Button>
                          ) : (
                            activeSample && (
                              <Button
                                size="sm"
                                variant="secondary"
                                className="min-w-0 flex-1 px-2"
                                onClick={() => handleQuickRefOnly(item, activeSample)}
                                title={t("inspirations.card.reuseExampleTitle")}
                              >
                                <span className="truncate">{t("inspirations.card.reuseExample")}</span>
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
      {editorOpen && (
        <InspirationEditorDialog
          open
          editing={editingItem}
          onOpenChange={(open) => {
            setEditorOpen(open);
            if (!open) setEditingItem(null);
          }}
        />
      )}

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
            <DialogTitle>{t("inspirations.delete.title")}</DialogTitle>
            <DialogDescription>
              {t("inspirations.delete.desc")}
            </DialogDescription>
          </DialogHeader>
          {pendingDelete && (
            <div className="space-y-4">
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs">
                <div className="font-medium text-[var(--text-primary)]">{pendingDelete.title}</div>
                <div className="mt-1 line-clamp-2 text-[11px] text-[var(--text-muted)]">
                  {pendingDelete.template_prompt ||
                    pendingDelete.original_prompt ||
                    t("inspirations.delete.noPrompt")}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  variant="secondary"
                  disabled={deleting}
                  onClick={() => setPendingDelete(null)}
                >
                  {t("common.cancel")}
                </Button>
                <Button
                  variant="danger"
                  disabled={deleting}
                  onClick={() => void handleConfirmDelete()}
                >
                  {deleting ? t("inspirations.delete.deleting") : t("inspirations.delete.confirm")}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
