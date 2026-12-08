import { getLocale } from "@/i18n";
import type { PackItem, ResolvedLocale } from "@/types";

export const PACK_ROLE_LABELS: Record<string, string> = {
  pose: "姿势",
  clothes: "服装",
  subject: "人像",
  face: "人像",
  style: "画风",
  general: "通用",
};

export const PACK_ROLE_LABELS_EN: Record<string, string> = {
  pose: "Pose",
  clothes: "Outfit",
  subject: "Portrait",
  face: "Portrait",
  style: "Style",
  general: "General",
};

export function formatPackRole(role: string, locale: ResolvedLocale = getLocale()): string {
  const dict = locale === "en" ? PACK_ROLE_LABELS_EN : PACK_ROLE_LABELS;
  return dict[role] ?? role;
}

export interface PackMetaEntry {
  label: string;
  value: string;
}

const META_FIELD_LABELS: Array<{ keys: string[]; zhLabel: string; enLabel: string }> = [
  { keys: ["体系"], zhLabel: "体系", enLabel: "System" },
  { keys: ["姿势编号"], zhLabel: "姿势编号", enLabel: "Pose ID" },
  { keys: ["角度", "视角", "angle"], zhLabel: "角度", enLabel: "Angle" },
  { keys: ["分区"], zhLabel: "分区", enLabel: "Section" },
  { keys: ["发长"], zhLabel: "发长", enLabel: "Hair Length" },
  { keys: ["发型名称"], zhLabel: "发型", enLabel: "Hairstyle" },
  { keys: ["一级分类"], zhLabel: "风格大类", enLabel: "Style Group" },
  { keys: ["分类", "category"], zhLabel: "分类", enLabel: "Category" },
  { keys: ["来源"], zhLabel: "来源", enLabel: "Source" },
];

export function parsePackItemMetaEntries(
  item: PackItem,
  locale: ResolvedLocale = getLocale(),
): PackMetaEntry[] {
  const entries: PackMetaEntry[] = [];
  const isEn = locale === "en";
  let parsed: Record<string, unknown> | null = null;
  if (item.meta_json) {
    try {
      const raw = JSON.parse(item.meta_json);
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        parsed = raw as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }
  }

  if (parsed) {
    for (const field of META_FIELD_LABELS) {
      let valStr = "";
      for (const key of field.keys) {
        const val = parsed[key];
        if (typeof val === "string" && val.trim()) {
          valStr = val.trim();
          break;
        }
      }
      const displayLabel = isEn ? field.enLabel : field.zhLabel;
      if (valStr && !entries.some((e) => e.label === displayLabel)) {
        entries.push({ label: displayLabel, value: valStr });
      }
    }

    const w = parsed["宽"];
    const h = parsed["高"];
    if (typeof w === "number" && typeof h === "number" && w > 0 && h > 0) {
      entries.push({ label: isEn ? "Resolution" : "分辨率", value: `${w} × ${h}` });
    }
  }

  const catLabel = isEn ? "Category" : "分类";
  if (item.category && !entries.some((e) => e.label === catLabel || e.value === item.category)) {
    entries.unshift({ label: catLabel, value: item.category });
  }
  if (item.subcategory && !entries.some((e) => e.value === item.subcategory)) {
    entries.push({ label: isEn ? "Subcategory" : "细分", value: item.subcategory });
  }
  if (item.external_id) {
    entries.push({ label: isEn ? "ID" : "编号", value: item.external_id });
  }

  return entries;
}

export function formatAuxImageLabel(
  relPath: string,
  index: number,
  locale: ResolvedLocale = getLocale(),
): string {
  const lower = relPath.toLowerCase();
  const isEn = locale === "en";
  if (lower.includes("/depth/") || lower.startsWith("depth/")) {
    return isEn ? "Depth Map" : "深度图";
  }
  if (/_front\.[^.]+$/.test(lower)) return isEn ? "Front" : "正面";
  if (/_diag\.[^.]+$/.test(lower)) return isEn ? "Three-Quarter" : "斜侧";
  if (/_side\.[^.]+$/.test(lower)) return isEn ? "Side" : "侧面";
  if (/_back\.[^.]+$/.test(lower)) return isEn ? "Back" : "背面";
  return isEn ? `Aux ${index + 1}` : `附图 ${index + 1}`;
}
