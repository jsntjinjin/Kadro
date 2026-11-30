import type { ModelInput, RecipeBlocks, ReferenceRole } from "@/types";

export interface ProviderPreset {
  id: string;
  name: string;
  preset_type: string;
  base_url: string;
  description: string;
  suggestedModels: Array<Omit<ModelInput, "provider_id" | "id">>;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "openai",
    name: "OpenAI 官方",
    preset_type: "openai",
    base_url: "https://api.openai.com/v1",
    description: "OpenAI 官方 API（gpt-image-1 / gpt-4o / gpt-4.1）",
    suggestedModels: [
      {
        model_id: "gpt-4o",
        display_name: "GPT-4o (Prompt 完善 + 看图)",
        role: "prompt_llm",
        supports_vision: true,
        supports_edit: false,
        image_protocol: "images_api",
        edit_transport: "multipart",
        param_schema_json: "{}",
      },
      {
        model_id: "gpt-image-1",
        display_name: "GPT Image 1",
        role: "image_gen",
        supports_vision: false,
        supports_edit: true,
        image_protocol: "images_api",
        edit_transport: "multipart",
        param_schema_json: "{}",
      },
    ],
  },
  {
    id: "oneapi",
    name: "OneAPI / NewAPI 中转站",
    preset_type: "oneapi",
    base_url: "https://your-gateway.example.com/v1",
    description: "兼容多数中转站，生图模型可选「标准 Images」或「Chat 生图」模式",
    suggestedModels: [],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    preset_type: "openrouter",
    base_url: "https://openrouter.ai/api/v1",
    description: "统一路由主流文本、Vision 与图像生成模型",
    suggestedModels: [],
  },
  {
    id: "siliconflow",
    name: "硅基流动 SiliconFlow",
    preset_type: "siliconflow",
    base_url: "https://api.siliconflow.cn/v1",
    description: "支持 Qwen / DeepSeek 文本润色与 FLUX / Kolors 生图",
    suggestedModels: [
      {
        model_id: "black-forest-labs/FLUX.1-dev",
        display_name: "FLUX.1 Dev",
        role: "image_gen",
        supports_vision: false,
        supports_edit: false,
        image_protocol: "images_api",
        edit_transport: "multipart",
        param_schema_json: "{}",
      },
    ],
  },
  {
    id: "custom",
    name: "自定义 OpenAI 兼容服务",
    preset_type: "custom",
    base_url: "http://localhost:11434/v1",
    description: "Ollama / vLLM / LiteLLM / 任意兼容端点",
    suggestedModels: [],
  },
];

export interface VisualBlockOption {
  id: string;
  label: string;
  prompt: string;
  swatch?: string;
}

export const BUILTIN_STYLE_BLOCKS: VisualBlockOption[] = [
  {
    id: "style-editorial-ink",
    label: "编辑部钢笔淡彩",
    prompt: "editorial ink linework with restrained watercolor wash, fine cross-hatching, tactile cotton paper grain",
  },
  {
    id: "style-film-photo",
    label: "胶片纪实摄影",
    prompt: "35mm analog film photography, Kodak Portra color tones, natural window light, subtle film grain, shallow depth of field",
  },
  {
    id: "style-swiss-poster",
    label: "瑞士网格平面",
    prompt: "Swiss international typographic grid design, bold flat geometric shapes, crisp contrast, clean negative space",
  },
  {
    id: "style-risograph",
    label: "孔版 Risograph",
    prompt: "Risograph print aesthetic, halftone dot texture, slight ink overprint registration offset, rich matte pigment",
  },
  {
    id: "style-3d-matte",
    label: "哑光 3D 渲染",
    prompt: "minimalist clay & matte anodized 3D render, soft studio global illumination, clean rounded bevels",
  },
  {
    id: "style-handraw",
    label: "温暖手绘手账",
    prompt: "warm hand-drawn marker and colored pencil illustration, charming organic line rhythm, cozy storytelling mood",
  },
];

export const BUILTIN_COLOR_BLOCKS: VisualBlockOption[] = [
  {
    id: "color-ink-paper",
    label: "宣纸炭墨",
    prompt: "warm cream paper off-white, deep charcoal ink, muted stone grey, minimal vermilion accent",
    swatch: "#E7E2D8",
  },
  {
    id: "color-klein",
    label: "克莱因蓝白",
    prompt: "pure off-white background, International Klein Blue anchor accent, crisp carbon black",
    swatch: "#002FA7",
  },
  {
    id: "color-amber-night",
    label: "暖琥珀夜色",
    prompt: "deep slate shadow, warm tungsten amber glow, muted terracotta and soft brass",
    swatch: "#D97706",
  },
  {
    id: "color-sage-cream",
    label: "鼠尾草暖白",
    prompt: "sage moss green, oat milk cream, warm walnut brown, soft matte olive",
    swatch: "#6B8E78",
  },
  {
    id: "color-mono-silver",
    label: "黑白银盐",
    prompt: "high-contrast silver gelatin monochrome, rich midtone grays, crisp highlights",
    swatch: "#52525B",
  },
];

export const BUILTIN_LAYOUT_BLOCKS: VisualBlockOption[] = [
  {
    id: "layout-poster-top",
    label: "顶部留白海报",
    prompt: "vertical poster composition with generous clean negative space at the top third for headline typography and focal subject anchored below",
  },
  {
    id: "layout-center-hero",
    label: "居中主视觉",
    prompt: "balanced centered hero framing with symmetrical breathing room and clean uncluttered background",
  },
  {
    id: "layout-infographic",
    label: "知识卡片分栏",
    prompt: "structured editorial card layout, clear visual zones, clean dividers, organized step-by-step visual hierarchy",
  },
  {
    id: "layout-cinematic",
    label: "电影三分法",
    prompt: "cinematic rule-of-thirds composition, strong foreground-midground-background depth layering",
  },
];

export interface SocialSizeOption {
  id: string;
  label: string;
  sizeValue: string;
  desc: string;
}

export const DEFAULT_ASPECT_RATIO = "3:4";

export const SOCIAL_SIZE_OPTIONS: SocialSizeOption[] = [
  { id: "size-1-1", label: "1:1 方图", sizeValue: "1:1", desc: "头像 / 卡片" },
  { id: "size-3-2", label: "3:2 横版", sizeValue: "3:2", desc: "横版摄影 / 封面" },
  { id: "size-2-3", label: "2:3 竖版", sizeValue: "2:3", desc: "竖版人像 / 海报" },
  { id: "size-3-4", label: "3:4 竖版", sizeValue: "3:4", desc: "图文封面常用" },
  { id: "size-4-3", label: "4:3 横版", sizeValue: "4:3", desc: "知识卡片 / 插画" },
  { id: "size-9-16", label: "9:16 竖版海报", sizeValue: "9:16", desc: "手机海报 / 短视频" },
  { id: "size-16-9", label: "16:9 横幅", sizeValue: "16:9", desc: "PPT / 视频封面" },
  { id: "size-21-9", label: "21:9 电影宽幅", sizeValue: "21:9", desc: "公众号首图 / 横幅" },
];

export function normalizeAspectRatioSize(
  size?: string | null,
  fallback = DEFAULT_ASPECT_RATIO,
): string {
  const trimmed = (size ?? "").trim();
  if (!trimmed || trimmed === "auto") return fallback;
  if (trimmed === "1024x1024") return "1:1";
  if (trimmed === "1536x1024") return "3:2";
  if (trimmed === "1024x1536") return "2:3";
  return trimmed;
}

export function syncRecipeSocialSize(blocks: RecipeBlocks, size?: string | null): RecipeBlocks {
  const normalized = normalizeAspectRatioSize(size);
  const matched = SOCIAL_SIZE_OPTIONS.find((o) => o.sizeValue === normalized);
  if (matched) {
    return { ...blocks, social_size_id: matched.id, social_size_label: matched.label };
  }
  return { ...blocks, social_size_id: null, social_size_label: normalized };
}

export const REFERENCE_ROLE_LABELS: Record<ReferenceRole, string> = {
  subject: "主体 / 人物",
  pose: "姿势参考",
  clothes: "服装穿搭",
  style: "画风 / 色彩",
  general: "通用参考",
};

export interface SeriesTypePreset {
  id: "xiaohongshu" | "knowledge_card" | "tutorial" | "comic" | "ecommerce";
  label: string;
  desc: string;
  defaultSize: string;
  defaultCount: number;
}

export const SERIES_TYPE_PRESETS: SeriesTypePreset[] = [
  {
    id: "xiaohongshu",
    label: "小红书图文套图",
    desc: "吸睛封面 + 分点干货页 + 总结卡片",
    defaultSize: "3:4",
    defaultCount: 6,
  },
  {
    id: "knowledge_card",
    label: "知识卡片 / 信息图",
    desc: "结构化版面、清晰留白与信息层级",
    defaultSize: "3:4",
    defaultCount: 5,
  },
  {
    id: "tutorial",
    label: "步骤教程 / 姿势指南",
    desc: "统一角色造型，按编号步骤递进展示",
    defaultSize: "3:4",
    defaultCount: 6,
  },
  {
    id: "comic",
    label: "连续故事 / 漫画分镜",
    desc: "锁定主角与场景画风，多镜头连续叙事",
    defaultSize: "16:9",
    defaultCount: 4,
  },
  {
    id: "ecommerce",
    label: "电商产品套图",
    desc: "主图、卖点拆解、场景图与细节特写",
    defaultSize: "1:1",
    defaultCount: 5,
  },
];

export const PAGE_ROLE_LABELS: Record<string, string> = {
  cover: "封面",
  step: "步骤 / 要点",
  compare: "对比",
  detail: "细节特写",
  summary: "总结 / 行动",
  story: "剧情分镜",
};
