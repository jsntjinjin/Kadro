import { useEffect, useRef, useState } from "react";
import { AlertCircle, Loader2, MessageSquarePlus, Plus, Send, Square, Trash2 } from "lucide-react";
import { useI18n } from "@/i18n";
import { useSettingsStore } from "@/stores/settingsStore";
import { useStudioStore } from "@/stores/studioStore";
import { Button } from "@/components/ui/Button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  SheetContent,
} from "@/components/ui/Dialog";

export function PolishDrawer() {
  const { t } = useI18n();
  const {
    polishDrawerOpen,
    setPolishDrawerOpen,
    refinedPrompt,
    rawPrompt,
    polishTurns,
    activeStreamId,
    streamingText,
    startPolish,
    cancelStream,
  } = useStudioStore();

  const { pushToast } = useSettingsStore();
  const [input, setInput] = useState("");
  const [inlineHint, setInlineHint] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const isStreaming = Boolean(activeStreamId);
  const hasBasePrompt = Boolean(refinedPrompt.trim() || rawPrompt.trim());

  const quickRevisions = [
    t("studio.polish.quick1"),
    t("studio.polish.quick2"),
    t("studio.polish.quick3"),
    t("studio.polish.quick4"),
  ];

  useEffect(() => {
    if (hasBasePrompt && inlineHint) {
      setInlineHint(null);
    }
  }, [hasBasePrompt, inlineHint]);

  useEffect(() => {
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [polishTurns.length, streamingText, isStreaming]);

  const handleSend = async (text?: string) => {
    const q = (text ?? input).trim();
    if (!q || isStreaming) return;
    if (!hasBasePrompt) {
      setInlineHint(t("studio.polish.needBaseInline"));
      pushToast("error", t("studio.toast.enterIdeaOrPrompt"));
      return;
    }
    setInlineHint(null);
    setInput("");
    await startPolish(q);
  };

  const clearTurns = () => {
    useStudioStore.setState({ polishTurns: [] });
  };

  return (
    <Dialog
      open={polishDrawerOpen}
      onOpenChange={(open) => {
        if (!open) setInlineHint(null);
        setPolishDrawerOpen(open);
      }}
    >
      <SheetContent>
        <DialogHeader icon={MessageSquarePlus}>
          <DialogTitle>{t("studio.polish.title")}</DialogTitle>
          <DialogDescription className="sr-only">{t("studio.polish.desc")}</DialogDescription>
        </DialogHeader>

        <div className="dialog-body flex flex-1 flex-col gap-4">
          <div className="shrink-0">
            <div className="mb-2 text-sm font-semibold">
              {t("studio.polish.currentLabel")}
            </div>
            {hasBasePrompt ? (
              <p className="max-h-32 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-secondary)]">
                {refinedPrompt || rawPrompt}
              </p>
            ) : (
              <p className="text-xs leading-relaxed text-[var(--status-warning)]">
                {t("studio.polish.missingBase")}
              </p>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap gap-2">
            {quickRevisions.map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={isStreaming || !hasBasePrompt}
                title={!hasBasePrompt ? t("studio.polish.needBaseTitle") : undefined}
                onClick={() => void handleSend(preset)}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Plus className="size-3 shrink-0" />{preset}
              </button>
            ))}
          </div>

          <div ref={listRef} className="min-h-28 flex-1 space-y-4 overflow-y-auto border-t border-[var(--border-subtle)] pt-4">
            {polishTurns.length === 0 && !isStreaming ? (
              <p className="py-8 text-center text-xs text-[var(--text-muted)]">
                {t("studio.polish.empty")}
              </p>
            ) : (
              <>
                {polishTurns.map((turn, i) => (
                  <div
                    key={`${turn.created_at}-${i}`}
                    className={
                      turn.role === "user"
                        ? "ml-8 rounded-lg bg-[var(--accent-soft)] p-3 leading-relaxed"
                        : "mr-8 rounded-lg bg-[var(--bg-elevated)] p-3 leading-relaxed"
                    }
                  >
                    <div className="mb-1 text-[10px] font-medium text-[var(--text-muted)]">
                      {turn.role === "user"
                        ? i === 0
                          ? t("studio.polish.roleInitUser")
                          : t("studio.polish.roleNextUser")
                        : i === 1
                          ? t("studio.polish.roleInitAssistant")
                          : t("studio.polish.roleNextAssistant")}
                    </div>
                    <div className="whitespace-pre-wrap">{turn.content}</div>
                  </div>
                ))}

                {isStreaming && (
                  <div className="mr-8 rounded-lg border border-[var(--accent-border)] bg-[var(--bg-elevated)] p-3 leading-relaxed">
                    <div className="mb-1 inline-flex items-center gap-1.5 text-[10px] font-medium text-[var(--accent)]">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      {t("studio.polish.generating")}
                    </div>
                    <div className="whitespace-pre-wrap">
                      {streamingText || t("studio.polish.thinking")}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        <div className="shrink-0 border-t border-[var(--border-subtle)] px-5 py-4">
          {inlineHint && (
            <div className="mb-2 flex items-start gap-1.5 rounded-lg border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-2.5 py-2 text-[11px] leading-snug text-[var(--status-warning)]">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{inlineHint}</span>
            </div>
          )}
          <div className="flex items-center gap-2">
            <Button size="icon" variant="ghost" aria-label={t("studio.polish.clearHistory")} title={t("studio.polish.clearHistory")} onClick={clearTurns} disabled={isStreaming || polishTurns.length === 0}>
              <Trash2 className="size-4" />
            </Button>
            <input
              type="text"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                if (inlineHint) setInlineHint(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={
                hasBasePrompt
                  ? t("studio.polish.placeholderReady")
                  : t("studio.polish.placeholderEmpty")
              }
              className="atelier-input h-10 flex-1 px-3"
            />
            {isStreaming ? (
              <Button size="icon" className="size-10" variant="danger" aria-label={t("studio.workbench.stopStream")} title={t("studio.workbench.stopStream")} onClick={() => void cancelStream()}>
                <Square className="h-3.5 w-3.5 fill-current" />
              </Button>
            ) : (
              <Button size="icon" className="size-10" variant="primary" aria-label={t("studio.polish.send")} title={t("studio.polish.send")} onClick={() => void handleSend()}>
                <Send className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      </SheetContent>
    </Dialog>
  );
}
