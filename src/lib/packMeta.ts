import type { PackItem } from "@/types";

export const PACK_ROLE_LABELS: Record<string, string> = {
  pose: "姿势",
  clothes: "服装",
  subject: "人像",
  face: "人像",
  style: "画风",
  general: "通用",
};

export function formatPackRole(role: string): string {
  return PACK_ROLE_LABELS[role] ?? role;
}

export interface PackMetaEntry {
  label: string;
  value: string;
}

const META_FIELD_LABELS: Array<{ keys: string[]; label: string }> = [
  { keys: ["体系"], label: "体系" },
  { keys: ["姿势编号"], label: "姿势编号" },
  { keys: ["角度", "视角", "angle"], label: "角度" },
  { keys: ["分区"], label: "分区" },
  { keys: ["发长"], label: "发长" },
  { keys: ["发型名称"], label: "发型" },
  { keys: ["一级分类"], label: "风格大类" },
  { keys: ["分类", "category"], label: "分类" },
  { keys: ["来源"], label: "来源" },
];

export function parsePackItemMetaEntries(item: PackItem): PackMetaEntry[] {
  const entries: PackMetaEntry[] = [];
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
      if (valStr && !entries.some((e) => e.label === field.label)) {
        entries.push({ label: field.label, value: valStr });
      }
    }

    const w = parsed["宽"];
    const h = parsed["高"];
    if (typeof w === "number" && typeof h === "number" && w > 0 && h > 0) {
      entries.push({ label: "分辨率", value: `${w} × ${h}` });
    }
  }

  if (item.category && !entries.some((e) => e.label === "分类" || e.value === item.category)) {
    entries.unshift({ label: "分类", value: item.category });
  }
  if (
    item.subcategory &&
    !entries.some((e) => e.value === item.subcategory)
  ) {
    entries.push({ label: "细分", value: item.subcategory });
  }
  if (item.external_id) {
    entries.push({ label: "编号", value: item.external_id });
  }

  return entries;
}

export function formatAuxImageLabel(relPath: string, index: number): string {
  const lower = relPath.toLowerCase();
  if (lower.includes("/depth/") || lower.startsWith("depth/")) {
    return "深度图";
  }
  if (/_front\.[^.]+$/.test(lower)) return "正面";
  if (/_diag\.[^.]+$/.test(lower)) return "斜侧";
  if (/_side\.[^.]+$/.test(lower)) return "侧面";
  if (/_back\.[^.]+$/.test(lower)) return "背面";
  return `附图 ${index + 1}`;
}
