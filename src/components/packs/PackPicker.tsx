import { useEffect, useRef, useState } from "react";
import { Eye, Plus, Search } from "lucide-react";
import { useI18n } from "@/i18n";
import { formatPackRole } from "@/lib/packMeta";
import { packThumbUrl } from "@/lib/tauri-api";
import { usePackStore } from "@/stores/packStore";
import { useSeriesStore } from "@/stores/seriesStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useStudioStore } from "@/stores/studioStore";
import type { PackItem } from "@/types";
import { PackItemDetailDialog } from "@/components/packs/PackItemDetailDialog";
import { Button } from "@/components/ui/Button";
import { MasonryGrid } from "@/components/ui/MasonryGrid";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  SheetContent,
} from "@/components/ui/Dialog";
import {
  Badge,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/Primitives";

export function PackPicker({ series = false }: { series?: boolean }) {
  const { locale, t } = useI18n();
  const target = useSeriesStore((state) => state.packPickerTarget);
  const drawerOpen = useStudioStore((state) => state.packDrawerOpen);
  const open = series ? Boolean(target) : drawerOpen;
  const Content = series ? DialogContent : SheetContent;
  const injectLabel = t(series ? "series.packPicker.use" : "studio.packDrawer.inject");
  const { setActiveTab } = useSettingsStore.getState();
  const sfwOnly = useSettingsStore((state) => state.settings.sfw_only);
  function close() {
    if (series) useSeriesStore.getState().setPackPickerTarget(null);
    else useStudioStore.getState().setPackDrawerOpen(false);
  }
  function injectPackItem(item: PackItem) {
    if (!series) return useStudioStore.getState().injectPackItem(item);
    void useSeriesStore.getState().injectPackItemToTarget(item);
    close();
  }
  const {
    packs,
    items,
    total,
    facets,
    selectedPackId,
    search,
    selectedCategory,
    selectedRole,
    loading,
    setSelectedPackId,
    setSearch,
    setSelectedCategory,
    setSelectedRole,
    loadPacksAndSearch,
    searchItems,
  } = usePackStore();

  const [detailItem, setDetailItem] = useState<PackItem | null>(null);

  useEffect(() => {
    if (open) void loadPacksAndSearch();
    else setDetailItem(null);
  }, [open, selectedPackId, sfwOnly]);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      void searchItems(0, false);
    }, 180);
    return () => clearTimeout(timer);
  }, [open, search, selectedCategory, selectedRole]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = scrollRef.current;
    const target = loadMoreRef.current;
    if (!open || !root || !target || loading || items.length >= total) return;
    if (typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void searchItems(items.length, true);
        }
      },
      { root, rootMargin: "240px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [open, packs.length, loading, items.length, total, searchItems]);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
      <Content className={series ? "max-w-3xl" : "w-[540px]"}>
        <DialogHeader className={series ? undefined : "atelier-header mb-0 p-4 pr-12"}>
          <DialogTitle>{t(!series ? "studio.packDrawer.title" : target?.type === "global"
            ? "series.packPicker.titleGlobal" : "series.packPicker.titlePage", { total })}</DialogTitle>
          <DialogDescription>{t(series ? "series.packPicker.desc" : "studio.packDrawer.desc")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t(series ? "series.packPicker.searchPlaceholder" : "studio.packDrawer.searchPlaceholder")}
              className="atelier-input h-8 w-full rounded-lg pl-8 pr-3 text-xs"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <Select
              value={selectedPackId ?? "__all"}
              onValueChange={(v) => setSelectedPackId(v === "__all" ? null : v)}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("studio.packDrawer.allPacks")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all">{t("studio.packDrawer.allPacks")}</SelectItem>
                {packs.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name} ({p.item_count})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={selectedRole ?? "__all"}
              onValueChange={(v) => setSelectedRole(v === "__all" ? null : v)}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("studio.packDrawer.allRoles")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all">{t("studio.packDrawer.allRoles")}</SelectItem>
                {facets.roles.map((r) => (
                  <SelectItem key={r} value={r}>
                    {formatPackRole(r, locale)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={selectedCategory ?? "__all"}
              onValueChange={(v) => setSelectedCategory(v === "__all" ? null : v)}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("studio.packDrawer.allCategories")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all">{t("studio.packDrawer.allCategories")}</SelectItem>
                {facets.categories.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {packs.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-xs text-[var(--text-secondary)]">
              {t(series ? "series.packPicker.emptyPacks" : "studio.packDrawer.emptyPacks")}
            </p>
            <Button
              variant="primary"
              onClick={() => {
                close();
                setActiveTab("packs");
              }}
            >
              {t(series ? "series.packPicker.goMount" : "studio.packDrawer.goMount")}
            </Button>
          </div>
        ) : (
          <div ref={scrollRef} className={series ? "h-[420px] overflow-y-auto overflow-x-hidden pr-1" : "min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-3"}>
            {items.length === 0 && !loading ? (
              <div className="flex h-full items-center justify-center py-10 text-xs text-[var(--text-muted)]">
                {t("studio.packDrawer.noResults")}
              </div>
            ) : (
              <>
                <MasonryGrid
                  items={items}
                  getKey={(item) => item.id}
                  minColumnWidth={series ? 190 : 200}
                  maxColumns={series ? 3 : 2}
                  minColumns={2}
                  gap={10}
                  strategy="row-order"
                  renderItem={(item) => {
                    const visibleTags = item.tags.slice(0, 2);
                    const hiddenTagCount = Math.max(0, item.tags.length - visibleTags.length);
                    return (
                      <div className="group flex flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] transition-colors hover:border-[var(--border-strong)]">
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => setDetailItem(item)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setDetailItem(item);
                            }
                          }}
                          className="relative w-full cursor-pointer overflow-hidden bg-[var(--bg-canvas)] text-left"
                          title={t("studio.packDrawer.cardTitle")}
                        >
                          {item.image_rel_path ? (
                            <img
                              src={packThumbUrl(item.pack_id, item.id)}
                              alt={item.title}
                              loading="lazy"
                              decoding="async"
                              className="block h-auto w-full transition-transform duration-300 group-hover:scale-[1.03]"
                            />
                          ) : (
                            <div className="atelier-grid-bg flex min-h-24 items-center justify-center p-2 text-center text-[11px] text-[var(--text-muted)]">
                              {item.prompt_snippet || item.title}
                            </div>
                          )}
                          <Badge className="absolute left-1.5 top-1.5 border-white/15 bg-black/70 text-white backdrop-blur-xs">
                            {formatPackRole(item.role, locale)}
                          </Badge>
                          <span className="pointer-events-none absolute right-1.5 top-1.5 inline-flex items-center gap-0.5 rounded-full bg-black/70 px-2 py-0.5 text-[10px] text-white opacity-0 backdrop-blur-xs transition-opacity group-hover:opacity-100">
                            <Eye className="h-3 w-3" />
                            {t("studio.packDrawer.detailBadge")}
                          </span>
                        </div>
                        <div className="flex flex-col gap-1.5 p-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-medium" title={item.title}>
                                {item.title}
                              </div>
                              <div className="truncate text-[10px] text-[var(--text-muted)]">
                                {item.category || t("studio.packDrawer.uncategorized")}
                                {item.subcategory ? ` · ${item.subcategory}` : ""}
                              </div>
                            </div>
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => injectPackItem(item)}
                            >
                              <Plus className="h-3 w-3" />
                              {injectLabel}
                            </Button>
                          </div>

                          {visibleTags.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-1">
                              {visibleTags.map((tag) => (
                                <button
                                  key={tag}
                                  type="button"
                                  onClick={() => setSearch(tag)}
                                  className="max-w-full truncate rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
                                  title={t("studio.packDrawer.filterByTag", { tag })}
                                >
                                  {tag}
                                </button>
                              ))}
                              {hiddenTagCount > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => setDetailItem(item)}
                                  className="px-1 text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                                >
                                  +{hiddenTagCount}
                                </button>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    );
                  }}
                />

                <div ref={loadMoreRef} className="mt-3 flex justify-center py-2">
                  {items.length < total ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={loading}
                      onClick={() => void searchItems(items.length, true)}
                    >
                      {loading
                        ? t("common.loading")
                        : t("studio.packDrawer.loadMore", { loaded: items.length, total })}
                    </Button>
                  ) : items.length > 0 ? (
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {t("studio.packDrawer.loadedAll", { total })}
                    </span>
                  ) : null}
                </div>
              </>
            )}
          </div>
        )}
      </Content>

      <PackItemDetailDialog
        item={detailItem}
        onClose={() => setDetailItem(null)}
        onInject={(it) => {
          injectPackItem(it);
          setDetailItem(null);
        }}
        onSelectTag={(tag) => setSearch(tag)}
        injectLabel={injectLabel}
      />
    </Dialog>
  );
}
