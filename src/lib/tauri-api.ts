import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  ActiveJobInfo,
  AppSettings,
  ArchivedRefImage,
  AssetPack,
  ExtractedTemplateDraft,
  GalleryItem,
  GalleryQuery,
  GenerationRecord,
  GenerationRequest,
  InspirationQuery,
  InspirationTemplate,
  InspirationTemplateInput,
  JobStatusEvent,
  ModelInput,
  ModelRecord,
  PackFacets,
  PackQuery,
  PackSearchResult,
  PromptPolishRequest,
  PromptRefineRequest,
  PromptStreamEvent,
  PromptTemplate,
  PromptTemplateInput,
  Provider,
  ProviderInput,
  QuitConfirmPromptEvent,
  RecipeBlockPreset,
  RecipeBlockPresetInput,
  ReferenceImageSlot,
  RemoteModelInfo,
  ResolvedLocale,
  SeriesBatchRequest,
  SeriesDeleteSummary,
  SeriesPage,
  SeriesPageDeleteSummary,
  SeriesPageEvent,
  SeriesPageInput,
  SeriesPlanRequest,
  SeriesProject,
  SeriesProjectInput,
  SeriesWithPages,
  StorageLocationInfo,
} from "@/types";

export function buildStudioUrl(relPath: string, isWindowsPlatform?: boolean): string {
  const clean = relPath.replace(/^\/+/, "");
  const isWin =
    typeof isWindowsPlatform === "boolean"
      ? isWindowsPlatform
      : typeof navigator !== "undefined" && /win/i.test(navigator.userAgent);
  return isWin ? `http://studio.localhost/${clean}` : `studio://localhost/${clean}`;
}

export function vaultAssetUrl(relPath: string): string {
  return buildStudioUrl(`vault/${relPath.replace(/^\/+/, "")}`);
}

export function packThumbUrl(packId: string, itemId: string): string {
  return buildStudioUrl(`pack-thumb/${encodeURIComponent(packId)}/${encodeURIComponent(itemId)}`);
}

export function packImageUrl(packId: string, relPath: string): string {
  const encodedSegs = relPath
    .split("/")
    .map((s) => encodeURIComponent(s))
    .join("/");
  return buildStudioUrl(`pack-image/${encodeURIComponent(packId)}/${encodedSegs}`);
}

function vaultLocalPathToUrl(localPath: string): string {
  const idx = localPath.indexOf("/vault/");
  if (idx >= 0) {
    return vaultAssetUrl(localPath.slice(idx + "/vault/".length));
  }
  const winIdx = localPath.indexOf("\\vault\\");
  if (winIdx >= 0) {
    return vaultAssetUrl(localPath.slice(winIdx + "\\vault\\".length).replace(/\\/g, "/"));
  }
  return vaultAssetUrl(localPath);
}

export function referenceSlotThumbUrl(slot: ReferenceImageSlot): string {
  if (slot.source === "pack" && slot.pack_id) {
    if (slot.pack_item_id) {
      return packThumbUrl(slot.pack_id, slot.pack_item_id);
    }
    return packImageUrl(slot.pack_id, slot.local_path);
  }
  return vaultLocalPathToUrl(slot.local_path);
}

export function referenceSlotImageUrl(slot: ReferenceImageSlot): string {
  if (slot.source === "pack" && slot.pack_id) {
    if (slot.local_path) {
      return packImageUrl(slot.pack_id, slot.local_path);
    }
    if (slot.pack_item_id) {
      return packThumbUrl(slot.pack_id, slot.pack_item_id);
    }
  }
  return vaultLocalPathToUrl(slot.local_path);
}

export const api = {
  // App lifecycle
  confirmQuitApp: () => invoke<void>("confirm_quit_app"),
  syncUiLocale: (locale: ResolvedLocale) => invoke<void>("sync_ui_locale", { locale }),

  // Providers & Models
  listProviders: () => invoke<Provider[]>("list_providers"),
  saveProvider: (input: ProviderInput) => invoke<Provider>("save_provider", { input }),
  deleteProvider: (id: string) => invoke<void>("delete_provider", { id }),
  testProviderConnection: (providerId: string) =>
    invoke<number>("test_provider_connection", { providerId }),
  fetchProviderModels: (providerId: string) =>
    invoke<RemoteModelInfo[]>("fetch_provider_models", { providerId }),
  listModels: (providerId?: string) =>
    invoke<ModelRecord[]>("list_models", { providerId: providerId ?? null }),
  saveModel: (input: ModelInput) => invoke<ModelRecord>("save_model", { input }),
  deleteModel: (id: string) => invoke<void>("delete_model", { id }),

  // Settings & Templates
  getSettings: () => invoke<AppSettings>("get_settings"),
  saveSettings: (settings: AppSettings) => invoke<AppSettings>("save_settings", { settings }),
  listTemplates: () => invoke<PromptTemplate[]>("list_templates"),
  saveTemplate: (input: PromptTemplateInput) =>
    invoke<PromptTemplate>("save_template", { input }),
  deleteTemplate: (id: string) => invoke<void>("delete_template", { id }),
  listRecipeBlocks: () => invoke<RecipeBlockPreset[]>("list_recipe_blocks"),
  saveRecipeBlock: (input: RecipeBlockPresetInput) =>
    invoke<RecipeBlockPreset>("save_recipe_block", { input }),
  deleteRecipeBlock: (id: string) => invoke<void>("delete_recipe_block", { id }),

  // Prompt Studio
  startPromptRefine: (request: PromptRefineRequest) =>
    invoke<string>("start_prompt_refine", { request }),
  startPromptPolish: (request: PromptPolishRequest) =>
    invoke<string>("start_prompt_polish", { request }),
  cancelPromptStream: (streamId: string) =>
    invoke<boolean>("cancel_prompt_stream", { streamId }),
  reversePromptFromImage: (
    modelRecordId: string,
    slot: ReferenceImageSlot,
    targetLang?: string,
  ) =>
    invoke<string>("reverse_prompt_from_image", {
      modelRecordId,
      slot,
      targetLang: targetLang ?? "en",
    }),
  previewIdentityGuard: (refs: ReferenceImageSlot[]) =>
    invoke<string>("preview_identity_guard", { refs }),

  // Image Generation & Jobs
  startImageGeneration: (request: GenerationRequest) =>
    invoke<string>("start_image_generation", { request }),
  regenerateFromGeneration: (generationId: string) =>
    invoke<string>("regenerate_from_generation", { generationId }),
  cancelGenerationJob: (jobId: string) =>
    invoke<boolean>("cancel_generation_job", { jobId }),
  listActiveJobs: () => invoke<ActiveJobInfo[]>("list_active_jobs"),
  importReferenceImage: (sourcePath: string, role?: string) =>
    invoke<ReferenceImageSlot>("import_reference_image", {
      sourcePath,
      role: role ?? "general",
    }),

  // Gallery
  listGallery: (query: GalleryQuery) => invoke<GalleryItem[]>("list_gallery", { query }),
  listUngeneratedGenerations: (search?: string | null, limit?: number) =>
    invoke<GenerationRecord[]>("list_ungenerated_generations", {
      search: search ?? null,
      limit: limit ?? 200,
    }),
  getGenerationRecipe: (generationId: string) =>
    invoke<GenerationRecord>("get_generation_recipe", { generationId }),
  toggleAssetFavorite: (assetId: string) =>
    invoke<boolean>("toggle_asset_favorite", { assetId }),
  deleteAsset: (assetId: string) => invoke<void>("delete_asset", { assetId }),
  deleteGeneration: (generationId: string) =>
    invoke<void>("delete_generation", { generationId }),
  exportAsset: (assetId: string, targetPath: string) =>
    invoke<void>("export_asset", { assetId, targetPath }),
  revealAssetInFolder: (assetId: string) =>
    invoke<void>("reveal_asset_in_folder", { assetId }),
  copyAssetToClipboard: (assetId: string) =>
    invoke<void>("copy_asset_to_clipboard", { assetId }),
  getDataDirPath: () => invoke<string>("get_data_dir_path"),
  getStorageLocation: () => invoke<StorageLocationInfo>("get_storage_location"),
  setCustomDataDir: (targetDir: string, migrateExisting: boolean) =>
    invoke<StorageLocationInfo>("set_custom_data_dir", { targetDir, migrateExisting }),
  resetDataDirToDefault: (migrateBack: boolean) =>
    invoke<StorageLocationInfo>("reset_data_dir_to_default", { migrateBack }),
  openDataDir: () => invoke<void>("open_data_dir"),

  // Inspiration Templates Library
  listInspirations: (query: InspirationQuery) =>
    invoke<InspirationTemplate[]>("list_inspirations", { query }),
  saveInspiration: (input: InspirationTemplateInput) =>
    invoke<InspirationTemplate>("save_inspiration", { input }),
  deleteInspiration: (id: string) => invoke<void>("delete_inspiration", { id }),
  toggleInspirationFavorite: (id: string) =>
    invoke<boolean>("toggle_inspiration_favorite", { id }),
  incrementInspirationUsage: (id: string) =>
    invoke<number>("increment_inspiration_usage", { id }),
  importInspirationImagePath: (sourcePath: string) =>
    invoke<ArchivedRefImage>("import_inspiration_image_path", { sourcePath }),
  importInspirationImageBase64: (base64Data: string, mimeType?: string | null) =>
    invoke<ArchivedRefImage>("import_inspiration_image_base64", {
      base64Data,
      mimeType: mimeType ?? null,
    }),
  extractInspirationTemplate: (modelRecordId: string, originalPrompt: string) =>
    invoke<ExtractedTemplateDraft>("extract_inspiration_template", {
      modelRecordId,
      originalPrompt,
    }),

  // External Asset Packs
  mountAssetPack: (folderPath: string) => invoke<AssetPack>("mount_asset_pack", { folderPath }),
  rescanAssetPack: (packId: string) => invoke<AssetPack>("rescan_asset_pack", { packId }),
  unmountAssetPack: (packId: string) => invoke<void>("unmount_asset_pack", { packId }),
  listAssetPacks: () => invoke<AssetPack[]>("list_asset_packs"),
  searchPackItems: (query: PackQuery) => invoke<PackSearchResult>("search_pack_items", { query }),
  getPackFacets: (packId: string | null, sfwOnly: boolean) =>
    invoke<PackFacets>("get_pack_facets", { packId, sfwOnly }),

  // Series Planner & Batch Generation
  listSeries: () => invoke<SeriesProject[]>("list_series"),
  getSeriesWithPages: (seriesId: string) =>
    invoke<SeriesWithPages>("get_series_with_pages", { seriesId }),
  listAllSeriesWithPages: () => invoke<SeriesWithPages[]>("list_all_series_with_pages"),
  setSeriesPageActiveAsset: (pageId: string, assetId: string) =>
    invoke<SeriesPage>("set_series_page_active_asset", { pageId, assetId }),
  saveSeries: (input: SeriesProjectInput) => invoke<SeriesProject>("save_series", { input }),
  getSeriesDeleteSummary: (seriesId: string) =>
    invoke<SeriesDeleteSummary>("get_series_delete_summary", { seriesId }),
  deleteSeries: (seriesId: string) => invoke<number>("delete_series", { seriesId }),
  planSeriesWithAi: (request: SeriesPlanRequest) =>
    invoke<SeriesWithPages>("plan_series_with_ai", { request }),
  saveSeriesPage: (input: SeriesPageInput) => invoke<SeriesPage>("save_series_page", { input }),
  getSeriesPageDeleteSummary: (pageId: string) =>
    invoke<SeriesPageDeleteSummary>("get_series_page_delete_summary", { pageId }),
  deleteSeriesPage: (pageId: string) => invoke<number>("delete_series_page", { pageId }),
  reorderSeriesPages: (seriesId: string, orderedPageIds: string[]) =>
    invoke<SeriesPage[]>("reorder_series_pages", { seriesId, orderedPageIds }),
  startSeriesBatchGeneration: (request: SeriesBatchRequest) =>
    invoke<string>("start_series_batch_generation", { request }),
  cancelSeriesBatch: (jobId: string) => invoke<boolean>("cancel_series_batch", { jobId }),
  exportSeriesFolder: (seriesId: string, targetDir: string) =>
    invoke<number>("export_series_folder", { seriesId, targetDir }),

  // Events
  onPromptStream: (cb: (event: PromptStreamEvent) => void): Promise<UnlistenFn> =>
    listen<PromptStreamEvent>("prompt-stream", (e) => cb(e.payload)),
  onJobUpdated: (cb: (event: JobStatusEvent) => void): Promise<UnlistenFn> =>
    listen<JobStatusEvent>("job-updated", (e) => cb(e.payload)),
  onSeriesPageUpdated: (cb: (event: SeriesPageEvent) => void): Promise<UnlistenFn> =>
    listen<SeriesPageEvent>("series-page-updated", (e) => cb(e.payload)),
  onQuitConfirmPrompt: (cb: (event: QuitConfirmPromptEvent) => void): Promise<UnlistenFn> =>
    listen<QuitConfirmPromptEvent>("quit-confirm-prompt", (e) => cb(e.payload)),
};
