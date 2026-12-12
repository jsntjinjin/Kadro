import { useEffect, useRef, useState } from "react";
import { AlertCircle, Loader2, Send, Square, Trash2 } from "lucide-react";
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
        <DialogHeader className="atelier-header mb-0 p-4 pr-12">
          <DialogTitle>{t("studio.polish.title")}</DialogTitle>
          <DialogDescription>{t("studio.polish.desc")}</DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/80 p-3">
            <div className="mb-1 text-[11px] font-medium text-[var(--text-muted)]">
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

          <div className="flex flex-wrap gap-1.5">
            {quickRevisions.map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={isStreaming || !hasBasePrompt}
                title={!hasBasePrompt ? t("studio.polish.needBaseTitle") : undefined}
                onClick={() => void handleSend(preset)}
                className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] cursor-pointer disabled:cursor-not-allowed disabled:opacity-45"
              >
                + {preset}
              </button>
            ))}
          </div>

          <div ref={listRef} className="flex-1 space-y-2.5 overflow-y-auto pr-1">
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
                        ? "ml-6 rounded-2xl border border-[var(--accent-border)] bg-[var(--accent-soft)] p-3 text-xs text-[var(--text-primary)]"
                        : "mr-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]"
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
                  <div className="mr-4 rounded-2xl border border-[var(--accent-border)] bg-[var(--bg-canvas)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-primary)] shadow-[0_0_0_2px_var(--accent-soft)]">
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

        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
          {inlineHint && (
            <div className="mb-2 flex items-start gap-1.5 rounded-xl border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-2.5 py-2 text-[11px] leading-snug text-[var(--status-warning)]">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{inlineHint}</span>
            </div>
          )}
          <div className="mb-2 flex justify-between">
            <Button size="sm" variant="ghost" onClick={clearTurns} disabled={isStreaming || polishTurns.length === 0}>
              <Trash2 className="h-3 w-3" />
              {t("studio.polish.clearHistory")}
            </Button>
          </div>
          <div className="flex gap-2">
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
              className="atelier-input h-9 flex-1 rounded-xl px-3 text-xs placeholder:text-[var(--text-muted)]"
            />
            {isStreaming ? (
              <Button size="md" variant="danger" onClick={() => void cancelStream()}>
                <Square className="h-3.5 w-3.5 fill-current" />
              </Button>
            ) : (
              <Button size="md" variant="primary" onClick={() => void handleSend()}>
                <Send className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      </SheetContent>
    </Dialog>
  );
}
