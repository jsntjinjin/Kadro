import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Plus, Tag } from "lucide-react";
import { useI18n } from "@/i18n";
import { formatAppError } from "@/i18n/errorTranslator";
import { formatAuxImageLabel, formatPackRole, parsePackItemMetaEntries } from "@/lib/packMeta";
import { packImageUrl } from "@/lib/tauri-api";
import { useSettingsStore } from "@/stores/settingsStore";
import type { PackItem } from "@/types";
import { Button } from "@/components/ui/Button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Badge } from "@/components/ui/Primitives";

interface PackItemDetailDialogProps {
  item: PackItem | null;
  onClose: () => void;
  onInject?: (item: PackItem) => void;
  injectLabel?: string;
  onSelectTag?: (tag: string) => void;
}

export function PackItemDetailDialog({
  item,
  onClose,
  onInject,
  injectLabel,
  onSelectTag,
}: PackItemDetailDialogProps) {
  const { locale, t } = useI18n();
  const effectiveInjectLabel = injectLabel ?? t("packs.detail.useImage");
  const [activeRelPath, setActiveRelPath] = useState("");
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  useEffect(() => {
    setActiveRelPath(item?.image_rel_path ?? "");
    setCopiedPrompt(false);
  }, [item?.id, item?.image_rel_path]);

  const galleryImages = useMemo(() => {
    if (!item) return [];
    const list: Array<{ relPath: string; label: string }> = [];
    if (item.image_rel_path) {
      list.push({
        relPath: item.image_rel_path,
        label: item.subcategory
          ? t("packs.detail.mainImageSub", { sub: item.subcategory })
          : t("packs.detail.mainImage"),
      });
    }
    item.aux_images.forEach((relPath, idx) => {
      if (relPath && relPath !== item.image_rel_path) {
        list.push({ relPath, label: formatAuxImageLabel(relPath, idx, locale) });
      }
    });
    return list;
  }, [item, locale, t]);

  const metaEntries = useMemo(
    () => (item ? parsePackItemMetaEntries(item, locale) : []),
    [item, locale],
  );

  const activeEntry =
    galleryImages.find((g) => g.relPath === activeRelPath) ?? galleryImages[0] ?? null;

  const handleCopyPrompt = async () => {
    if (!item?.prompt_snippet) return;
    try {
      await navigator.clipboard.writeText(item.prompt_snippet);
      setCopiedPrompt(true);
      useSettingsStore.getState().pushToast("success", t("packs.detail.copiedPrompt"));
      setTimeout(() => setCopiedPrompt(false), 1600);
    } catch (err) {
      useSettingsStore
        .getState()
        .pushToast("error", t("packs.detail.copyFailed", { error: formatAppError(err, locale) }));
    }
  };

  const handleInject = () => {
    if (!item || !onInject) return;
    if (activeRelPath && activeRelPath !== item.image_rel_path) {
      const label = activeEntry ? `${item.title} · ${activeEntry.label}` : item.title;
      onInject({
        ...item,
        id: "",
        image_rel_path: activeRelPath,
        title: label,
      });
      return;
    }
    onInject(item);
  };

  return (
    <Dialog
      open={Boolean(item)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="flex h-[80vh] max-h-[720px] w-[92vw] max-w-3xl flex-col overflow-hidden p-0">
        {item ? (
          <>
            <DialogHeader className="mb-0 shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3 pr-12">
              <DialogTitle className="truncate text-base">{item.title}</DialogTitle>
              <DialogDescription className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <Badge>{formatPackRole(item.role, locale)}</Badge>
                {item.category ? <Badge>{item.category}</Badge> : null}
                {item.subcategory ? <Badge>{item.subcategory}</Badge> : null}
                {item.is_nsfw ? (
                  <Badge className="border-[var(--status-danger)]/40 text-[var(--status-danger)]">
                    NSFW
                  </Badge>
                ) : null}
              </DialogDescription>
            </DialogHeader>

            <div className="grid min-h-0 flex-1 overflow-hidden md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
              {/* Left: Full Image & Aux Switcher */}
              <div className="flex min-h-0 flex-col gap-2.5 overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 md:border-b-0 md:border-r">
                <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2">
                  {activeRelPath ? (
                    <img
                      src={packImageUrl(item.pack_id, activeRelPath)}
                      alt={item.title}
                      className="max-h-full max-w-full rounded object-contain"
                    />
                  ) : (
                    <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                      {item.prompt_snippet || item.title}
                    </div>
                  )}
                </div>

                {galleryImages.length > 1 ? (
                  <div className="flex shrink-0 flex-wrap gap-1.5">
                    {galleryImages.map((g) => {
                      const active = g.relPath === activeRelPath;
                      return (
                        <button
                          key={g.relPath}
                          type="button"
                          onClick={() => setActiveRelPath(g.relPath)}
                          className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-colors cursor-pointer ${
                            active
                              ? "border-[var(--border-strong)] bg-[var(--bg-elevated)] font-medium text-[var(--text-primary)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                          }`}
                        >
                          <img
                            src={packImageUrl(item.pack_id, g.relPath)}
                            alt={g.label}
                            className="h-6 w-6 rounded object-cover"
                          />
                          <span>{g.label}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>

              {/* Right: Structured Metadata, Tags, Prompt Snippet */}
              <div className="flex min-h-0 flex-col overflow-hidden bg-[var(--bg-surface)]">
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
                  {metaEntries.length > 0 ? (
                    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                      <div className="mb-2 text-[11px] font-medium text-[var(--text-secondary)]">
                        {t("packs.detail.metaTitle")}
                      </div>
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                        {metaEntries.map((entry) => (
                          <div key={entry.label} className="min-w-0">
                            <dt className="text-[10px] text-[var(--text-muted)]">{entry.label}</dt>
                            <dd
                              className="truncate font-medium text-[var(--text-primary)]"
                              title={entry.value}
                            >
                              {entry.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ) : null}

                  {item.tags.length > 0 ? (
                    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                      <div className="mb-2 flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)]">
                        <Tag className="h-3 w-3" />
                        {t("packs.detail.tagsTitle", { count: item.tags.length })}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {item.tags.map((tag) =>
                          onSelectTag ? (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => {
                                onSelectTag(tag);
                                onClose();
                              }}
                              className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
                              title={t("packs.card.filterByTag", { tag })}
                            >
                              {tag}
                            </button>
                          ) : (
                            <Badge key={tag} className="text-[11px]">
                              {tag}
                            </Badge>
                          ),
                        )}
                      </div>
                    </div>
                  ) : null}

                  {item.prompt_snippet ? (
                    <div className="flex flex-col rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                          {t("packs.detail.promptTitle")}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyPrompt()}
                          className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          {copiedPrompt ? (
                            <>
                              <Check className="h-3 w-3 text-[var(--status-success)]" />
                              {t("packs.detail.copied")}
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              {t("packs.detail.copy")}
                            </>
                          )}
                        </button>
                      </div>
                      <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-[var(--text-primary)]">
                        {item.prompt_snippet}
                      </p>
                    </div>
                  ) : null}
                </div>

                {onInject ? (
                  <div className="flex shrink-0 justify-end gap-2 border-t border-[var(--border-subtle)] p-3.5">
                    <Button variant="secondary" size="sm" onClick={onClose}>
                      {t("packs.detail.close")}
                    </Button>
                    <Button variant="primary" size="sm" onClick={handleInject}>
                      <Plus className="h-3.5 w-3.5" />
                      {activeRelPath && activeRelPath !== item.image_rel_path && activeEntry
                        ? t("packs.detail.useImageSub", {
                            label: effectiveInjectLabel,
                            sub: activeEntry.label,
                          })
                        : effectiveInjectLabel}
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
