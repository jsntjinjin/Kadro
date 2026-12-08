import type { ProviderPreset, SeriesTypePreset, SocialSizeOption } from "@/lib/presets";
import type { PromptTemplate, ReferenceRole, ResolvedLocale } from "@/types";
import { getLocale } from "./index";

interface BuiltinTemplateTranslation {
  zhName: string;
  zhDesc: string;
  enName: string;
  enDesc: string;
}

const BUILTIN_TEMPLATE_TRANSLATIONS: Record<string, BuiltinTemplateTranslation> = {
  "tpl-general": {
    zhName: "通用视觉增强",
    zhDesc: "自动补全主体细节、材质纹理、光影氛围与构图层次，适合各类日常创作。",
    enName: "General Visual Enhancement",
    enDesc: "Expands subject detail, textures, lighting mood, and composition depth for everyday creation.",
  },
  "tpl-poster": {
    zhName: "商业海报设计",
    zhDesc: "强调版面留白、主视觉聚焦、标题排版空间与高级印刷/平面设计质感。",
    enName: "Commercial Poster Design",
    enDesc: "Emphasizes negative space, focal hierarchy, headline typography room, and tactile print quality.",
  },
  "tpl-photo": {
    zhName: "电影级写实摄影",
    zhDesc: "补充焦段、光圈景深、胶片颗粒、真实皮肤与环境光照等摄影级参数描述。",
    enName: "Cinematic Photorealism",
    enDesc: "Adds focal length, depth of field, subtle film grain, authentic skin, and directional lighting.",
  },
  "tpl-illustration": {
    zhName: "精品手绘插画",
    zhDesc: "突出笔触媒介、线稿节奏、水彩/版画肌理与富有叙事感的画面构图。",
    enName: "Editorial Hand-Drawn Illustration",
    enDesc: "Highlights drawing medium, expressive line rhythm, watercolor/print texture, and narrative framing.",
  },
  "tpl-product": {
    zhName: "电商产品静物",
    zhDesc: "聚焦棚拍布光、材质高光反射、前景背景层次与商业产品质感。",
    enName: "Studio Product Still Life",
    enDesc: "Focuses on studio softbox lighting, surface reflections, props, and commercial polish.",
  },
  "tpl-icon": {
    zhName: "极简 UI 与图标",
    zhDesc: "聚焦几何秩序、柔和材质、干净背景与高辨识度图标造型。",
    enName: "Minimal UI & Icon",
    enDesc: "Targets clean geometry, subtle matte/glass finishes, centered silhouettes, and tidy backdrops.",
  },
};

export function localizeTemplate(
  tpl: PromptTemplate,
  locale: ResolvedLocale = getLocale(),
): PromptTemplate {
  if (locale !== "en" || !tpl.is_builtin) return tpl;
  const entry = BUILTIN_TEMPLATE_TRANSLATIONS[tpl.id];
  if (!entry) return tpl;
  return {
    ...tpl,
    name: tpl.name === entry.zhName ? entry.enName : tpl.name,
    description: tpl.description === entry.zhDesc ? entry.enDesc : tpl.description,
  };
}

const BUILTIN_RECIPE_BLOCK_TRANSLATIONS: Record<string, { zh: string; en: string }> = {
  "style-editorial-ink": { zh: "编辑部钢笔淡彩", en: "Editorial Ink & Wash" },
  "style-film-photo": { zh: "胶片纪实摄影", en: "Analog Film Photo" },
  "style-swiss-poster": { zh: "瑞士网格平面", en: "Swiss Grid Poster" },
  "style-risograph": { zh: "孔版 Risograph", en: "Risograph Print" },
  "style-3d-matte": { zh: "哑光 3D 渲染", en: "Matte 3D Render" },
  "style-handraw": { zh: "温暖手绘手账", en: "Warm Journal Sketch" },
  "color-ink-paper": { zh: "宣纸炭墨", en: "Warm Paper & Charcoal" },
  "color-klein": { zh: "克莱因蓝白", en: "Klein Blue & White" },
  "color-amber-night": { zh: "暖琥珀夜色", en: "Warm Amber Night" },
  "color-sage-cream": { zh: "鼠尾草暖白", en: "Sage & Oat Cream" },
  "color-mono-silver": { zh: "黑白银盐", en: "Silver Gelatin Mono" },
  "layout-poster-top": { zh: "顶部留白海报", en: "Top-Space Poster" },
  "layout-center-hero": { zh: "居中主视觉", en: "Centered Hero" },
  "layout-infographic": { zh: "知识卡片分栏", en: "Editorial Card Grid" },
  "layout-cinematic": { zh: "电影三分法", en: "Cinematic Thirds" },
};

export function localizeRecipeBlockLabel(
  id: string | null | undefined,
  rawLabel: string,
  locale: ResolvedLocale = getLocale(),
): string {
  if (locale !== "en" || !id) return rawLabel;
  const entry = BUILTIN_RECIPE_BLOCK_TRANSLATIONS[id];
  if (entry && rawLabel === entry.zh) {
    return entry.en;
  }
  return rawLabel;
}

const SOCIAL_SIZE_TRANSLATIONS: Record<
  string,
  { zhLabel: string; enLabel: string; enDesc: string }
> = {
  "size-1-1": { zhLabel: "1:1 方图", enLabel: "1:1 Square", enDesc: "Avatar / Card" },
  "size-3-2": { zhLabel: "3:2 横版", enLabel: "3:2 Landscape", enDesc: "Photo / Cover" },
  "size-2-3": { zhLabel: "2:3 竖版", enLabel: "2:3 Portrait", enDesc: "Portrait / Poster" },
  "size-3-4": { zhLabel: "3:4 竖版", enLabel: "3:4 Portrait", enDesc: "Social Carousel" },
  "size-4-3": { zhLabel: "4:3 横版", enLabel: "4:3 Landscape", enDesc: "Info Card / Art" },
  "size-9-16": {
    zhLabel: "9:16 竖版海报",
    enLabel: "9:16 Vertical",
    enDesc: "Story / Short Video",
  },
  "size-16-9": { zhLabel: "16:9 横幅", enLabel: "16:9 Widescreen", enDesc: "Slides / Video Cover" },
  "size-21-9": { zhLabel: "21:9 电影宽幅", enLabel: "21:9 Ultrawide", enDesc: "Cinema / Banner" },
};

export function localizeSocialSizeOption(
  opt: SocialSizeOption,
  locale: ResolvedLocale = getLocale(),
): SocialSizeOption {
  if (locale !== "en") return opt;
  const tr = SOCIAL_SIZE_TRANSLATIONS[opt.id];
  if (!tr) return opt;
  return {
    ...opt,
    label: tr.enLabel,
    desc: tr.enDesc,
  };
}

export function localizeSocialSizeLabel(
  sizeId: string | null | undefined,
  rawLabel: string | null | undefined,
  locale: ResolvedLocale = getLocale(),
): string {
  const label = rawLabel ?? "";
  if (locale !== "en") return label;
  if (sizeId && SOCIAL_SIZE_TRANSLATIONS[sizeId]) {
    const tr = SOCIAL_SIZE_TRANSLATIONS[sizeId];
    if (!label || label === tr.zhLabel) return tr.enLabel;
  }
  const byZh = Object.values(SOCIAL_SIZE_TRANSLATIONS).find((item) => item.zhLabel === label);
  return byZh ? byZh.enLabel : label;
}

const PROVIDER_PRESET_TRANSLATIONS: Record<
  string,
  { name: string; description: string; modelNames?: Record<string, string> }
> = {
  openai: {
    name: "OpenAI Official",
    description: "Official OpenAI API (gpt-image-1 / gpt-4o / gpt-4.1)",
    modelNames: {
      "gpt-4o": "GPT-4o (Prompt Refine + Vision)",
    },
  },
  oneapi: {
    name: "OneAPI / NewAPI Gateway",
    description: "Compatible with OpenAI-style gateways; supports Images API and Chat image mode",
  },
  openrouter: {
    name: "OpenRouter",
    description: "Unified router for leading text, Vision, and image generation models",
  },
  siliconflow: {
    name: "SiliconFlow",
    description: "Supports Qwen / DeepSeek text models and FLUX / Kolors image models",
  },
  custom: {
    name: "Custom OpenAI-Compatible Endpoint",
    description: "Ollama / vLLM / LiteLLM / any OpenAI-compatible endpoint",
  },
};

export function localizeProviderPreset(
  preset: ProviderPreset,
  locale: ResolvedLocale = getLocale(),
): ProviderPreset {
  if (locale !== "en") return preset;
  const tr = PROVIDER_PRESET_TRANSLATIONS[preset.id];
  if (!tr) return preset;
  return {
    ...preset,
    name: tr.name,
    description: tr.description,
    suggestedModels: preset.suggestedModels.map((m) => ({
      ...m,
      display_name: tr.modelNames?.[m.model_id] ?? m.display_name,
    })),
  };
}

const REFERENCE_ROLE_EN: Record<ReferenceRole, string> = {
  subject: "Subject / Character",
  pose: "Pose Reference",
  clothes: "Outfit / Wardrobe",
  style: "Style / Palette",
  general: "General Reference",
};

const REFERENCE_ROLE_ZH: Record<ReferenceRole, string> = {
  subject: "主体 / 人物",
  pose: "姿势参考",
  clothes: "服装穿搭",
  style: "画风 / 色彩",
  general: "通用参考",
};

export function getReferenceRoleLabel(
  role: ReferenceRole | string,
  locale: ResolvedLocale = getLocale(),
): string {
  const dict = locale === "en" ? REFERENCE_ROLE_EN : REFERENCE_ROLE_ZH;
  return dict[role as ReferenceRole] ?? role;
}

const SERIES_TYPE_EN: Record<SeriesTypePreset["id"], { label: string; desc: string }> = {
  xiaohongshu: {
    label: "Social Carousel Deck",
    desc: "Eye-catching cover + structured highlight slides + summary card",
  },
  knowledge_card: {
    label: "Knowledge Cards / Infographic",
    desc: "Clean editorial grid, balanced whitespace, and clear hierarchy",
  },
  tutorial: {
    label: "Step-by-Step Guide / Pose Set",
    desc: "Consistent character across numbered sequential steps",
  },
  comic: {
    label: "Sequential Story / Comic",
    desc: "Locked protagonist & setting style with multi-panel narrative flow",
  },
  ecommerce: {
    label: "E-Commerce Product Set",
    desc: "Hero shot, key callouts, lifestyle scene, and detail close-up",
  },
};

export function localizeSeriesTypePreset(
  preset: SeriesTypePreset,
  locale: ResolvedLocale = getLocale(),
): SeriesTypePreset {
  if (locale !== "en") return preset;
  const tr = SERIES_TYPE_EN[preset.id];
  return tr ? { ...preset, label: tr.label, desc: tr.desc } : preset;
}

const PAGE_ROLE_EN: Record<string, string> = {
  cover: "Cover",
  step: "Step / Point",
  compare: "Compare",
  detail: "Close-Up Detail",
  summary: "Summary / CTA",
  story: "Story Panel",
};

const PAGE_ROLE_ZH: Record<string, string> = {
  cover: "封面",
  step: "步骤 / 要点",
  compare: "对比",
  detail: "细节特写",
  summary: "总结 / 行动",
  story: "剧情分镜",
};

export function getPageRoleLabel(role: string, locale: ResolvedLocale = getLocale()): string {
  const dict = locale === "en" ? PAGE_ROLE_EN : PAGE_ROLE_ZH;
  return dict[role] ?? role;
}

const INSPIRATION_CATEGORIES: Array<{ zh: string; en: string }> = [
  { zh: "通用", en: "General" },
  { zh: "人像", en: "Portrait" },
  { zh: "海报", en: "Poster" },
  { zh: "产品", en: "Product" },
  { zh: "插画", en: "Illustration" },
  { zh: "摄影", en: "Photography" },
  { zh: "UI设计", en: "UI Design" },
];

export function canonicalizeInspirationCategory(category: string): string {
  const trimmed = category.trim();
  const matched = INSPIRATION_CATEGORIES.find(
    (c) => c.zh === trimmed || c.en.toLowerCase() === trimmed.toLowerCase(),
  );
  return matched ? matched.zh : trimmed;
}

export function localizeInspirationCategory(
  category: string,
  locale: ResolvedLocale = getLocale(),
): string {
  const trimmed = category.trim();
  const matched = INSPIRATION_CATEGORIES.find(
    (c) => c.zh === trimmed || c.en.toLowerCase() === trimmed.toLowerCase(),
  );
  if (!matched) return trimmed;
  return locale === "en" ? matched.en : matched.zh;
}

export function localizePackDescription(
  description: string,
  locale: ResolvedLocale = getLocale(),
): string {
  if (locale !== "en") return description;
  if (description === "三合一参考图库（姿势 / 服装 / 人像）") {
    return "All-in-one reference library (Pose / Outfit / Portrait)";
  }
  if (description === "手绘/平面视觉配方库（画风 / 配色 / 版式）") {
    return "Visual recipe library (Style / Color / Layout)";
  }
  if (description === "本地图片参考目录") {
    return "Local image reference folder";
  }
  if (description.startsWith("类型: ")) {
    return `Type: ${description.slice("类型: ".length)}`;
  }
  return description;
}

export function localizeDefaultRefLabel(
  label: string,
  locale: ResolvedLocale = getLocale(),
): string {
  if (locale === "en" && label === "参考图") return "Reference";
  if (locale === "zh-CN" && label === "Reference") return "参考图";
  return label;
}
