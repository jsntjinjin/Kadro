import type {
  InspirationRefItem,
  InspirationSampleImage,
  ReferenceRole,
  TemplateVariable,
} from "@/types";

export function extractTemplateVariables(
  templatePrompt: string,
  existing: TemplateVariable[] = [],
): TemplateVariable[] {
  const existingMap = new Map(existing.map((v) => [v.key, v]));
  const result: TemplateVariable[] = [];
  const seen = new Set<string>();
  const re = /\{\{\s*([^{}]+?)\s*\}\}/g;
  let match: RegExpExecArray | null;

  while ((match = re.exec(templatePrompt)) !== null) {
    const key = match[1].trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const prev = existingMap.get(key);
    result.push({
      key,
      label: prev?.label?.trim() ? prev.label : key,
      default_value: prev?.default_value ?? "",
    });
  }

  return result;
}

export function renderTemplatePrompt(
  templatePrompt: string,
  values: Record<string, string>,
  variables: TemplateVariable[] = [],
): string {
  const defaults = new Map(variables.map((v) => [v.key, v.default_value]));
  return templatePrompt.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (raw, rawKey: string) => {
    const key = rawKey.trim();
    const override = Object.prototype.hasOwnProperty.call(values, key) ? (values[key] ?? "").trim() : "";
    if (override) return override;
    const fallback = (defaults.get(key) ?? "").trim();
    if (fallback) return fallback;
    return raw;
  });
}

export function parseTagsJson(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => String(item).trim()).filter(Boolean);
  } catch {
    return [];
  }
}

export function parseVariablesJson(raw: string): TemplateVariable[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => {
        if (!item || typeof item !== "object") return null;
        const obj = item as Record<string, unknown>;
        const key = String(obj.key ?? "").trim();
        if (!key) return null;
        const label = String(obj.label ?? "").trim() || key;
        const default_value = String(obj.default_value ?? "");
        return { key, label, default_value };
      })
      .filter((v): v is TemplateVariable => v !== null);
  } catch {
    return [];
  }
}

const VALID_REF_ROLES: ReferenceRole[] = ["subject", "pose", "clothes", "style", "general"];

export function parseInspirationRefsJson(
  raw: string,
  defaultLabel = "参考图",
): InspirationRefItem[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item, idx) => {
        if (!item || typeof item !== "object") return null;
        const obj = item as Record<string, unknown>;
        const image_path = String(obj.image_path ?? "").trim();
        if (!image_path) return null;
        const rawRole = String(obj.role ?? "style").trim() as ReferenceRole;
        const role: ReferenceRole = VALID_REF_ROLES.includes(rawRole) ? rawRole : "style";
        return {
          id: String(obj.id ?? "").trim() || `ref-${idx}`,
          image_path,
          thumb_path: String(obj.thumb_path ?? "").trim() || image_path,
          role,
          label: String(obj.label ?? "").trim() || defaultLabel,
        };
      })
      .filter((v): v is InspirationRefItem => v !== null);
  } catch {
    return [];
  }
}

export function parseInspirationSamplesJson(
  raw: string | null | undefined,
  fallbackImagePath?: string | null,
  fallbackThumbPath?: string | null,
): InspirationSampleImage[] {
  const result: InspirationSampleImage[] = [];
  const seen = new Set<string>();

  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        parsed.forEach((item, idx) => {
          if (!item || typeof item !== "object") return;
          const obj = item as Record<string, unknown>;
          const image_path = String(obj.image_path ?? "").trim();
          if (!image_path || seen.has(image_path)) return;
          seen.add(image_path);
          result.push({
            id: String(obj.id ?? "").trim() || `sample-${idx}`,
            image_path,
            thumb_path: String(obj.thumb_path ?? "").trim() || image_path,
          });
        });
      }
    } catch {
      // Fall through to fallback cover image
    }
  }

  const fbImg = (fallbackImagePath ?? "").trim();
  if (result.length === 0 && fbImg) {
    result.push({
      id: "cover",
      image_path: fbImg,
      thumb_path: (fallbackThumbPath ?? "").trim() || fbImg,
    });
  }

  return result;
}
