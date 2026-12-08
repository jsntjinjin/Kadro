import packSpecMarkdownZhRaw from "../../docs/EXTERNAL_PACK_SPEC.md?raw";
import packSpecMarkdownEnRaw from "../../docs/EXTERNAL_PACK_SPEC.en.md?raw";
import type { ResolvedLocale } from "@/types";

export const PACK_SPEC_MARKDOWN = packSpecMarkdownZhRaw.trim();
export const PACK_SPEC_MARKDOWN_EN = packSpecMarkdownEnRaw.trim();

export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "paragraph"; text: string }
  | { type: "blockquote"; text: string }
  | { type: "hr" }
  | { type: "code"; lang: string; content: string }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "list"; ordered: boolean; items: Array<{ text: string; indent: number }> };

export function extractFirstCodeBlock(markdown: string, lang: string): string | null {
  const escaped = lang.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`\`\`\`${escaped}\\r?\\n([\\s\\S]*?)\\r?\\n\`\`\``, "m");
  const match = re.exec(markdown);
  return match ? match[1].trim() : null;
}

export const PACK_SPEC_JSON_EXAMPLE = extractFirstCodeBlock(PACK_SPEC_MARKDOWN, "json") ?? "";
export const PACK_SPEC_JSON_EXAMPLE_EN = extractFirstCodeBlock(PACK_SPEC_MARKDOWN_EN, "json") ?? "";

export function getPackSpecMarkdown(locale: ResolvedLocale): string {
  return locale === "en" ? PACK_SPEC_MARKDOWN_EN : PACK_SPEC_MARKDOWN;
}

export function getPackSpecJsonExample(locale: ResolvedLocale): string {
  return locale === "en" ? PACK_SPEC_JSON_EXAMPLE_EN : PACK_SPEC_JSON_EXAMPLE;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  return /^\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(trimmed);
}

export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const buf: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        buf.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: "code", lang, content: buf.join("\n") });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      blocks.push({
        type: "heading",
        level: headingMatch[1].length as 1 | 2 | 3,
        text: headingMatch[2].trim(),
      });
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ type: "blockquote", text: quoteLines.join(" ") });
      continue;
    }

    // Markdown table
    if (
      trimmed.startsWith("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    // Ordered or unordered list
    const listMatch = /^(\s*)([-*]|\d+\.)\s+(.+)$/.exec(line);
    if (listMatch) {
      const ordered = /\d+\./.test(listMatch[2]);
      const items: Array<{ text: string; indent: number }> = [];
      while (i < lines.length) {
        const m = /^(\s*)([-*]|\d+\.)\s+(.+)$/.exec(lines[i]);
        if (!m) break;
        const indent = Math.floor(m[1].length / 2);
        items.push({ text: m[3].trim(), indent });
        i += 1;
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }

    // Paragraph
    const paraLines: string[] = [trimmed];
    i += 1;
    while (i < lines.length) {
      const next = lines[i].trim();
      if (
        !next ||
        next.startsWith("```") ||
        next.startsWith("#") ||
        next.startsWith(">") ||
        next.startsWith("|") ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(next) ||
        /^([-*]|\d+\.)\s+/.test(next)
      ) {
        break;
      }
      paraLines.push(next);
      i += 1;
    }
    blocks.push({ type: "paragraph", text: paraLines.join(" ") });
  }

  return blocks;
}
