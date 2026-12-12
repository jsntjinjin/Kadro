import { t } from "@/i18n";
import type {
  GalleryItem,
  GenerationRecord,
  SeriesPage,
  SeriesProject,
  SeriesWithPages,
} from "@/types";

export type GalleryFilterType = "all" | "single" | "series";

export type GalleryEntry =
  | {
      kind: "single";
      id: string;
      item: GalleryItem;
      latestCreatedAt: number;
    }
  | {
      kind: "single_draft";
      id: string;
      generation: GenerationRecord;
      latestCreatedAt: number;
    }
  | {
      kind: "series_draft_page";
      id: string;
      series: SeriesProject;
      page: SeriesPage;
      latestCreatedAt: number;
    }
  | {
      kind: "series_stack";
      id: string;
      seriesId: string;
      seriesTitle: string;
      project: SeriesProject;
      pages: SeriesPage[];
      items: GalleryItem[];
      assetMap: Record<string, GalleryItem>;
      coverItem: GalleryItem | null;
      generatedCount: number;
      latestCreatedAt: number;
      hasFavorite: boolean;
    };

function generationMatchesSearch(gen: GenerationRecord, q: string): boolean {
  const lower = q.toLowerCase();
  return (
    gen.raw_prompt.toLowerCase().includes(lower) ||
    gen.refined_prompt.toLowerCase().includes(lower) ||
    gen.image_model_id.toLowerCase().includes(lower)
  );
}

function pageMatchesSearch(project: SeriesProject, page: SeriesPage, q: string): boolean {
  const lower = q.toLowerCase();
  return (
    project.title.toLowerCase().includes(lower) ||
    project.topic.toLowerCase().includes(lower) ||
    page.title.toLowerCase().includes(lower) ||
    page.copy_text.toLowerCase().includes(lower) ||
    page.prompt.toLowerCase().includes(lower)
  );
}

export function galleryPageItem(page: SeriesPage, assets: Record<string, GalleryItem>) {
  if (page.asset_id && assets[page.asset_id]) return assets[page.asset_id];
  const match = page.history_assets.find((take) => assets[take.asset_id]);
  return match ? assets[match.asset_id] : null;
}

export function groupGalleryEntries(
  items: GalleryItem[],
  allSeries: SeriesWithPages[],
  stackSeries: boolean,
  filterType: GalleryFilterType,
  search = "",
  favoritesOnly = false,
  draftGenerations: GenerationRecord[] = [],
): GalleryEntry[] {
  const trimmedSearch = search.trim();
  const itemsBySeriesId = new Map<string, GalleryItem[]>();

  for (const item of items) {
    if (item.series_id) {
      const bucket = itemsBySeriesId.get(item.series_id);
      if (bucket) bucket.push(item);
      else itemsBySeriesId.set(item.series_id, [item]);
    }
  }

  const entries: GalleryEntry[] = [];

  // 1. Standalone single creations & ungenerated standalone recipes
  if (filterType !== "series") {
    for (const item of items) {
      if (!item.series_id) {
        if (trimmedSearch && !generationMatchesSearch(item.generation, trimmedSearch)) continue;
        entries.push({
          kind: "single",
          id: item.asset.id,
          item,
          latestCreatedAt: item.asset.created_at,
        });
      }
    }
    if (!favoritesOnly) {
      for (const gen of draftGenerations) {
        if (gen.series_id || gen.series_page_id) continue;
        if (trimmedSearch && !generationMatchesSearch(gen, trimmedSearch)) continue;
        entries.push({
          kind: "single_draft",
          id: `gen-draft:${gen.id}`,
          generation: gen,
          latestCreatedAt: gen.created_at,
        });
      }
    }
  }

  if (filterType === "single") {
    return entries.sort((a, b) => b.latestCreatedAt - a.latestCreatedAt);
  }

  const seenSeriesIds = new Set<string>();

  // 2. All persisted series projects with >= 1 page (including 0-image or partial series)
  for (const s of allSeries) {
    if (s.pages.length === 0) continue;
    seenSeriesIds.add(s.project.id);

    const seriesItems = itemsBySeriesId.get(s.project.id) ?? [];
    if (favoritesOnly && seriesItems.length === 0) {
      continue;
    }

    if (trimmedSearch) {
      const matchedInPages = s.pages.some((p) => pageMatchesSearch(s.project, p, trimmedSearch));
      if (seriesItems.length === 0 && !matchedInPages) {
        continue;
      }
    }

    const sortedItems = [...seriesItems].sort((a, b) => {
      const ia = a.series_page_index ?? 9999;
      const ib = b.series_page_index ?? 9999;
      if (ia !== ib) return ia - ib;
      return b.asset.created_at - a.asset.created_at;
    });

    if (stackSeries) {
      const assetMap: Record<string, GalleryItem> = {};
      for (const it of sortedItems) {
        assetMap[it.asset.id] = it;
      }

      const pages = favoritesOnly || trimmedSearch
        ? s.pages.filter((page) => galleryPageItem(page, assetMap) ||
            (!favoritesOnly && !page.asset_id && !page.history_assets.length &&
              pageMatchesSearch(s.project, page, trimmedSearch)))
        : s.pages;
      if (!pages.length && !sortedItems.length) continue;
      let coverItem: GalleryItem | null = null;
      let generatedCount = 0;
      for (const page of pages) {
        const item = galleryPageItem(page, assetMap);
        coverItem ??= item;
        if (item || (page.asset_id && page.thumb_path)) generatedCount++;
      }
      coverItem ??= sortedItems[0] ?? null;
      if (!pages.length) generatedCount = sortedItems.length;
      const latestCreatedAt = s.project.created_at;

      entries.push({
        kind: "series_stack",
        id: `series:${s.project.id}`,
        seriesId: s.project.id,
        seriesTitle: s.project.title || t("common.untitledSeries"),
        project: s.project,
        pages,
        items: sortedItems,
        assetMap,
        coverItem,
        generatedCount,
        latestCreatedAt,
        hasFavorite: sortedItems.some((i) => i.asset.is_favorite),
      });
    } else {
      for (const it of sortedItems) {
        entries.push({
          kind: "single",
          id: it.asset.id,
          item: it,
          latestCreatedAt: it.asset.created_at,
        });
      }
      if (!favoritesOnly) {
        for (const page of s.pages) {
          if (page.history_assets.length === 0 && !page.asset_id) {
            if (trimmedSearch && !pageMatchesSearch(s.project, page, trimmedSearch)) {
              continue;
            }
            entries.push({
              kind: "series_draft_page",
              id: `draft:${page.id}`,
              series: s.project,
              page,
              latestCreatedAt: page.created_at,
            });
          }
        }
      }
    }
  }

  // 3. Fallback for historical series items whose series_projects row was deleted
  for (const [seriesId, group] of itemsBySeriesId.entries()) {
    if (seenSeriesIds.has(seriesId)) continue;
    const sorted = [...group].sort((a, b) => {
      const ia = a.series_page_index ?? 9999;
      const ib = b.series_page_index ?? 9999;
      if (ia !== ib) return ia - ib;
      return b.asset.created_at - a.asset.created_at;
    });
    if (stackSeries) {
      const assetMap: Record<string, GalleryItem> = {};
      for (const it of sorted) assetMap[it.asset.id] = it;
      const latestCreatedAt = sorted.reduce(
        (max, it) => Math.max(max, it.asset.created_at),
        0,
      );
      const title = sorted[0].series_title || t("common.legacySeries");
      entries.push({
        kind: "series_stack",
        id: `series:${seriesId}`,
        seriesId,
        seriesTitle: title,
        project: {
          id: seriesId,
          title,
          topic: "",
          series_type: "xiaohongshu",
          target_count: sorted.length,
          page_count: sorted.length,
          target_lang: "zh",
          style_bible: "",
          recipe_blocks_json: "{}",
          global_refs_json: "[]",
          identity_guard_enabled: true,
          prompt_model_id: null,
          image_model_id: null,
          params_json: "{}",
          concurrency: 2,
          status: "completed",
          created_at: latestCreatedAt,
          updated_at: latestCreatedAt,
        },
        pages: [],
        items: sorted,
        assetMap,
        coverItem: sorted[0] ?? null,
        generatedCount: sorted.length,
        latestCreatedAt,
        hasFavorite: sorted.some((i) => i.asset.is_favorite),
      });
    } else {
      for (const it of sorted) {
        entries.push({
          kind: "single",
          id: it.asset.id,
          item: it,
          latestCreatedAt: it.asset.created_at,
        });
      }
    }
  }

  return entries.sort((a, b) => b.latestCreatedAt - a.latestCreatedAt);
}

export function countGalleryImages(entries: GalleryEntry[]): number {
  let count = 0;
  for (const entry of entries) {
    if (entry.kind === "single") count++;
    if (entry.kind === "series_stack") count += entry.items.length;
  }
  return count;
}

export type GalleryModalStep =
  | { kind: "single"; item: GalleryItem }
  | { kind: "stack_page"; seriesId: string; pageId: string | null; item: GalleryItem | null }
  | { kind: "series_draft_page"; pageId: string }
  | { kind: "single_draft"; generationId: string };

export function buildGalleryModalSteps(entries: GalleryEntry[]): GalleryModalStep[] {
  const steps: GalleryModalStep[] = [];
  for (const entry of entries) {
    if (entry.kind === "single") {
      steps.push({ kind: "single", item: entry.item });
    } else if (entry.kind === "series_stack") {
      if (entry.pages.length > 0) {
        for (const page of entry.pages) {
          steps.push({
            kind: "stack_page",
            seriesId: entry.seriesId,
            pageId: page.id,
            item: galleryPageItem(page, entry.assetMap),
          });
        }
      } else {
        for (const item of entry.items) {
          steps.push({
            kind: "stack_page",
            seriesId: entry.seriesId,
            pageId: null,
            item,
          });
        }
      }
    } else if (entry.kind === "series_draft_page") {
      steps.push({ kind: "series_draft_page", pageId: entry.page.id });
    } else if (entry.kind === "single_draft") {
      steps.push({ kind: "single_draft", generationId: entry.generation.id });
    }
  }
  return steps;
}

export function filterRecentGalleryItems(
  items: GalleryItem[],
  days = 3,
  now = Date.now(),
): GalleryItem[] {
  const cutoff = now - days * 24 * 60 * 60 * 1000;
  return items.filter((item) => item.asset.created_at >= cutoff);
}
