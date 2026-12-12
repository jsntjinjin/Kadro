export type ModelRole = "prompt_llm" | "image_gen";
export type ImageProtocol = "images_api" | "chat_completions";
export type EditTransport = "multipart" | "json_refs" | "chat_multimodal";
export type ReferenceRole = "subject" | "pose" | "clothes" | "style" | "general";
export type TargetLang = "en" | "zh" | "bilingual";

export interface Provider {
  id: string;
  name: string;
  preset_type: string;
  base_url: string;
  has_api_key: boolean;
  api_key_masked: string | null;
  extra_headers_json: string;
  enabled: boolean;
  created_at: number;
  updated_at: number;
}

export interface ProviderInput {
  id?: string | null;
  name: string;
  preset_type: string;
  base_url: string;
  api_key?: string | null;
  extra_headers_json: string;
  enabled: boolean;
}

export interface ModelRecord {
  id: string;
  provider_id: string;
  model_id: string;
  display_name: string;
  role: ModelRole;
  supports_vision: boolean;
  supports_edit: boolean;
  image_protocol: ImageProtocol;
  edit_transport: EditTransport;
  param_schema_json: string;
  created_at: number;
}

export interface ModelInput {
  id?: string | null;
  provider_id: string;
  model_id: string;
  display_name: string;
  role: ModelRole;
  supports_vision: boolean;
  supports_edit: boolean;
  image_protocol: ImageProtocol;
  edit_transport: EditTransport;
  param_schema_json: string;
}

export interface RemoteModelInfo {
  id: string;
  owned_by?: string | null;
}

export interface PromptTemplate {
  id: string;
  name: string;
  description: string;
  system_prompt: string;
  target_lang: TargetLang;
  is_builtin: boolean;
  sort_order: number;
  created_at: number;
}

export interface PromptTemplateInput {
  id?: string | null;
  name: string;
  description: string;
  system_prompt: string;
  target_lang: TargetLang;
  sort_order: number;
}

export type RecipeBlockType = "style" | "color" | "layout";

export interface RecipeBlockPreset {
  id: string;
  block_type: RecipeBlockType | string;
  label: string;
  prompt: string;
  swatch: string | null;
  is_builtin: boolean;
  sort_order: number;
  created_at: number;
}

export interface RecipeBlockPresetInput {
  id?: string | null;
  block_type: RecipeBlockType | string;
  label: string;
  prompt: string;
  swatch?: string | null;
  sort_order: number;
}

export type UiFontSize = "compact" | "standard" | "comfortable";
export type UiLanguage = "system" | "zh-CN" | "en";
export type ResolvedLocale = "zh-CN" | "en";

export interface AppSettings {
  default_prompt_model_id: string | null;
  default_image_model_id: string | null;
  theme: "dark" | "light";
  sfw_only: boolean;
  identity_guard_default: boolean;
  default_prompt_lang: TargetLang;
  default_concurrency: number;
  ui_font_size: UiFontSize;
  ui_language: UiLanguage;
}

export interface ReferenceImageSlot {
  id: string;
  role: ReferenceRole;
  source: "local_upload" | "vault" | "pack";
  local_path: string;
  pack_id: string | null;
  pack_item_id: string | null;
  label: string;
}

export interface RecipeBlocks {
  style_id: string | null;
  style_label: string | null;
  style_prompt: string | null;
  color_id: string | null;
  color_label: string | null;
  color_prompt: string | null;
  layout_id: string | null;
  layout_label: string | null;
  layout_prompt: string | null;
  social_size_id: string | null;
  social_size_label: string | null;
}

export interface PromptTurn {
  role: "user" | "assistant";
  content: string;
  created_at: number;
}

export interface GenerationParams {
  size: string | null;
  resolution: string | null;
  quality: string | null;
  background: string | null;
  n: number | null;
  extra_body: Record<string, unknown>;
}

export interface GenerationRequest {
  raw_prompt: string;
  refined_prompt: string;
  negative_prompt: string;
  recipe_blocks: RecipeBlocks;
  identity_guard_enabled: boolean;
  prompt_turns: PromptTurn[];
  template_id: string | null;
  prompt_model_ref: string | null;
  image_model_id: string;
  params: GenerationParams;
  reference_images: ReferenceImageSlot[];
  source_generation_id?: string | null;
}

export interface GenerationRecord {
  id: string;
  status: string;
  raw_prompt: string;
  refined_prompt: string;
  negative_prompt: string;
  recipe_blocks_json: string;
  identity_guard_enabled: boolean;
  prompt_turns_json: string;
  template_id: string | null;
  prompt_model_ref: string | null;
  image_provider_id: string | null;
  image_model_id: string;
  image_protocol: string;
  params_json: string;
  reference_images_json: string;
  error_message: string | null;
  duration_ms: number | null;
  series_id?: string | null;
  series_title?: string | null;
  series_page_index?: number | null;
  series_page_title?: string | null;
  series_page_id?: string | null;
  source_generation_id?: string | null;
  created_at: number;
}

export interface AssetRecord {
  id: string;
  generation_id: string;
  asset_type: string;
  file_path: string;
  thumb_path: string;
  width: number | null;
  height: number | null;
  mime_type: string;
  file_size: number | null;
  is_favorite: boolean;
  tags_json: string;
  poster_doc_json: string | null;
  series_page_id?: string | null;
  created_at: number;
}

export interface GalleryItem {
  asset: AssetRecord;
  generation: GenerationRecord;
  series_id: string | null;
  series_title: string | null;
  series_page_index: number | null;
  series_page_title: string | null;
}

export interface GalleryQuery {
  search?: string | null;
  favorites_only: boolean;
  limit?: number;
  offset?: number;
}

export interface PromptRefineRequest {
  stream_id: string;
  model_record_id: string;
  raw_prompt: string;
  template_id: string | null;
  target_lang: TargetLang | null;
  recipe_blocks: RecipeBlocks;
  reference_images: ReferenceImageSlot[];
  identity_guard_enabled: boolean;
}

export interface PromptPolishRequest {
  stream_id: string;
  model_record_id: string;
  current_prompt: string;
  instruction: string;
  history: PromptTurn[];
  target_lang: TargetLang | null;
}

export interface PromptStreamEvent {
  stream_id: string;
  chunk: string;
  full_text: string;
  done: boolean;
  error: string | null;
}

export interface JobStatusEvent {
  job_id: string;
  kind: "image_generation" | "prompt_stream" | "series_batch";
  status: "running" | "succeeded" | "failed" | "cancelled";
  label: string;
  generation_id: string | null;
  error: string | null;
}

export interface ActiveJobInfo {
  job_id: string;
  kind: string;
  label: string;
  started_at: number;
}

export interface QuitConfirmPromptEvent {
  timeout_ms: number;
  active_jobs: number;
}

export interface AssetPack {
  id: string;
  name: string;
  pack_type: "kadro" | "ai_pose_gallery" | "handraw_style" | "generic_folder";
  root_path: string;
  description: string;
  enabled: boolean;
  item_count: number;
  last_scanned_at: number | null;
  created_at: number;
}

export interface PackItem {
  id: string;
  pack_id: string;
  external_id: string;
  title: string;
  kind: "reference_image" | "style_block" | "color_block" | "layout_block";
  role: ReferenceRole | "face";
  category: string;
  subcategory: string;
  tags: string[];
  image_rel_path: string;
  aux_images: string[];
  prompt_snippet: string;
  meta_json: string;
  is_nsfw: boolean;
}

export interface PackQuery {
  pack_id?: string | null;
  search?: string | null;
  category?: string | null;
  role?: string | null;
  kind?: string | null;
  sfw_only: boolean;
  limit?: number;
  offset?: number;
}

export interface PackSearchResult {
  items: PackItem[];
  total: number;
}

export interface PackFacets {
  categories: string[];
  roles: string[];
  kinds: string[];
}

export type SeriesType =
  | "xiaohongshu"
  | "knowledge_card"
  | "tutorial"
  | "comic"
  | "ecommerce";

export type SeriesPageRole = "cover" | "step" | "compare" | "detail" | "summary" | "story";

export interface SeriesProject {
  id: string;
  page_count: number;
  title: string;
  topic: string;
  series_type: SeriesType | string;
  target_count: number;
  target_lang: TargetLang | string;
  style_bible: string;
  recipe_blocks_json: string;
  global_refs_json: string;
  identity_guard_enabled: boolean;
  prompt_model_id: string | null;
  image_model_id: string | null;
  params_json: string;
  concurrency: number;
  status: string;
  created_at: number;
  updated_at: number;
}

export interface SeriesProjectInput {
  id?: string | null;
  title: string;
  topic: string;
  series_type: string;
  target_count: number;
  target_lang: string;
  style_bible: string;
  recipe_blocks_json: string;
  global_refs_json: string;
  identity_guard_enabled: boolean;
  prompt_model_id: string | null;
  image_model_id: string | null;
  params_json: string;
  concurrency: number;
}

export interface SeriesPageAsset {
  asset_id: string;
  generation_id: string;
  file_path: string;
  thumb_path: string;
  width: number | null;
  height: number | null;
  is_favorite: boolean;
  created_at: number;
}

export interface SeriesPage {
  id: string;
  series_id: string;
  page_index: number;
  page_role: SeriesPageRole | string;
  title: string;
  copy_text: string;
  layout_hint: string;
  prompt: string;
  negative_prompt: string;
  page_refs_json: string;
  status: "pending" | "running" | "succeeded" | "failed" | "cancelled" | string;
  generation_id: string | null;
  asset_id: string | null;
  file_path: string | null;
  thumb_path: string | null;
  error_message: string | null;
  history_assets: SeriesPageAsset[];
  created_at: number;
  updated_at: number;
}

export interface SeriesPageInput {
  id?: string | null;
  series_id: string;
  page_index: number;
  page_role: string;
  title: string;
  copy_text: string;
  layout_hint: string;
  prompt: string;
  negative_prompt: string;
  page_refs_json: string;
}

export interface SeriesWithPages {
  project: SeriesProject;
  pages: SeriesPage[];
}

export interface SeriesPlanRequest {
  series_id: string;
  topic: string;
  series_type: string;
  target_count: number;
  target_lang: string;
  prompt_model_id: string;
  recipe_blocks: RecipeBlocks;
  global_refs: ReferenceImageSlot[];
}

export interface SeriesBatchRequest {
  series_id: string;
  page_ids?: string[] | null;
  force_all: boolean;
}

export interface SeriesPageEvent {
  series_id: string;
  page_id: string;
  status: string;
  generation_id: string | null;
  asset_id: string | null;
  file_path: string | null;
  thumb_path: string | null;
  error_message: string | null;
}

export interface SeriesDeleteSummary {
  series_id: string;
  title: string;
  page_count: number;
  asset_count: number;
  sample_thumbs: string[];
}

export interface SeriesPageDeleteSummary {
  page_id: string;
  series_id: string;
  page_index: number;
  title: string;
  asset_count: number;
  sample_thumbs: string[];
}

export interface StorageLocationInfo {
  active_dir: string;
  default_dir: string;
  configured_custom_dir: string | null;
  is_custom: boolean;
  fallback_to_default: boolean;
  fallback_reason: string | null;
}

export interface TemplateVariable {
  key: string;
  label: string;
  default_value: string;
}

export interface InspirationSampleImage {
  id: string;
  image_path: string;
  thumb_path: string;
}

export interface InspirationRefItem {
  id: string;
  image_path: string;
  thumb_path: string;
  role: ReferenceRole;
  label: string;
}

export interface InspirationTemplate {
  id: string;
  title: string;
  image_path: string;
  thumb_path: string;
  sample_images_json: string;
  reference_images_json: string;
  original_prompt: string;
  template_prompt: string;
  variables_json: string;
  negative_prompt: string;
  category: string;
  tags_json: string;
  default_ref_role: ReferenceRole;
  aspect_ratio: string;
  source_url: string;
  source_author: string;
  notes: string;
  is_favorite: boolean;
  usage_count: number;
  created_at: number;
  updated_at: number;
}

export interface InspirationTemplateInput {
  id?: string | null;
  title: string;
  image_path: string;
  thumb_path: string;
  sample_images_json?: string;
  reference_images_json: string;
  original_prompt: string;
  template_prompt: string;
  variables_json: string;
  negative_prompt: string;
  category: string;
  tags_json: string;
  default_ref_role: string;
  aspect_ratio: string;
  source_url: string;
  source_author: string;
  notes: string;
  is_favorite?: boolean | null;
}

export interface InspirationQuery {
  search?: string | null;
  category?: string | null;
  favorites_only: boolean;
  limit?: number | null;
}

export interface ArchivedRefImage {
  image_path: string;
  thumb_path: string;
}

export interface ExtractedTemplateDraft {
  title: string;
  category: string;
  tags: string[];
  template_prompt: string;
  variables: TemplateVariable[];
}
