use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Provider {
    pub id: String,
    pub name: String,
    pub preset_type: String,
    pub base_url: String,
    pub has_api_key: bool,
    pub api_key_masked: Option<String>,
    pub extra_headers_json: String,
    pub enabled: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderInput {
    pub id: Option<String>,
    pub name: String,
    pub preset_type: String,
    pub base_url: String,
    /// None = keep existing key when updating; Some("") = clear key; Some(val) = set new key
    pub api_key: Option<String>,
    pub extra_headers_json: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelRecord {
    pub id: String,
    pub provider_id: String,
    pub model_id: String,
    pub display_name: String,
    pub role: String, // "prompt_llm" | "image_gen"
    pub supports_vision: bool,
    pub supports_edit: bool,
    pub image_protocol: String, // "images_api" | "chat_completions"
    pub edit_transport: String, // "multipart" | "json_refs" | "chat_multimodal"
    pub param_schema_json: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelInput {
    pub id: Option<String>,
    pub provider_id: String,
    pub model_id: String,
    pub display_name: String,
    pub role: String,
    pub supports_vision: bool,
    pub supports_edit: bool,
    pub image_protocol: String,
    pub edit_transport: String,
    pub param_schema_json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteModelInfo {
    pub id: String,
    pub owned_by: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PromptTemplate {
    pub id: String,
    pub name: String,
    pub description: String,
    pub system_prompt: String,
    pub target_lang: String, // "en" | "zh" | "bilingual"
    pub is_builtin: bool,
    pub sort_order: i64,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PromptTemplateInput {
    pub id: Option<String>,
    pub name: String,
    pub description: String,
    pub system_prompt: String,
    pub target_lang: String,
    pub sort_order: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecipeBlockPreset {
    pub id: String,
    pub block_type: String, // "style" | "color" | "layout"
    pub label: String,
    pub prompt: String,
    pub swatch: Option<String>,
    pub is_builtin: bool,
    pub sort_order: i64,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecipeBlockPresetInput {
    pub id: Option<String>,
    pub block_type: String,
    pub label: String,
    pub prompt: String,
    pub swatch: Option<String>,
    pub sort_order: i64,
}

fn default_prompt_lang() -> String {
    "en".to_string()
}

fn default_concurrency() -> i64 {
    2
}

fn default_ui_font_size() -> String {
    "standard".to_string()
}

fn default_ui_language() -> String {
    "system".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub default_prompt_model_id: Option<String>,
    pub default_image_model_id: Option<String>,
    pub theme: String, // "dark" | "light"
    pub sfw_only: bool,
    pub identity_guard_default: bool,
    #[serde(default = "default_prompt_lang")]
    pub default_prompt_lang: String, // "en" | "zh" | "bilingual"
    #[serde(default = "default_concurrency")]
    pub default_concurrency: i64,
    #[serde(default = "default_ui_font_size")]
    pub ui_font_size: String, // "compact" | "standard" | "comfortable"
    #[serde(default = "default_ui_language")]
    pub ui_language: String, // "system" | "zh-CN" | "en"
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            default_prompt_model_id: None,
            default_image_model_id: None,
            theme: "dark".to_string(),
            sfw_only: true,
            identity_guard_default: true,
            default_prompt_lang: default_prompt_lang(),
            default_concurrency: default_concurrency(),
            ui_font_size: default_ui_font_size(),
            ui_language: default_ui_language(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ReferenceImageSlot {
    pub id: String,
    pub role: String,   // "subject" | "pose" | "clothes" | "style" | "general"
    pub source: String, // "local_upload" | "vault" | "pack"
    pub local_path: String,
    pub pack_id: Option<String>,
    pub pack_item_id: Option<String>,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct RecipeBlocks {
    pub style_id: Option<String>,
    pub style_label: Option<String>,
    pub style_prompt: Option<String>,
    pub color_id: Option<String>,
    pub color_label: Option<String>,
    pub color_prompt: Option<String>,
    pub layout_id: Option<String>,
    pub layout_label: Option<String>,
    pub layout_prompt: Option<String>,
    pub social_size_id: Option<String>,
    pub social_size_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PromptTurn {
    pub role: String, // "user" | "assistant"
    pub content: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GenerationParams {
    pub size: Option<String>,
    pub resolution: Option<String>,
    pub quality: Option<String>,
    pub background: Option<String>,
    pub n: Option<u32>,
    #[serde(default)]
    pub extra_body: Value,
}

impl Default for GenerationParams {
    fn default() -> Self {
        Self {
            size: Some("1024x1024".to_string()),
            resolution: None,
            quality: None,
            background: None,
            n: Some(1),
            extra_body: Value::Object(serde_json::Map::new()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GenerationRequest {
    pub raw_prompt: String,
    pub refined_prompt: String,
    pub negative_prompt: String,
    pub recipe_blocks: RecipeBlocks,
    pub identity_guard_enabled: bool,
    pub prompt_turns: Vec<PromptTurn>,
    pub template_id: Option<String>,
    pub prompt_model_ref: Option<String>,
    pub image_model_id: String, // models.id
    pub params: GenerationParams,
    pub reference_images: Vec<ReferenceImageSlot>,
    #[serde(default)]
    pub series_id: Option<String>,
    #[serde(default)]
    pub series_title: Option<String>,
    #[serde(default)]
    pub series_page_index: Option<i64>,
    #[serde(default)]
    pub series_page_title: Option<String>,
    #[serde(default)]
    pub series_page_id: Option<String>,
    #[serde(default)]
    pub source_generation_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GenerationRecord {
    pub id: String,
    pub status: String,
    pub raw_prompt: String,
    pub refined_prompt: String,
    pub negative_prompt: String,
    pub recipe_blocks_json: String,
    pub identity_guard_enabled: bool,
    pub prompt_turns_json: String,
    pub template_id: Option<String>,
    pub prompt_model_ref: Option<String>,
    pub image_provider_id: Option<String>,
    pub image_model_id: String,
    pub image_protocol: String,
    pub params_json: String,
    pub reference_images_json: String,
    pub error_message: Option<String>,
    pub duration_ms: Option<i64>,
    #[serde(default)]
    pub series_id: Option<String>,
    #[serde(default)]
    pub series_title: Option<String>,
    #[serde(default)]
    pub series_page_index: Option<i64>,
    #[serde(default)]
    pub series_page_title: Option<String>,
    #[serde(default)]
    pub series_page_id: Option<String>,
    #[serde(default)]
    pub source_generation_id: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssetRecord {
    pub id: String,
    pub generation_id: String,
    pub asset_type: String, // "image" | "html_deck" | "poster_doc"
    pub file_path: String,
    pub thumb_path: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub mime_type: String,
    pub file_size: Option<i64>,
    pub is_favorite: bool,
    pub tags_json: String,
    pub poster_doc_json: Option<String>,
    #[serde(default)]
    pub series_page_id: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GalleryItem {
    pub asset: AssetRecord,
    pub generation: GenerationRecord,
    pub series_id: Option<String>,
    pub series_title: Option<String>,
    pub series_page_index: Option<i64>,
    pub series_page_title: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GalleryQuery {
    pub search: Option<String>,
    pub favorites_only: bool,
    pub limit: Option<u32>,
    pub offset: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PromptRefineRequest {
    pub stream_id: String,
    pub model_record_id: String,
    pub raw_prompt: String,
    pub template_id: Option<String>,
    pub target_lang: Option<String>,
    pub recipe_blocks: RecipeBlocks,
    pub reference_images: Vec<ReferenceImageSlot>,
    pub identity_guard_enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PromptPolishRequest {
    pub stream_id: String,
    pub model_record_id: String,
    pub current_prompt: String,
    pub instruction: String,
    pub history: Vec<PromptTurn>,
    pub target_lang: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PromptStreamEvent {
    pub stream_id: String,
    pub chunk: String,
    pub full_text: String,
    pub done: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobStatusEvent {
    pub job_id: String,
    pub kind: String,   // "image_generation" | "prompt_stream"
    pub status: String, // "running" | "succeeded" | "failed" | "cancelled"
    pub label: String,
    pub generation_id: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActiveJobInfo {
    pub job_id: String,
    pub kind: String,
    pub label: String,
    pub started_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QuitConfirmPromptEvent {
    pub timeout_ms: u64,
    pub active_jobs: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssetPack {
    pub id: String,
    pub name: String,
    pub pack_type: String, // "kadro" | "ai_pose_gallery" | "handraw_style" | "generic_folder"
    pub root_path: String,
    pub description: String,
    pub enabled: bool,
    pub item_count: i64,
    pub last_scanned_at: Option<i64>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PackItem {
    pub id: String,
    pub pack_id: String,
    pub external_id: String,
    pub title: String,
    pub kind: String, // "reference_image" | "style_block" | "color_block" | "layout_block"
    pub role: String, // "pose" | "clothes" | "face" | "subject" | "style" | "general"
    pub category: String,
    pub subcategory: String,
    pub tags: Vec<String>,
    pub image_rel_path: String,
    pub aux_images: Vec<String>,
    pub prompt_snippet: String,
    pub meta_json: String,
    pub is_nsfw: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PackQuery {
    pub pack_id: Option<String>,
    pub search: Option<String>,
    pub category: Option<String>,
    pub role: Option<String>,
    pub kind: Option<String>,
    pub sfw_only: bool,
    pub limit: Option<u32>,
    pub offset: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PackSearchResult {
    pub items: Vec<PackItem>,
    pub total: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PackFacets {
    pub categories: Vec<String>,
    pub roles: Vec<String>,
    pub kinds: Vec<String>,
}

// ==========================================
// Phase 2: Series Planner & Batch Generation
// ==========================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeriesProject {
    pub id: String,
    pub page_count: i64,
    pub title: String,
    pub topic: String,
    pub series_type: String, // "xiaohongshu" | "knowledge_card" | "tutorial" | "comic" | "ecommerce"
    pub target_count: i64,
    pub target_lang: String,
    pub style_bible: String,
    pub recipe_blocks_json: String,
    pub global_refs_json: String,
    pub identity_guard_enabled: bool,
    pub prompt_model_id: Option<String>,
    pub image_model_id: Option<String>,
    pub params_json: String,
    pub concurrency: i64,
    pub status: String, // "draft" | "running" | "completed" | "partial" | "cancelled"
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeriesProjectInput {
    pub id: Option<String>,
    pub title: String,
    pub topic: String,
    pub series_type: String,
    pub target_count: i64,
    pub target_lang: String,
    pub style_bible: String,
    pub recipe_blocks_json: String,
    pub global_refs_json: String,
    pub identity_guard_enabled: bool,
    pub prompt_model_id: Option<String>,
    pub image_model_id: Option<String>,
    pub params_json: String,
    pub concurrency: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeriesPageAsset {
    pub asset_id: String,
    pub generation_id: String,
    pub file_path: String,
    pub thumb_path: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub is_favorite: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeriesPage {
    pub id: String,
    pub series_id: String,
    pub page_index: i64,
    pub page_role: String, // "cover" | "step" | "compare" | "detail" | "summary" | "story"
    pub title: String,
    pub copy_text: String,
    pub layout_hint: String,
    pub prompt: String,
    pub negative_prompt: String,
    pub page_refs_json: String,
    pub status: String, // "pending" | "running" | "succeeded" | "failed" | "cancelled"
    pub generation_id: Option<String>,
    pub asset_id: Option<String>,
    pub file_path: Option<String>,
    pub thumb_path: Option<String>,
    pub error_message: Option<String>,
    #[serde(default)]
    pub history_assets: Vec<SeriesPageAsset>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeriesPageInput {
    pub id: Option<String>,
    pub series_id: String,
    pub page_index: i64,
    pub page_role: String,
    pub title: String,
    pub copy_text: String,
    pub layout_hint: String,
    pub prompt: String,
    pub negative_prompt: String,
    pub page_refs_json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeriesWithPages {
    pub project: SeriesProject,
    pub pages: Vec<SeriesPage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeriesPlanRequest {
    pub series_id: String,
    pub topic: String,
    pub series_type: String,
    pub target_count: i64,
    pub target_lang: String,
    pub prompt_model_id: String,
    pub recipe_blocks: RecipeBlocks,
    pub global_refs: Vec<ReferenceImageSlot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeriesPlanPageDraft {
    #[serde(default = "default_page_role")]
    pub page_role: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub copy_text: String,
    #[serde(default)]
    pub layout_hint: String,
    pub prompt: String,
    #[serde(default)]
    pub negative_prompt: String,
}

fn default_page_role() -> String {
    "step".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeriesPlanResult {
    pub title: String,
    pub style_bible: String,
    pub pages: Vec<SeriesPlanPageDraft>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeriesBatchRequest {
    pub series_id: String,
    pub page_ids: Option<Vec<String>>,
    pub force_all: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeriesPageEvent {
    pub series_id: String,
    pub page_id: String,
    pub status: String,
    pub generation_id: Option<String>,
    pub asset_id: Option<String>,
    pub file_path: Option<String>,
    pub thumb_path: Option<String>,
    pub error_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeriesDeleteSummary {
    pub series_id: String,
    pub title: String,
    pub page_count: usize,
    pub asset_count: usize,
    pub sample_thumbs: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeriesPageDeleteSummary {
    pub page_id: String,
    pub series_id: String,
    pub page_index: i64,
    pub title: String,
    pub asset_count: usize,
    pub sample_thumbs: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StorageLocationInfo {
    pub active_dir: String,
    pub default_dir: String,
    pub configured_custom_dir: Option<String>,
    pub is_custom: bool,
    pub fallback_to_default: bool,
    pub fallback_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TemplateVariable {
    pub key: String,
    pub label: String,
    pub default_value: String,
}

fn default_empty_json_array() -> String {
    "[]".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InspirationTemplate {
    pub id: String,
    pub title: String,
    pub image_path: String,
    pub thumb_path: String,
    #[serde(default = "default_empty_json_array")]
    pub sample_images_json: String,
    #[serde(default = "default_empty_json_array")]
    pub reference_images_json: String,
    pub original_prompt: String,
    pub template_prompt: String,
    pub variables_json: String,
    pub negative_prompt: String,
    pub category: String,
    pub tags_json: String,
    pub default_ref_role: String,
    pub aspect_ratio: String,
    pub source_url: String,
    pub source_author: String,
    pub notes: String,
    pub is_favorite: bool,
    pub usage_count: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InspirationTemplateInput {
    pub id: Option<String>,
    pub title: String,
    pub image_path: String,
    pub thumb_path: String,
    #[serde(default = "default_empty_json_array")]
    pub sample_images_json: String,
    #[serde(default = "default_empty_json_array")]
    pub reference_images_json: String,
    pub original_prompt: String,
    pub template_prompt: String,
    pub variables_json: String,
    pub negative_prompt: String,
    pub category: String,
    pub tags_json: String,
    pub default_ref_role: String,
    pub aspect_ratio: String,
    pub source_url: String,
    pub source_author: String,
    pub notes: String,
    pub is_favorite: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct InspirationQuery {
    pub search: Option<String>,
    pub category: Option<String>,
    pub favorites_only: bool,
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArchivedRefImage {
    pub image_path: String,
    pub thumb_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtractedTemplateDraft {
    pub title: String,
    pub category: String,
    pub tags: Vec<String>,
    pub template_prompt: String,
    pub variables: Vec<TemplateVariable>,
}
