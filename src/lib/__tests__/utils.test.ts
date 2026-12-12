import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGalleryStore } from "@/stores/galleryStore";
import { usePackStore } from "@/stores/packStore";
import { parseJsonSafe, useSeriesStore } from "@/stores/seriesStore";
import { useInspirationStore } from "@/stores/inspirationStore";
import {
  api,
  buildStudioUrl,
  packImageUrl,
  packThumbUrl,
  referenceSlotImageUrl,
  referenceSlotThumbUrl,
  vaultAssetUrl,
} from "../tauri-api";
import { parseExtraBodyJson } from "../utils";
import {
  normalizeAspectRatioSize,
  PAGE_ROLE_LABELS,
  PROVIDER_PRESETS,
  SERIES_TYPE_PRESETS,
  SOCIAL_SIZE_OPTIONS,
  syncRecipeSocialSize,
} from "../presets";
import {
  buildGalleryModalSteps,
  countGalleryImages,
  filterRecentGalleryItems,
  groupGalleryEntries,
} from "../gallery-grouping";
import type {
  GalleryItem,
  GenerationRecord,
  ReferenceImageSlot,
  SeriesPage,
  SeriesWithPages,
} from "@/types";

describe("tauri-api URL builders", () => {
  it("uses studio://localhost on macOS/Linux and http://studio.localhost on Windows", () => {
    expect(buildStudioUrl("vault/assets/2026-11/a.png", false)).toBe(
      "studio://localhost/vault/assets/2026-11/a.png",
    );
    expect(buildStudioUrl("vault/assets/2026-11/a.png", true)).toBe(
      "http://studio.localhost/vault/assets/2026-11/a.png",
    );
    expect(vaultAssetUrl("/thumbs/a.webp")).toMatch(/vault\/thumbs\/a\.webp$/);
    expect(packThumbUrl("pack-1", "item/1")).toContain("pack-thumb/pack-1/item%2F1");
    expect(packImageUrl("pack-1", "img/站姿/01.png")).toContain(
      "pack-image/pack-1/img/%E7%AB%99%E5%A7%BF/01.png",
    );
  });

  it("resolves reference slot thumb and full URLs across vault and pack sources", () => {
    const macVaultRef: ReferenceImageSlot = {
      id: "r1",
      role: "subject",
      source: "vault",
      local_path: "/Users/demo/Library/Application Support/com.kadro.app/vault/refs/abc.png",
      pack_id: null,
      pack_item_id: null,
      label: "mac-ref",
    };
    expect(referenceSlotThumbUrl(macVaultRef)).toMatch(
      /^(studio:\/\/localhost|http:\/\/studio\.localhost)\/vault\/refs\/abc\.png$/,
    );
    expect(referenceSlotImageUrl(macVaultRef)).toMatch(
      /^(studio:\/\/localhost|http:\/\/studio\.localhost)\/vault\/refs\/abc\.png$/,
    );

    const winVaultRef: ReferenceImageSlot = {
      ...macVaultRef,
      local_path: "C:\\Users\\demo\\AppData\\Roaming\\Kadro\\vault\\refs\\abc.png",
    };
    expect(referenceSlotThumbUrl(winVaultRef)).toMatch(/vault\/refs\/abc\.png$/);

    const galleryAsRef: ReferenceImageSlot = {
      id: "r2",
      role: "subject",
      source: "vault",
      local_path: "assets/2026-11/out.png",
      pack_id: null,
      pack_item_id: "asset-1",
      label: "out-ref",
    };
    expect(referenceSlotThumbUrl(galleryAsRef)).toMatch(/vault\/assets\/2026-11\/out\.png$/);

    const packRef: ReferenceImageSlot = {
      id: "r3",
      role: "pose",
      source: "pack",
      local_path: "poses/01.png",
      pack_id: "pack-1",
      pack_item_id: "item-1",
      label: "pose-1",
    };
    expect(referenceSlotThumbUrl(packRef)).toContain("pack-thumb/pack-1/item-1");
    expect(referenceSlotImageUrl(packRef)).toContain("pack-image/pack-1/poses/01.png");
  });
});

describe("parseExtraBodyJson", () => {
  it("accepts empty input and valid JSON objects", () => {
    expect(parseExtraBodyJson("")).toEqual({ valid: true, value: {} });
    expect(parseExtraBodyJson('{"complexity":"high","seed":42}')).toEqual({
      valid: true,
      value: { complexity: "high", seed: 42 },
    });
  });

  it("rejects arrays and malformed JSON", () => {
    expect(parseExtraBodyJson("[1, 2]").valid).toBe(false);
    expect(parseExtraBodyJson("{bad json").valid).toBe(false);
  });
});

describe("presets", () => {
  it("includes OpenAI compatible provider presets without standalone magpie preset", () => {
    expect(PROVIDER_PRESETS.some((p) => p.id === "magpie")).toBe(false);
    const openai = PROVIDER_PRESETS.find((p) => p.id === "openai");
    expect(openai).toBeDefined();
    expect(openai?.suggestedModels.length).toBeGreaterThan(0);
  });

  it("includes series presets and page role labels", () => {
    expect(SERIES_TYPE_PRESETS.some((s) => s.id === "xiaohongshu")).toBe(true);
    expect(PAGE_ROLE_LABELS.cover).toBe("封面");
  });

  it("uses pure aspect ratios without auto or pixel dimensions in size presets", () => {
    expect(SOCIAL_SIZE_OPTIONS.every((o) => !/^\d+x\d+$/i.test(o.sizeValue))).toBe(true);
    expect(SOCIAL_SIZE_OPTIONS.some((o) => o.sizeValue === "auto" || o.id === "size-auto")).toBe(
      false,
    );
    expect(normalizeAspectRatioSize("1024x1024")).toBe("1:1");
    expect(normalizeAspectRatioSize("1536x1024")).toBe("3:2");
    expect(normalizeAspectRatioSize("1024x1536")).toBe("2:3");
    expect(normalizeAspectRatioSize(null)).toBe("3:4");
    expect(normalizeAspectRatioSize("auto")).toBe("3:4");
    expect(normalizeAspectRatioSize("3:4")).toBe("3:4");
  });

  it("syncs recipe social_size fields from aspect ratio while preserving style and color", () => {
    const base = {
      style_id: "style-film-photo",
      style_label: "胶片纪实摄影",
      style_prompt: "35mm analog film photography",
      color_id: "color-klein",
      color_label: "克莱因蓝白",
      color_prompt: "International Klein Blue",
      layout_id: null,
      layout_label: null,
      layout_prompt: null,
      social_size_id: "size-3-4",
      social_size_label: "3:4 竖版",
    };

    const wide = syncRecipeSocialSize(base, "16:9");
    expect(wide.social_size_id).toBe("size-16-9");
    expect(wide.social_size_label).toBe("16:9 横幅");
    expect(wide.style_id).toBe("style-film-photo");
    expect(wide.color_id).toBe("color-klein");

    const autoSize = syncRecipeSocialSize(wide, "auto");
    expect(autoSize.social_size_id).toBe("size-3-4");
    expect(autoSize.social_size_label).toBe("3:4 竖版");

    const nullSize = syncRecipeSocialSize(wide, null);
    expect(nullSize.social_size_id).toBe("size-3-4");
    expect(nullSize.social_size_label).toBe("3:4 竖版");

    const legacy = syncRecipeSocialSize(base, "1024x1024");
    expect(legacy.social_size_id).toBe("size-1-1");
    expect(legacy.social_size_label).toBe("1:1 方图");
  });
});

function mockGalleryItem(
  id: string,
  createdAt: number,
  seriesId: string | null = null,
  pageIndex: number | null = null,
): GalleryItem {
  return {
    asset: {
      id,
      generation_id: `gen-${id}`,
      asset_type: "image",
      file_path: `assets/${id}.png`,
      thumb_path: `thumbs/${id}.webp`,
      width: 1024,
      height: 1024,
      mime_type: "image/png",
      file_size: 100,
      is_favorite: false,
      tags_json: "[]",
      poster_doc_json: null,
      created_at: createdAt,
    },
    generation: {
      id: `gen-${id}`,
      status: "succeeded",
      raw_prompt: `prompt-${id}`,
      refined_prompt: "",
      negative_prompt: "",
      recipe_blocks_json: "{}",
      identity_guard_enabled: true,
      prompt_turns_json: "[]",
      template_id: null,
      prompt_model_ref: null,
      image_provider_id: null,
      image_model_id: "gpt-image-2",
      image_protocol: "images_api",
      params_json: "{}",
      reference_images_json: "[]",
      error_message: null,
      duration_ms: 500,
      created_at: createdAt,
    },
    series_id: seriesId,
    series_title: seriesId ? `Series-${seriesId}` : null,
    series_page_index: pageIndex,
    series_page_title: pageIndex !== null ? `Page-${pageIndex}` : null,
  };
}

function mockSeriesPage(
  id: string,
  seriesId: string,
  pageIndex: number,
  assetId: string | null = null,
): SeriesPage {
  return {
    id,
    series_id: seriesId,
    page_index: pageIndex,
    page_role: pageIndex === 0 ? "cover" : "step",
    title: `Page-${pageIndex}`,
    copy_text: "",
    layout_hint: "",
    prompt: `Prompt-${pageIndex}`,
    negative_prompt: "",
    page_refs_json: "[]",
    status: assetId ? "succeeded" : "pending",
    generation_id: assetId ? `gen-${assetId}` : null,
    asset_id: assetId,
    file_path: assetId ? `assets/${assetId}.png` : null,
    thumb_path: assetId ? `thumbs/${assetId}.webp` : null,
    error_message: null,
    history_assets: [],
    created_at: 100 + pageIndex,
    updated_at: 100 + pageIndex,
  };
}

function mockSeriesWithPages(
  id: string,
  title: string,
  pages: SeriesPage[],
  createdAt = 500,
  updatedAt = createdAt,
): SeriesWithPages {
  return {
    project: {
      id,
      title,
      topic: title,
      series_type: "xiaohongshu",
      target_count: pages.length,
      page_count: pages.length,
      target_lang: "zh",
      style_bible: "",
      recipe_blocks_json: "{}",
      global_refs_json: "[]",
      identity_guard_enabled: true,
      prompt_model_id: null,
      image_model_id: null,
      params_json: "{}",
      concurrency: 2,
      status: "draft",
      created_at: createdAt,
      updated_at: updatedAt,
    },
    pages,
  };
}

describe("series isolation", () => {
  const first = mockSeriesWithPages("one", "First", [mockSeriesPage("page", "one", 0)]);
  const second = mockSeriesWithPages("two", "Second", []);
  const series = useSeriesStore.getState;

  beforeEach(() => useSeriesStore.setState({ activeSeries: first }));
  afterEach(() => {
    vi.restoreAllMocks();
    useSeriesStore.setState(useSeriesStore.getInitialState(), true);
  });

  it("keeps the latest selection when the first response arrives last", async () => {
    let finish!: (value: SeriesWithPages) => void;
    vi.spyOn(api, "getSeriesWithPages")
      .mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce(second);
    const pending = series().selectSeries("one");
    await series().selectSeries("two");
    finish(first);
    await pending;
    expect(series().activeSeries).toEqual(second);
  });

  it("does not apply pending project or page writes to another series", async () => {
    vi.spyOn(api, "saveSeries").mockResolvedValue({ ...first.project, title: "edited" });
    vi.spyOn(api, "saveSeriesPage").mockResolvedValue(mockSeriesPage("new", "one", 1));
    const save = series().saveProjectPatch({ title: "edited" });
    const add = series().addBlankPage();
    useSeriesStore.setState({ activeSeries: second });
    await Promise.all([save, add]);
    expect(series().activeSeries).toEqual(second);
  });

  it("counts a page only once when refreshed during creation and preserves the planning target", async () => {
    const page = mockSeriesPage("new", "one", 1);
    const project = { ...first.project, target_count: 6, page_count: 2 };
    vi.spyOn(api, "saveSeriesPage").mockResolvedValue(page);
    const pending = series().addBlankPage();
    useSeriesStore.setState({ seriesList: [project], activeSeries: { project, pages: [...first.pages, page] } });
    await pending;
    expect(series().seriesList[0]).toMatchObject({ page_count: 2, target_count: 6 });
    expect(series().activeSeries?.pages).toHaveLength(2);
  });

  it("ignores a stale page deletion after switching projects", async () => {
    const remove = vi.spyOn(api, "deleteSeriesPage").mockResolvedValue(0);
    useSeriesStore.setState({ activeSeries: second });
    await series().deletePage("page");
    expect(remove).not.toHaveBeenCalled();
  });

  it("does not reselect a background project after a generation event", async () => {
    vi.spyOn(api, "getSeriesWithPages").mockResolvedValueOnce(second).mockResolvedValueOnce(first);
    const pending = series().selectSeries("two");
    series().handlePageEvent({ ...first.pages[0], page_id: "page", status: "succeeded" });
    await pending;
    expect(series().activeSeries).toEqual(second);
  });

  it("rejects null and incompatible JSON containers", () => {
    expect(parseJsonSafe("null", [])).toEqual([]);
    expect(parseJsonSafe("{}", [])).toEqual([]);
    expect(parseJsonSafe("[]", { size: "3:4" })).toEqual({ size: "3:4" });
    expect(parseJsonSafe('[null,1,{"id":"ok"}]', [])).toEqual([{ id: "ok" }]);
  });
});

describe("filtered requests", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    usePackStore.setState(usePackStore.getInitialState(), true);
    useInspirationStore.setState(useInspirationStore.getInitialState(), true);
  });

  it("rejects old pack pages and preserves repeated filters", async () => {
    const pack = usePackStore.getState;
    const search = vi.spyOn(api, "searchPackItems").mockResolvedValue({ items: [], total: 7 });
    const pending = pack().searchItems();
    pack().setSearch("new");
    await pending;
    expect(pack().total).toBe(0);
    await pack().searchItems();
    pack().setSearch("new");
    await pack().searchItems(120, true);
    expect(pack().total).toBe(7);
    expect(search).toHaveBeenCalledTimes(2);
  });

  it("keeps inspiration loading active until the latest request settles", async () => {
    const inspirations = useInspirationStore.getState;
    vi.spyOn(api, "listInspirations").mockResolvedValue([]);
    const first = inspirations().loadInspirations();
    inspirations().setSearch("new");
    const second = inspirations().loadInspirations();
    await first;
    await second;
    expect(inspirations().loading).toBe(false);
  });
});

describe("gallery store", () => {
  const item = mockGalleryItem("visible", 100);
  const gallery = useGalleryStore.getState;
  beforeEach(() => {
    vi.spyOn(api, "listGallery").mockResolvedValue([]);
    vi.spyOn(api, "listAllSeriesWithPages").mockResolvedValue([]);
    vi.spyOn(api, "listUngeneratedGenerations").mockResolvedValue([]);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    useGalleryStore.setState(useGalleryStore.getInitialState(), true);
  });

  it("never deletes sibling assets hidden by a filter", async () => {
    vi.spyOn(api, "deleteAsset").mockResolvedValue(undefined);
    vi.spyOn(api, "deleteGeneration").mockResolvedValue(undefined);
    useGalleryStore.setState({ items: [item], favoritesOnly: true });
    await gallery().deleteAsset(item.asset.id);
    expect(api.deleteAsset).toHaveBeenCalledWith(item.asset.id);
    expect(api.deleteGeneration).not.toHaveBeenCalled();
  });

  it("ignores late responses", async () => {
    let resolve!: (items: GalleryItem[]) => void;
    vi.mocked(api.listGallery).mockReturnValueOnce(new Promise((done) => { resolve = done; }));
    const slow = gallery().loadGallery();
    await gallery().loadGallery();
    resolve([item]);
    await slow;
    expect(gallery().items).toEqual([]);
    expect(gallery().loading).toBe(false);
  });

  it("keeps the last page accessible and resets the limit on search", async () => {
    const items = [item, mockGalleryItem("older", 90)];
    vi.mocked(api.listGallery).mockImplementation(async () => [...items]);
    await gallery().loadGallery(1);
    expect(gallery().items).toEqual([item]);
    expect(gallery().hasMore).toBe(true);
    await gallery().loadGallery(2);
    expect(gallery().items).toEqual(items);
    expect(gallery().hasMore).toBe(false);
    gallery().setSearch("older");
    expect(gallery().limit).toBe(useGalleryStore.getInitialState().limit);
  });
});

describe("groupGalleryEntries", () => {
  const sample: GalleryItem[] = [
    mockGalleryItem("s1-p2", 300, "s1", 1),
    mockGalleryItem("solo", 250, null, null),
    mockGalleryItem("s1-p1", 200, "s1", 0),
  ];

  const seriesMeta: SeriesWithPages[] = [
    mockSeriesWithPages(
      "s1",
      "Series-s1",
      [
        mockSeriesPage("pg1", "s1", 0, "s1-p1"),
        mockSeriesPage("pg2", "s1", 1, "s1-p2"),
      ],
      350,
      900,
    ),
    mockSeriesWithPages(
      "s2-draft",
      "纯规划待生成套图",
      [
        mockSeriesPage("pg3", "s2-draft", 0, null),
        mockSeriesPage("pg4", "s2-draft", 1, null),
      ],
      600,
      600,
    ),
  ];

  it("stacks series pages including ungenerated draft series when stackSeries is true", () => {
    const entries = groupGalleryEntries(sample, seriesMeta, true, "all");
    expect(entries).toHaveLength(3);
    expect(entries[0].kind).toBe("series_stack");
    if (entries[0].kind === "series_stack") {
      expect(entries[0].seriesId).toBe("s2-draft");
      expect(entries[0].generatedCount).toBe(0);
      expect(entries[0].pages).toHaveLength(2);
    }
    expect(entries[1].kind).toBe("series_stack");
    if (entries[1].kind === "series_stack") {
      expect(entries[1].items.map((i) => i.asset.id)).toEqual(["s1-p1", "s1-p2"]);
      expect(entries[1].coverItem?.asset.id).toBe("s1-p1");
    }
    expect(entries[2].kind).toBe("single");
  });

  it("opens the favorited older take on its original page without changing the active take", () => {
    const older = mockGalleryItem("old", 120, "s1", 1);
    older.asset.is_favorite = true;
    const series = structuredClone(seriesMeta[0]);
    series.pages[1].history_assets = [sample[0], older].map(({ asset, generation }) => ({
      ...asset, asset_id: asset.id, generation_id: generation.id,
    }));
    const entries = groupGalleryEntries([older], [series], true, "all", "", true);
    expect(entries).toMatchObject([{
      coverItem: older, generatedCount: 1, pages: [{ page_index: 1, asset_id: "s1-p2" }],
    }]);
    expect(buildGalleryModalSteps(entries)).toEqual([
      { kind: "stack_page", seriesId: "s1", pageId: "pg2", item: older },
    ]);
    expect(groupGalleryEntries([], [series], true, "all", "", true)).toEqual([]);
  });

  it("keeps only matching real drafts when search returns no images", () => {
    const entries = groupGalleryEntries([], seriesMeta, true, "all", "Prompt-1");
    expect(buildGalleryModalSteps(entries)).toEqual([
      { kind: "stack_page", seriesId: "s2-draft", pageId: "pg4", item: null },
    ]);
  });

  it("keeps series ordered by creation time descending even when an older series has newer updates", () => {
    const newerImageForOlderSeries: GalleryItem[] = [
      mockGalleryItem("s1-p1", 9999, "s1", 0),
    ];
    const entries = groupGalleryEntries(newerImageForOlderSeries, seriesMeta, true, "series");
    expect(entries.map((e) => e.id)).toEqual(["series:s2-draft", "series:s1"]);
  });

  it("expands all images and ungenerated draft pages and supports filtering", () => {
    expect(groupGalleryEntries(sample, seriesMeta, false, "all")).toHaveLength(5);
    expect(groupGalleryEntries(sample, seriesMeta, true, "single")).toHaveLength(1);
    expect(groupGalleryEntries(sample, seriesMeta, false, "series")).toHaveLength(4);
  });

  it("counts filtered images without drafts in both gallery layouts", () => {
    for (const stacked of [true, false]) {
      expect(countGalleryImages(groupGalleryEntries(sample, seriesMeta, stacked, "all"))).toBe(3);
      expect(countGalleryImages(groupGalleryEntries(sample, seriesMeta, stacked, "single"))).toBe(1);
      expect(countGalleryImages(groupGalleryEntries(sample, seriesMeta, stacked, "series"))).toBe(2);
    }
  });

  it("keeps multiple takes of the same page inside the series stack with newest page 0 as cover", () => {
    const withTakes: GalleryItem[] = [
      mockGalleryItem("s1-p1-old", 100, "s1", 0),
      mockGalleryItem("s1-p1-new", 400, "s1", 0),
      mockGalleryItem("s1-p2", 200, "s1", 1),
    ];
    const entries = groupGalleryEntries(withTakes, [], true, "all");
    expect(entries).toHaveLength(1);
    if (entries[0].kind === "series_stack") {
      expect(entries[0].items.map((i) => i.asset.id)).toEqual([
        "s1-p1-new",
        "s1-p1-old",
        "s1-p2",
      ]);
      expect(entries[0].coverItem?.asset.id).toBe("s1-p1-new");
    }
  });

  it("includes ungenerated standalone draft generations in all and single filters and filters by search", () => {
    const draftGen: GenerationRecord = {
      id: "gen-draft-1",
      status: "succeeded",
      raw_prompt: "neon cyber cafe rain",
      refined_prompt: "cinematic neon cafe in rain",
      negative_prompt: "",
      recipe_blocks_json: "{}",
      identity_guard_enabled: true,
      prompt_turns_json: "[]",
      template_id: null,
      prompt_model_ref: null,
      image_provider_id: null,
      image_model_id: "gpt-image-2",
      image_protocol: "images_api",
      params_json: "{}",
      reference_images_json: "[]",
      error_message: null,
      duration_ms: 400,
      series_id: null,
      series_title: null,
      series_page_index: null,
      series_page_title: null,
      series_page_id: null,
      created_at: 700,
    };

    const allEntries = groupGalleryEntries(sample, seriesMeta, true, "all", "", false, [draftGen]);
    expect(allEntries[0].kind).toBe("single_draft");

    const singleEntries = groupGalleryEntries(
      sample,
      seriesMeta,
      true,
      "single",
      "cyber",
      false,
      [draftGen],
    );
    expect(singleEntries).toHaveLength(1);
    expect(singleEntries[0].kind).toBe("single_draft");

    expect(
      groupGalleryEntries(sample, seriesMeta, true, "series", "", false, [draftGen]).some(
        (e) => e.kind === "single_draft",
      ),
    ).toBe(false);

    expect(
      groupGalleryEntries(sample, seriesMeta, true, "all", "", true, [draftGen]).some(
        (e) => e.kind === "single_draft",
      ),
    ).toBe(false);
  });

  it("builds seamless continuous modal navigation steps across singles, stacks, and expanded items", () => {
    const stackedEntries = groupGalleryEntries(sample, seriesMeta, true, "all");
    const stackedSteps = buildGalleryModalSteps(stackedEntries);
    expect(
      stackedSteps.map((s) =>
        s.kind === "single"
          ? `single:${s.item.asset.id}`
          : s.kind === "stack_page"
            ? `stack:${s.seriesId}:${s.pageId}:${s.item?.asset.id ?? "draft"}`
            : s.kind,
      ),
    ).toEqual([
      "stack:s2-draft:pg3:draft",
      "stack:s2-draft:pg4:draft",
      "stack:s1:pg1:s1-p1",
      "stack:s1:pg2:s1-p2",
      "single:solo",
    ]);

    const expandedEntries = groupGalleryEntries(sample, seriesMeta, false, "all");
    const expandedSteps = buildGalleryModalSteps(expandedEntries);
    expect(expandedSteps).toHaveLength(5);
    expect(expandedSteps.map((s) => s.kind)).toEqual([
      "single",
      "single",
      "single",
      "series_draft_page",
      "series_draft_page",
    ]);
  });

  it("filters recent items strictly to the last 3 days without a 24-item cap", () => {
    const now = 10 * 24 * 60 * 60 * 1000;
    const withinThreeDays = Array.from({ length: 30 }, (_, idx) =>
      mockGalleryItem(`recent-${idx}`, now - idx * 60 * 60 * 1000, null, null),
    );
    const oldItem = mockGalleryItem("old-item", now - 3 * 24 * 60 * 60 * 1000 - 1, null, null);
    const filtered = filterRecentGalleryItems([...withinThreeDays, oldItem], 3, now);
    expect(filtered).toHaveLength(30);
    expect(filtered.some((i) => i.asset.id === "old-item")).toBe(false);
  });
});

import {
  extractTemplateVariables,
  parseInspirationRefsJson,
  parseInspirationSamplesJson,
  renderTemplatePrompt,
} from "../inspiration-template";

describe("inspiration template variables", () => {
  it("ignores inherited properties when rendering template variables", () => {
    expect(renderTemplatePrompt("{{constructor}} {{__proto__}}", {}, [
      { key: "constructor", label: "角色", default_value: "画师" },
    ])).toBe("画师 {{__proto__}}");
  });

  it("extracts deduplicated Chinese and English variables and preserves existing labels", () => {
    const vars = extractTemplateVariables(
      "Editorial photo of {{subject}} holding {{ 道具 }} beside {{subject}} in {{scene}}",
      [{ key: "subject", label: "人物主体", default_value: "a cyber cat" }],
    );
    expect(vars).toEqual([
      { key: "subject", label: "人物主体", default_value: "a cyber cat" },
      { key: "道具", label: "道具", default_value: "" },
      { key: "scene", label: "scene", default_value: "" },
    ]);
  });

  it("renders overrides, falls back to default_value, and keeps empty placeholders", () => {
    const vars = [
      { key: "subject", label: "主体", default_value: "white cat" },
      { key: "scene", label: "场景", default_value: "Tokyo alley" },
      { key: "mood", label: "氛围", default_value: "" },
    ];
    const rendered = renderTemplatePrompt(
      "Photo of {{subject}} in {{ scene }}, {{mood}}",
      { subject: "golden retriever" },
      vars,
    );
    expect(rendered).toBe("Photo of golden retriever in Tokyo alley, {{mood}}");
  });

  it("parses and normalizes template reference images JSON", () => {
    const refs = parseInspirationRefsJson(
      JSON.stringify([
        { id: "1", image_path: "refs/a.png", thumb_path: "", role: "pose", label: "站姿" },
        { id: "", image_path: "refs/b.png", role: "invalid_role", label: "" },
        { id: "3", image_path: "   ", role: "style" },
      ]),
    );
    expect(refs).toEqual([
      { id: "1", image_path: "refs/a.png", thumb_path: "refs/a.png", role: "pose", label: "站姿" },
      { id: "ref-1", image_path: "refs/b.png", thumb_path: "refs/b.png", role: "style", label: "参考图" },
    ]);
  });

  it("parses and deduplicates multiple sample images and falls back to legacy cover image", () => {
    const multi = parseInspirationSamplesJson(
      JSON.stringify([
        { id: "s1", image_path: "refs/1.png", thumb_path: "thumbs/refs/1.webp" },
        { id: "s1-dup", image_path: "refs/1.png", thumb_path: "thumbs/refs/1.webp" },
        { image_path: "refs/2.png" },
        { image_path: "" },
      ]),
      "refs/fallback.png",
      "thumbs/refs/fallback.webp",
    );
    expect(multi).toEqual([
      { id: "s1", image_path: "refs/1.png", thumb_path: "thumbs/refs/1.webp" },
      { id: "sample-2", image_path: "refs/2.png", thumb_path: "refs/2.png" },
    ]);

    const legacy = parseInspirationSamplesJson("[]", "refs/legacy.png", "thumbs/refs/legacy.webp");
    expect(legacy).toEqual([
      { id: "cover", image_path: "refs/legacy.png", thumb_path: "thumbs/refs/legacy.webp" },
    ]);

    expect(parseInspirationSamplesJson("[]", "", "")).toEqual([]);
  });
});

import {
  aspectRatioToWeight,
  computeColumnCount,
  dimensionsToWeight,
  distributeMasonryColumns,
} from "../masonry";

describe("masonry layout helpers", () => {
  it("computes responsive column count within min/max bounds", () => {
    expect(computeColumnCount(0, 210, 12, 6, 1)).toBe(1);
    expect(computeColumnCount(400, 210, 12, 6, 1)).toBe(1);
    expect(computeColumnCount(450, 210, 12, 6, 1)).toBe(2);
    expect(computeColumnCount(1600, 210, 12, 5, 1)).toBe(5);
    expect(computeColumnCount(300, 145, 10, 6, 2)).toBe(2);
  });

  it("distributes items by shortest estimated height and by row-order", () => {
    const shortest = distributeMasonryColumns(
      [
        { id: "tall", w: 2 },
        { id: "short1", w: 0.6 },
        { id: "short2", w: 0.6 },
      ],
      2,
      {
        strategy: "shortest",
        getWeight: (it) => it.w,
      },
    );
    expect(shortest[0].map((e) => e.item.id)).toEqual(["tall"]);
    expect(shortest[1].map((e) => e.item.id)).toEqual(["short1", "short2"]);

    const rowOrder = distributeMasonryColumns(["p1", "p2", "p3", "p4"], 3, {
      strategy: "row-order",
    });
    expect(rowOrder[0].map((e) => e.item)).toEqual(["p1", "p4"]);
    expect(rowOrder[1].map((e) => e.item)).toEqual(["p2"]);
    expect(rowOrder[2].map((e) => e.item)).toEqual(["p3"]);
  });

  it("derives clamped weights from dimensions and aspect ratios", () => {
    expect(dimensionsToWeight(300, 400)).toBeCloseTo(4 / 3, 4);
    expect(dimensionsToWeight(100, 500)).toBe(2.0);
    expect(dimensionsToWeight(500, 100)).toBe(0.45);
    expect(aspectRatioToWeight("3:4")).toBeCloseTo(4 / 3, 4);
    expect(aspectRatioToWeight("16:9")).toBeCloseTo(9 / 16, 4);
    expect(aspectRatioToWeight("auto", 1.1)).toBe(1.1);
  });
});

import { useStudioStore } from "@/stores/studioStore";

describe("studioStore.applyInspirationToStudio", () => {
  it("clears all stale workspace prompt, blocks, history, params, and refs when promptMode and refMode are replace", () => {
    useStudioStore.setState({
      rawPrompt: "old raw",
      refinedPrompt: "old refined",
      negativePrompt: "old negative",
      promptModelId: "pm-keep",
      imageModelId: "im-keep",
      targetLang: "zh",
      size: "16:9",
      resolution: "2K",
      quality: "high",
      background: "transparent",
      n: 3,
      extraBodyText: '{"seed":42}',
      revisions: [{ id: "rev-1", label: "v1", text: "old rev", createdAt: 1 }],
      polishTurns: [{ role: "user", content: "make it brighter", created_at: 1 }],
      polishDrawerOpen: true,
      recipeBlocks: {
        style_id: "style-old",
        style_label: "旧画风",
        style_prompt: "old style",
        color_id: "color-old",
        color_label: "旧配色",
        color_prompt: "old color",
        layout_id: "layout-old",
        layout_label: "旧构图",
        layout_prompt: "old layout",
        social_size_id: "size-16-9",
        social_size_label: "16:9 横幅",
      },
      referenceImages: [
        {
          id: "old-1",
          role: "style",
          source: "vault",
          local_path: "refs/old.png",
          pack_id: null,
          pack_item_id: null,
          label: "old",
        },
      ],
    });

    useStudioStore.getState().applyInspirationToStudio({
      prompt: "new prompt",
      promptTarget: "raw",
      promptMode: "replace",
      refImages: [],
      refMode: "replace",
      aspectRatio: "3:4",
    });

    const next = useStudioStore.getState();
    expect(next.rawPrompt).toBe("new prompt");
    expect(next.refinedPrompt).toBe("");
    expect(next.negativePrompt).toBe("");
    expect(next.referenceImages).toEqual([]);
    expect(next.revisions).toEqual([]);
    expect(next.polishTurns).toEqual([]);
    expect(next.polishDrawerOpen).toBe(false);
    expect(next.resolution).toBe("auto");
    expect(next.quality).toBe("auto");
    expect(next.background).toBe("auto");
    expect(next.n).toBe(1);
    expect(next.extraBodyText).toBe("{}");
    expect(next.size).toBe("3:4");
    expect(next.recipeBlocks.style_id).toBeNull();
    expect(next.recipeBlocks.social_size_id).toBe("size-3-4");
    expect(next.promptModelId).toBe("pm-keep");
    expect(next.imageModelId).toBe("im-keep");
    expect(next.targetLang).toBe("zh");
  });

  it("preserves existing fields when promptMode is append and appends/dedupes refs", () => {
    useStudioStore.setState({
      rawPrompt: "base prompt",
      refinedPrompt: "keep refined",
      quality: "hd",
      referenceImages: [
        {
          id: "existing-1",
          role: "subject",
          source: "vault",
          local_path: "refs/a.png",
          pack_id: null,
          pack_item_id: null,
          label: "A",
        },
      ],
    });

    useStudioStore.getState().applyInspirationToStudio({
      prompt: "extra detail",
      promptTarget: "raw",
      promptMode: "append",
      refImages: [
        { imagePath: "refs/a.png", label: "A-dup", role: "subject" },
        { imagePath: "refs/b.png", label: "B", role: "pose" },
      ],
      refMode: "append",
    });

    expect(useStudioStore.getState().rawPrompt).toBe("base prompt\nextra detail");
    expect(useStudioStore.getState().refinedPrompt).toBe("keep refined");
    expect(useStudioStore.getState().quality).toBe("hd");
    expect(useStudioStore.getState().referenceImages.map((r) => r.local_path)).toEqual([
      "refs/a.png",
      "refs/b.png",
    ]);

    useStudioStore.getState().applyInspirationToStudio({
      prompt: "keep refs",
      refImages: [{ imagePath: "refs/c.png", label: "C", role: "style" }],
      refMode: "keep",
    });

    expect(useStudioStore.getState().referenceImages.map((r) => r.local_path)).toEqual([
      "refs/a.png",
      "refs/b.png",
    ]);
  });
});

import { useSettingsStore } from "@/stores/settingsStore";

describe("studioStore.syncDefaultModels", () => {
  it("waits for settings bootstrap before locking targetLang and respects manual override", () => {
    useSettingsStore.setState((s) => ({
      initialized: false,
      models: [],
      settings: { ...s.settings, default_prompt_lang: "en" },
    }));
    useStudioStore.setState({
      targetLang: "en",
      targetLangInitialized: false,
      promptModelId: "",
      imageModelId: "",
    });

    // Before bootstrap completes, targetLangInitialized must stay false
    useStudioStore.getState().syncDefaultModels();
    expect(useStudioStore.getState().targetLangInitialized).toBe(false);

    // Once bootstrap finishes with persisted default_prompt_lang = "zh", sync initializes it
    useSettingsStore.setState((s) => ({
      initialized: true,
      settings: { ...s.settings, default_prompt_lang: "zh" },
    }));
    useStudioStore.getState().syncDefaultModels();
    expect(useStudioStore.getState().targetLang).toBe("zh");
    expect(useStudioStore.getState().targetLangInitialized).toBe(true);

    // Manual selection later must not be overwritten by syncDefaultModels
    useStudioStore.getState().setTargetLang("bilingual");
    useStudioStore.getState().syncDefaultModels();
    expect(useStudioStore.getState().targetLang).toBe("bilingual");
  });

  it("resetStudio restores every Studio field and setting back to defaults", () => {
    useSettingsStore.setState((s) => ({
      initialized: true,
      models: [
        {
          id: "pm-def",
          provider_id: "p1",
          model_id: "gpt-4o",
          display_name: "GPT-4o",
          role: "prompt_llm",
          supports_vision: true,
          supports_edit: false,
          image_protocol: "images_api",
          edit_transport: "multipart",
          param_schema_json: "{}",
          created_at: 1,
        },
        {
          id: "im-def",
          provider_id: "p1",
          model_id: "gpt-image-1",
          display_name: "GPT Image 1",
          role: "image_gen",
          supports_vision: false,
          supports_edit: true,
          image_protocol: "images_api",
          edit_transport: "multipart",
          param_schema_json: "{}",
          created_at: 1,
        },
      ],
      settings: {
        ...s.settings,
        default_prompt_model_id: "pm-def",
        default_image_model_id: "im-def",
        default_prompt_lang: "zh",
        identity_guard_default: false,
      },
    }));

    useStudioStore.setState({
      rawPrompt: "rainy neon alley",
      refinedPrompt: "a cinematic rainy neon alley",
      negativePrompt: "blurry",
      templateId: "tpl-custom",
      targetLang: "en",
      promptModelId: "pm-other",
      imageModelId: "im-other",
      size: "16:9",
      resolution: "4K",
      quality: "high",
      background: "transparent",
      n: 4,
      extraBodyText: '{"seed":7}',
      identityGuardEnabled: true,
      streamingText: "partial...",
      polishDrawerOpen: true,
      packDrawerOpen: true,
      revisions: [{ id: "r1", label: "v1", text: "abc", createdAt: 1 }],
      polishTurns: [{ role: "user", content: "hi", created_at: 1 }],
      recipeBlocks: {
        style_id: "s1",
        style_label: "风格",
        style_prompt: "style",
        color_id: "c1",
        color_label: "配色",
        color_prompt: "color",
        layout_id: "l1",
        layout_label: "版式",
        layout_prompt: "layout",
        social_size_id: "size-16-9",
        social_size_label: "16:9 横幅",
      },
    });

    useStudioStore.getState().resetStudio();

    const next = useStudioStore.getState();
    expect(next.rawPrompt).toBe("");
    expect(next.refinedPrompt).toBe("");
    expect(next.negativePrompt).toBe("");
    expect(next.templateId).toBe("tpl-general");
    expect(next.targetLang).toBe("zh");
    expect(next.promptModelId).toBe("pm-def");
    expect(next.imageModelId).toBe("im-def");
    expect(next.size).toBe("3:4");
    expect(next.resolution).toBe("auto");
    expect(next.quality).toBe("auto");
    expect(next.background).toBe("auto");
    expect(next.n).toBe(1);
    expect(next.extraBodyText).toBe("{}");
    expect(next.identityGuardEnabled).toBe(false);
    expect(next.revisions).toEqual([]);
    expect(next.polishTurns).toEqual([]);
    expect(next.streamingText).toBe("");
    expect(next.polishDrawerOpen).toBe(false);
    expect(next.packDrawerOpen).toBe(false);
    expect(next.recipeBlocks).toEqual({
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
    });
  });

  it("restores completed turns on interruption and ignores late stream updates", async () => {
    const cancel = vi.spyOn(api, "cancelPromptStream").mockResolvedValue(true);
    const previous = { refinedPrompt: "blue umbrella", polishTurns: [
      { role: "user" as const, content: "blue", created_at: 1 },
      { role: "assistant" as const, content: "blue umbrella", created_at: 2 },
    ] };
    for (const reason of ["cancel", "timeout", "empty"]) {
      useStudioStore.setState({
        activeStreamId: reason, activeStreamMode: "polish", streamBackup: previous,
        polishTurns: [...previous.polishTurns, { role: "user", content: "add fog", created_at: 3 }],
      });
      const studio = useStudioStore.getState();
      studio.handleStreamEvent(reason, "partial", false, null);
      if (reason === "cancel") await studio.cancelStream();
      else studio.handleStreamEvent(reason, "", true, reason === "timeout" ? reason : null);
      studio.handleStreamEvent(reason, "late", true, null);
      expect(useStudioStore.getState()).toMatchObject({
        ...previous, activeStreamId: null, streamingText: "", streamBackup: null,
      });
    }
    expect(cancel).toHaveBeenCalledWith("cancel");
    cancel.mockRestore();
  });

  it("tracks streamingText and appends assistant reply to polishTurns after refine", () => {
    useStudioStore.setState({
      activeStreamId: "stream-1",
      activeStreamMode: "refine",
      streamingText: "",
      refinedPrompt: "",
      polishTurns: [{ role: "user", content: "coffee shop morning", created_at: 100 }],
      revisions: [],
    });

    useStudioStore.getState().handleStreamEvent("stream-1", "Warm sunlit ", false, null);
    expect(useStudioStore.getState().streamingText).toBe("Warm sunlit ");
    expect(useStudioStore.getState().refinedPrompt).toBe("Warm sunlit ");

    useStudioStore
      .getState()
      .handleStreamEvent("stream-1", "Warm sunlit espresso bar", true, null);

    const finished = useStudioStore.getState();
    expect(finished.activeStreamId).toBeNull();
    expect(finished.streamingText).toBe("");
    expect(finished.refinedPrompt).toBe("Warm sunlit espresso bar");
    expect(finished.polishTurns).toHaveLength(2);
    expect(finished.polishTurns[1].role).toBe("assistant");
    expect(finished.polishTurns[1].content).toBe("Warm sunlit espresso bar");

    // Error cleans dangling trailing user turn so alternation remains valid
    useStudioStore.setState({
      activeStreamId: "stream-2",
      activeStreamMode: "polish",
      streamingText: "",
      polishTurns: [
        ...finished.polishTurns,
        { role: "user", content: "make it darker", created_at: 200 },
      ],
    });
    useStudioStore.getState().handleStreamEvent("stream-2", "", true, "timeout");
    expect(useStudioStore.getState().polishTurns).toHaveLength(2);
    expect(useStudioStore.getState().polishTurns[1].role).toBe("assistant");
  });

  it("tracks sourceGenerationId and resets turns and revisions to a clean slate on remixFromGeneration", () => {
    const makeTurns = (count: number) =>
      Array.from({ length: count }, (_, idx) => [
        { role: "user" as const, content: `user-${idx + 1}`, created_at: idx * 2 + 1 },
        { role: "assistant" as const, content: `ai-prompt-${idx + 1}`, created_at: idx * 2 + 2 },
      ]).flat();

    // Seed existing revisions and turns before remixing
    useStudioStore.setState({
      revisions: [{ id: "stale", label: "stale", text: "stale text", createdAt: 1 }],
      polishTurns: makeTurns(2),
    });

    const genA = mockGalleryItem("a", 1000).generation;
    genA.raw_prompt = "sunlit cat cafe";
    genA.refined_prompt = "golden sunlit cat cafe interior";
    genA.prompt_turns_json = JSON.stringify(makeTurns(3));
    useStudioStore.getState().remixFromGeneration(genA);

    const afterA = useStudioStore.getState();
    expect(afterA.sourceGenerationId).toBe(genA.id);
    expect(afterA.sourceGenerationLabel).toBe("sunlit cat cafe");
    expect(afterA.rawPrompt).toBe("sunlit cat cafe");
    expect(afterA.refinedPrompt).toBe("golden sunlit cat cafe interior");
    expect(afterA.polishTurns).toEqual([]);
    expect(afterA.revisions).toEqual([]);

    // User can manually unlink remix lineage while keeping the prompt/recipe
    useStudioStore.getState().clearSourceGeneration();
    expect(useStudioStore.getState().sourceGenerationId).toBeNull();
    expect(useStudioStore.getState().sourceGenerationLabel).toBeNull();
    expect(useStudioStore.getState().refinedPrompt).toBe("golden sunlit cat cafe interior");

    // Re-remix then verify applyInspirationToStudio(replace) and resetStudio clear source lineage
    useStudioStore.getState().remixFromGeneration(genA);
    expect(useStudioStore.getState().sourceGenerationId).toBe(genA.id);
    useStudioStore.getState().applyInspirationToStudio({
      prompt: "fresh template",
      promptMode: "replace",
    });
    expect(useStudioStore.getState().sourceGenerationId).toBeNull();

    useStudioStore.getState().remixFromGeneration(genA);
    expect(useStudioStore.getState().sourceGenerationId).toBe(genA.id);
    useStudioStore.getState().resetStudio();
    expect(useStudioStore.getState().sourceGenerationId).toBeNull();
    expect(useStudioStore.getState().sourceGenerationLabel).toBeNull();
  });
});

import {
  getPackSpecJsonExample,
  getPackSpecMarkdown,
  PACK_SPEC_JSON_EXAMPLE,
  PACK_SPEC_MARKDOWN,
  parseMarkdownBlocks,
} from "@/lib/packSpec";
import {
  getLocale,
  resolveLocale,
  setUiLanguage,
  subscribeLocale,
  t,
  tForLocale,
} from "@/i18n";
import {
  canonicalizeInspirationCategory,
  localizeInspirationCategory,
  localizeRecipeBlockLabel,
  localizeTemplate,
} from "@/i18n/domainHelpers";
import { formatAppError, localizeJobLabel } from "@/i18n/errorTranslator";
import { en } from "@/i18n/locales/en";
import { zhCN, type TranslationKey } from "@/i18n/locales/zh-CN";
import type { PromptTemplate } from "@/types";

describe("packSpec", () => {
  it("loads EXTERNAL_PACK_SPEC.md with a valid JSON manifest example and unique item IDs", () => {
    expect(PACK_SPEC_MARKDOWN).toContain("kadro-pack.json");
    expect(PACK_SPEC_MARKDOWN.toLowerCase()).not.toContain("ai-pose-gallery");

    const parsed = JSON.parse(PACK_SPEC_JSON_EXAMPLE) as {
      items: Array<{ id: string; title: string }>;
    };
    expect(Array.isArray(parsed.items)).toBe(true);
    expect(parsed.items.length).toBeGreaterThanOrEqual(4);
    const ids = parsed.items.map((it) => it.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("parses headings, tables, lists, and fenced code blocks from the spec markdown", () => {
    const blocks = parseMarkdownBlocks(PACK_SPEC_MARKDOWN);
    expect(blocks.some((b) => b.type === "heading" && b.level === 1)).toBe(true);
    expect(blocks.some((b) => b.type === "table" && b.headers.length >= 3)).toBe(true);
    expect(blocks.some((b) => b.type === "code" && b.lang === "json")).toBe(true);
    expect(blocks.some((b) => b.type === "code" && b.lang === "python")).toBe(true);
    expect(blocks.some((b) => b.type === "list")).toBe(true);
  });
});

describe("i18n & localization", () => {
  afterEach(() => {
    setUiLanguage("system");
  });

  it("keeps zh-CN and en dictionaries in strict key parity with non-empty strings", () => {
    const zhKeys = Object.keys(zhCN).sort();
    const enKeys = Object.keys(en).sort();
    expect(enKeys).toEqual(zhKeys);

    for (const key of zhKeys as TranslationKey[]) {
      expect(zhCN[key].trim().length).toBeGreaterThan(0);
      expect(en[key].trim().length).toBeGreaterThan(0);
    }
  });

  it("resolves locales, notifies subscribers, and interpolates placeholders", () => {
    expect(resolveLocale("en")).toBe("en");
    expect(resolveLocale("zh-CN")).toBe("zh-CN");
    expect(tForLocale("en", "nav.studio")).toBe("Studio");
    expect(tForLocale("zh-CN", "nav.studio")).toBe("创作台");
    expect(
      tForLocale("en", "inspirations.card.usedCount", { count: 4 }),
    ).toBe("Used 4x");

    let calls = 0;
    const unsub = subscribeLocale(() => {
      calls += 1;
    });
    const next = setUiLanguage("en");
    expect(next).toBe("en");
    expect(getLocale()).toBe("en");
    expect(t("nav.settings")).toBe("Settings");

    setUiLanguage("zh-CN");
    expect(getLocale()).toBe("zh-CN");
    expect(t("nav.settings")).toBe("设置");
    expect(calls).toBeGreaterThanOrEqual(2);
    unsub();
  });

  it("translates backend AppError strings and job labels in English while preserving Chinese", () => {
    const structured = { code: "validation", message: "参数校验失败: 提示词不能为空" };
    expect(formatAppError(structured, "en")).toBe(
      "Validation failed: Prompt cannot be empty",
    );
    expect(formatAppError(structured, "zh-CN")).toBe("参数校验失败: 提示词不能为空");

    expect(formatAppError("未找到目标资源: 模型不存在: gpt-image", "en")).toBe(
      "Not found: Model not found: gpt-image",
    );

    expect(localizeJobLabel("完善 Prompt 中", "en")).toBe("Refining prompt...");
    expect(localizeJobLabel("生成: Sunset poster", "en")).toBe(
      "Generating: Sunset poster",
    );
    expect(localizeJobLabel("生成: 日落海报", "zh-CN")).toBe("生成: 日落海报");
  });

  it("localizes untouched built-in templates and recipe blocks while preserving user edits", () => {
    const builtin: PromptTemplate = {
      id: "tpl-general",
      name: "通用视觉增强",
      description: "自动补全主体细节、材质纹理、光影氛围与构图层次，适合各类日常创作。",
      system_prompt: "sys",
      target_lang: "en",
      is_builtin: true,
      sort_order: 0,
      created_at: 0,
    };
    expect(localizeTemplate(builtin, "en").name).toBe("General Visual Enhancement");
    expect(localizeTemplate(builtin, "zh-CN").name).toBe("通用视觉增强");

    const customized: PromptTemplate = { ...builtin, name: "我的自定义名称" };
    expect(localizeTemplate(customized, "en").name).toBe("我的自定义名称");

    expect(
      localizeRecipeBlockLabel("style-editorial-ink", "编辑部钢笔淡彩", "en"),
    ).toBe("Editorial Ink & Wash");
    expect(
      localizeRecipeBlockLabel("style-editorial-ink", "Custom Style Label", "en"),
    ).toBe("Custom Style Label");

    expect(localizeInspirationCategory("通用", "en")).toBe("General");
    expect(canonicalizeInspirationCategory("General")).toBe("通用");
    expect(localizeInspirationCategory("Custom Tag", "en")).toBe("Custom Tag");
  });

  it("serves localized English External Pack Markdown spec and valid JSON example", () => {
    const mdEn = getPackSpecMarkdown("en");
    const jsonEn = getPackSpecJsonExample("en");
    expect(mdEn).toContain("kadro-pack.json");
    expect(mdEn).toContain("Kadro External Asset Pack");

    const parsed = JSON.parse(jsonEn) as {
      name: string;
      items: Array<{ id: string; title: string }>;
    };
    expect(parsed.name.length).toBeGreaterThan(0);
    expect(parsed.items.length).toBeGreaterThanOrEqual(4);
    const ids = parsed.items.map((it) => it.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
