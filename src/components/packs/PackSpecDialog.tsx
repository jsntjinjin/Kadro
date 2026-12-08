import { useMemo, useState, type ReactNode } from "react";
import { BookOpen, Check, Code2, Copy, FileJson, FileText } from "lucide-react";
import { useI18n } from "@/i18n";
import { formatAppError } from "@/i18n/errorTranslator";
import {
  getPackSpecJsonExample,
  getPackSpecMarkdown,
  parseMarkdownBlocks,
  type MarkdownBlock,
} from "@/lib/packSpec";
import { useSettingsStore } from "@/stores/settingsStore";
import { Button } from "@/components/ui/Button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Badge } from "@/components/ui/Primitives";

interface PackSpecDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = re.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const raw = match[0];
    if (raw.startsWith("`") && raw.endsWith("`")) {
      tokens.push(
        <code
          key={`c-${key++}`}
          className="rounded bg-[var(--bg-elevated)] px-1 py-0.5 font-mono text-[11px] text-[var(--text-primary)]"
        >
          {raw.slice(1, -1)}
        </code>,
      );
    } else if (raw.startsWith("**") && raw.endsWith("**")) {
      tokens.push(
        <strong key={`b-${key++}`} className="font-semibold text-[var(--text-primary)]">
          {raw.slice(2, -2)}
        </strong>,
      );
    }
    lastIndex = re.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }
  return tokens;
}

export function PackSpecDialog({ open, onOpenChange }: PackSpecDialogProps) {
  const { locale, t } = useI18n();
  const { pushToast } = useSettingsStore();
  const [viewMode, setViewMode] = useState<"rendered" | "raw">("rendered");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const specMarkdown = useMemo(() => getPackSpecMarkdown(locale), [locale]);
  const specJsonExample = useMemo(() => getPackSpecJsonExample(locale), [locale]);
  const blocks = useMemo(() => parseMarkdownBlocks(specMarkdown), [specMarkdown]);

  const copyText = async (key: string, content: string, successMessage: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedKey(key);
      pushToast("success", successMessage);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch (err) {
      pushToast("error", t("packs.spec.copyFailed", { error: formatAppError(err, locale) }));
    }
  };

  const renderBlock = (block: MarkdownBlock, idx: number) => {
    switch (block.type) {
      case "heading":
        if (block.level === 1) {
          return (
            <h1 key={idx} className="text-base font-semibold text-[var(--text-primary)]">
              {renderInlineMarkdown(block.text)}
            </h1>
          );
        }
        if (block.level === 2) {
          return (
            <h2
              key={idx}
              className="mt-5 border-b border-[var(--border-subtle)] pb-1.5 text-sm font-semibold text-[var(--text-primary)]"
            >
              {renderInlineMarkdown(block.text)}
            </h2>
          );
        }
        return (
          <h3 key={idx} className="mt-3.5 text-xs font-semibold text-[var(--text-primary)]">
            {renderInlineMarkdown(block.text)}
          </h3>
        );

      case "blockquote":
        return (
          <blockquote
            key={idx}
            className="rounded-md border-l-2 border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-xs leading-relaxed text-[var(--text-secondary)]"
          >
            {renderInlineMarkdown(block.text)}
          </blockquote>
        );

      case "hr":
        return <hr key={idx} className="my-3 border-[var(--border-subtle)]" />;

      case "paragraph":
        return (
          <p key={idx} className="text-xs leading-relaxed text-[var(--text-secondary)]">
            {renderInlineMarkdown(block.text)}
          </p>
        );

      case "list": {
        const ListTag = block.ordered ? "ol" : "ul";
        return (
          <ListTag
            key={idx}
            className={`space-y-1.5 pl-5 text-xs leading-relaxed text-[var(--text-secondary)] ${
              block.ordered ? "list-decimal" : "list-disc"
            }`}
          >
            {block.items.map((item, itemIdx) => (
              <li
                key={itemIdx}
                style={item.indent > 0 ? { marginLeft: `${item.indent * 16}px` } : undefined}
              >
                {renderInlineMarkdown(item.text)}
              </li>
            ))}
          </ListTag>
        );
      }

      case "table":
        return (
          <div
            key={idx}
            className="overflow-x-auto overscroll-y-auto rounded-lg border border-[var(--border-subtle)]"
          >
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                  {block.headers.map((h, hIdx) => (
                    <th
                      key={hIdx}
                      className="whitespace-nowrap px-3 py-2 font-medium text-[var(--text-primary)]"
                    >
                      {renderInlineMarkdown(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {block.rows.map((row, rIdx) => (
                  <tr key={rIdx} className="bg-[var(--bg-surface)]">
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className="px-3 py-2 align-top leading-relaxed text-[var(--text-secondary)]"
                      >
                        {renderInlineMarkdown(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );

      case "code": {
        const blockKey = `code-${idx}`;
        const copied = copiedKey === blockKey;
        return (
          <div
            key={idx}
            className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5">
              <span className="font-mono text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
                {block.lang || "text"}
              </span>
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    blockKey,
                    block.content,
                    t("packs.spec.copiedSnippet", {
                      lang: block.lang ? block.lang.toUpperCase() : t("packs.spec.codeFallbackLang"),
                    }),
                  )
                }
                className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-[var(--status-success)]" />
                    {t("packs.spec.copiedCode")}
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    {t("packs.spec.copyCode")}
                  </>
                )}
              </button>
            </div>
            <pre className="whitespace-pre-wrap break-words p-3 font-mono text-[11px] leading-relaxed text-[var(--text-primary)]">
              <code>{block.content}</code>
            </pre>
          </div>
        );
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[84vh] max-h-[820px] w-[94vw] max-w-4xl flex-col overflow-hidden p-0">
        <DialogHeader className="mb-0 shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5 pr-12">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-[var(--text-primary)]" />
            <DialogTitle className="text-base">{t("packs.spec.title")}</DialogTitle>
            <Badge>kadro-pack v1</Badge>
          </div>
          <DialogDescription>
            {t("packs.spec.desc")}
          </DialogDescription>
        </DialogHeader>

        {/* Action Toolbar */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-5 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="primary"
              onClick={() =>
                void copyText(
                  "full-spec",
                  specMarkdown,
                  t("packs.spec.copiedFullToast"),
                )
              }
            >
              {copiedKey === "full-spec" ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  {t("packs.spec.copiedFullBtn")}
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  {t("packs.spec.copyFullBtn")}
                </>
              )}
            </Button>

            {specJsonExample ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  void copyText(
                    "json-example",
                    specJsonExample,
                    t("packs.spec.copiedJsonToast"),
                  )
                }
              >
                {copiedKey === "json-example" ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[var(--status-success)]" />
                    {t("packs.spec.copiedJsonBtn")}
                  </>
                ) : (
                  <>
                    <FileJson className="h-3.5 w-3.5" />
                    {t("packs.spec.copyJsonBtn")}
                  </>
                )}
              </Button>
            ) : null}
          </div>

          <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("rendered")}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                viewMode === "rendered"
                  ? "bg-[var(--bg-elevated)] font-medium text-[var(--text-primary)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <FileText className="h-3 w-3" />
              {t("packs.spec.viewRendered")}
            </button>
            <button
              type="button"
              onClick={() => setViewMode("raw")}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                viewMode === "raw"
                  ? "bg-[var(--bg-elevated)] font-medium text-[var(--text-primary)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Code2 className="h-3 w-3" />
              {t("packs.spec.viewRaw")}
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="min-h-0 flex-1 overflow-y-auto bg-[var(--bg-surface)] px-6 py-5">
          {viewMode === "raw" ? (
            <pre className="whitespace-pre-wrap break-words rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 font-mono text-[11px] leading-relaxed text-[var(--text-primary)] select-text">
              {specMarkdown}
            </pre>
          ) : (
            <div className="space-y-3 select-text">
              {blocks.map((block, idx) => renderBlock(block, idx))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
