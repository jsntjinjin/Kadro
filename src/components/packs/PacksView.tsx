import { useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { BookOpen, Eye, FolderPlus, Plus, RefreshCw, Search, Shield, Trash2 } from "lucide-react";
import { useI18n, type TranslationKey } from "@/i18n";
import { formatPackRole } from "@/lib/packMeta";
import { packThumbUrl } from "@/lib/tauri-api";
import { usePackStore } from "@/stores/packStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useStudioStore } from "@/stores/studioStore";
import type { PackItem } from "@/types";
import { PackItemDetailDialog } from "@/components/packs/PackItemDetailDialog";
import { PackSpecDialog } from "@/components/packs/PackSpecDialog";
import { Button } from "@/components/ui/Button";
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

const PACK_TYPE_KEYS: Record<string, TranslationKey> = {
  kadro: "packs.type.kadro",
  ai_pose_gallery: "packs.type.ai_pose_gallery",
  handraw_style: "packs.type.handraw_style",
  generic_folder: "packs.type.generic_folder",
};

export function PacksView() {
  const { locale, t } = useI18n();
  const { settings, updateSettings, setActiveTab } = useSettingsStore();
  const { injectPackItem } = useStudioStore();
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
    scanning,
    setSelectedPackId,
    setSearch,
    setSelectedCategory,
    setSelectedRole,
    loadPacksAndSearch,
    searchItems,
    mountPack,
    rescanPack,
    unmountPack,
  } = usePackStore();

  const [detailItem, setDetailItem] = useState<PackItem | null>(null);
  const [specOpen, setSpecOpen] = useState(false);
  const didMountSearchRef = useRef(false);

  useEffect(() => {
    void loadPacksAndSearch();
  }, [selectedPackId, settings.sfw_only]);

  useEffect(() => {
    if (!didMountSearchRef.current) {
      didMountSearchRef.current = true;
      return;
    }
    const timer = setTimeout(() => {
      void searchItems(0, false);
    }, 180);
    return () => clearTimeout(timer);
  }, [search, selectedCategory, selectedRole]);

  const handleMountFolder = async () => {
    const dir = await open({ directory: true, multiple: false });
    if (typeof dir === "string" && dir.trim()) {
      await mountPack(dir);
    }
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = scrollRef.current;
    const target = loadMoreRef.current;
    if (!root || !target || loading || items.length >= total) return;
    if (typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void searchItems(items.length, true);
        }
      },
      { root, rootMargin: "320px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [packs.length, loading, items.length, total, searchItems]);

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left Mounted Packs List */}
      <aside className="flex w-72 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]/80">
        <div className="atelier-header flex items-center justify-between p-4">
          <div>
            <h2 className="text-sm font-semibold tracking-tight">{t("packs.sidebar.title")}</h2>
            <p className="text-[11px] text-[var(--text-muted)]">{t("packs.sidebar.subtitle")}</p>
          </div>
          <Button
            size="sm"
            variant="primary"
            disabled={scanning}
            onClick={() => void handleMountFolder()}
          >
            <FolderPlus className="h-3.5 w-3.5" />
            {t("packs.sidebar.mount")}
          </Button>
        </div>

        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-2.5">
          <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            <Shield className="h-3.5 w-3.5 text-[var(--accent)]" />
            {t("packs.sidebar.sfwFilter")}
          </span>
          <Switch
            checked={settings.sfw_only}
            onCheckedChange={(v) => void updateSettings({ sfw_only: v })}
          />
        </div>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden p-3">
          <button
            type="button"
            onClick={() => setSelectedPackId(null)}
            className={`w-full rounded-xl border px-3 py-2.5 text-left text-xs transition-all duration-150 cursor-pointer ${
              selectedPackId === null
                ? "border-[var(--accent-border)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                : "border-transparent hover:bg-[var(--bg-hover)]"
            }`}
          >
            {t("packs.sidebar.allMounted")}
          </button>

          {packs.map((pack) => (
            <div
              key={pack.id}
              onClick={() => setSelectedPackId(pack.id)}
              className={`rounded-xl border p-3 transition-all duration-150 cursor-pointer ${
                selectedPackId === pack.id
                  ? "border-[var(--accent-border)] bg-[var(--accent-soft)] shadow-xs"
                  : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 hover:border-[var(--border-strong)]"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium">{pack.name}</div>
                  <div className="mt-1 flex items-center gap-1.5">
                    <Badge>
                      {PACK_TYPE_KEYS[pack.pack_type]
                        ? t(PACK_TYPE_KEYS[pack.pack_type])
                        : pack.pack_type}
                    </Badge>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {t("packs.sidebar.itemCount", { count: pack.item_count })}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-6 w-6"
                    title={t("packs.sidebar.rescanTitle")}
                    onClick={() => void rescanPack(pack.id)}
                  >
                    <RefreshCw className="h-3 w-3" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-6 w-6 text-[var(--status-danger)]"
                    title={t("packs.sidebar.unmountTitle")}
                    onClick={() => void unmountPack(pack.id)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </div>
              <p className="mt-1.5 truncate text-[10px] text-[var(--text-muted)]" title={pack.root_path}>
                {pack.root_path}
              </p>
            </div>
          ))}
        </div>

        <div className="shrink-0 border-t border-[var(--border-subtle)] p-3">
          <Button
            size="sm"
            variant="secondary"
            className="w-full"
            onClick={() => setSpecOpen(true)}
            title={t("packs.sidebar.specTitle")}
          >
            <BookOpen className="h-3.5 w-3.5" />
            {t("packs.sidebar.specBtn")}
          </Button>
        </div>
      </aside>

      {/* Right Searchable Virtualized Grid */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="atelier-header flex flex-wrap items-center gap-2.5 px-5 py-3.5">
          <div className="relative min-w-60 flex-1">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("packs.filter.searchPlaceholder")}
              className="atelier-input h-8 w-full rounded-full pl-8 pr-3.5 text-xs"
            />
          </div>

          <div className="w-36">
            <Select
              value={selectedRole ?? "__all"}
              onValueChange={(v) => setSelectedRole(v === "__all" ? null : v)}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("packs.filter.rolePlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all">{t("packs.filter.allRoles")}</SelectItem>
                {facets.roles.map((r) => (
                  <SelectItem key={r} value={r}>
                    {formatPackRole(r, locale)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="w-40">
            <Select
              value={selectedCategory ?? "__all"}
              onValueChange={(v) => setSelectedCategory(v === "__all" ? null : v)}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("packs.filter.categoryPlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all">{t("packs.filter.allCategories")}</SelectItem>
                {facets.categories.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <span className="min-w-[78px] text-right text-xs tabular-nums whitespace-nowrap text-[var(--text-muted)]">
            {t("packs.filter.totalCount", { count: total })}
          </span>
        </div>

        {packs.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <p className="max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
              {t("packs.empty.noPacksDesc")}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button variant="primary" onClick={() => void handleMountFolder()}>
                <FolderPlus className="h-4 w-4" />
                {t("packs.empty.chooseFolder")}
              </Button>
              <Button variant="secondary" onClick={() => setSpecOpen(true)}>
                <BookOpen className="h-4 w-4" />
                {t("packs.empty.viewSpec")}
              </Button>
            </div>
          </div>
        ) : (
          <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-4">
            {items.length === 0 && !loading ? (
              <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
                {t("packs.empty.noMatch")}
              </div>
            ) : (
              <>
                <MasonryGrid
                  items={items}
                  getKey={(item) => item.id}
                  minColumnWidth={200}
                  maxColumns={10}
                  minColumns={2}
                  gap={12}
                  strategy="row-order"
                  renderItem={(item) => {
                    const visibleTags = item.tags.slice(0, 3);
                    const hiddenTagCount = Math.max(0, item.tags.length - visibleTags.length);
                    return (
                      <div className="atelier-panel group flex flex-col overflow-hidden rounded-2xl transition-all duration-200 hover:border-[var(--border-strong)] hover:shadow-lg">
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
                          title={t("packs.card.previewTitle")}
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
                            <div className="atelier-grid-bg flex min-h-28 items-center justify-center p-3 text-center text-xs text-[var(--text-muted)]">
                              {item.prompt_snippet || item.title}
                            </div>
                          )}
                          <Badge className="absolute left-2 top-2 border-white/15 bg-black/70 text-white backdrop-blur-md">
                            {formatPackRole(item.role, locale)}
                          </Badge>
                          {item.aux_images.length > 0 ? (
                            <Badge className="absolute bottom-2 left-2 border-white/15 bg-black/70 text-[10px] text-white/90 backdrop-blur-md">
                              {t("packs.card.auxCount", { count: item.aux_images.length })}
                            </Badge>
                          ) : null}
                          <span className="pointer-events-none absolute right-2 top-2 inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/70 px-2 py-0.5 text-[10px] text-white opacity-0 backdrop-blur-md transition-opacity group-hover:opacity-100">
                            <Eye className="h-3 w-3" />
                            {t("packs.card.details")}
                          </span>
                        </div>

                        <div className="flex flex-col gap-1.5 p-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-medium" title={item.title}>
                                {item.title}
                              </div>
                              <div className="truncate text-[11px] text-[var(--text-muted)]">
                                {item.category || t("packs.card.uncategorized")}
                                {item.subcategory ? ` · ${item.subcategory}` : ""}
                              </div>
                            </div>
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => {
                                injectPackItem(item);
                                setActiveTab("studio");
                              }}
                            >
                              <Plus className="h-3 w-3" />
                              {t("packs.card.useImage")}
                            </Button>
                          </div>

                          {visibleTags.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-1">
                              {visibleTags.map((tag) => (
                                <button
                                  key={tag}
                                  type="button"
                                  onClick={() => setSearch(tag)}
                                  className="max-w-full truncate rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
                                  title={t("packs.card.filterByTag", { tag })}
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

                          {item.prompt_snippet ? (
                            <div
                              className="truncate text-[10px] text-[var(--text-muted)]"
                              title={item.prompt_snippet}
                            >
                              {item.prompt_snippet}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    );
                  }}
                />

                <div ref={loadMoreRef} className="mt-4 flex justify-center py-2">
                  {items.length < total ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={loading}
                      onClick={() => void searchItems(items.length, true)}
                    >
                      {loading
                        ? t("packs.pagination.loading")
                        : t("packs.pagination.loadMore", {
                            loaded: items.length,
                            total,
                          })}
                    </Button>
                  ) : items.length > 0 ? (
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {t("packs.pagination.allLoaded", { total })}
                    </span>
                  ) : null}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <PackItemDetailDialog
        item={detailItem}
        onClose={() => setDetailItem(null)}
        onInject={(it) => {
          injectPackItem(it);
          setDetailItem(null);
          setActiveTab("studio");
        }}
        onSelectTag={(tag) => setSearch(tag)}
        injectLabel={t("packs.card.useImage")}
      />

      <PackSpecDialog open={specOpen} onOpenChange={setSpecOpen} />
    </div>
  );
}
