import { useEffect, useRef, useState } from "react";
import { AlertCircle, Loader2, Send, Square, Trash2 } from "lucide-react";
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

const QUICK_REVISIONS = [
  "镜头拉远改为中景全身构图",
  "顶部预留干净留白区域方便放海报标题",
  "改为低角度仰拍，增强戏剧感",
  "光影更柔和温暖，减弱对比度",
];

export function PolishDrawer() {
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
      const msg = "请先在创作台输入「原始想法」或「生图 Prompt」，再进行多轮微调";
      setInlineHint(msg);
      pushToast("error", "请先在创作台输入「原始想法」或「生图 Prompt」");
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
        <DialogHeader className="border-b border-[var(--border-subtle)] p-4">
          <DialogTitle>多轮对话微调 Prompt</DialogTitle>
          <DialogDescription>
            基于当前 Prompt 增量修订细节，修改结果会实时同步到主工作台。
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
            <div className="mb-1 text-[11px] font-medium text-[var(--text-muted)]">
              当前工作台 Prompt
            </div>
            {hasBasePrompt ? (
              <p className="max-h-32 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-secondary)]">
                {refinedPrompt || rawPrompt}
              </p>
            ) : (
              <p className="text-xs leading-relaxed text-[var(--status-warning)]">
                尚未填写原始想法或生图 Prompt，请先在创作台输入画面想法后再微调。
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {QUICK_REVISIONS.map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={isStreaming || !hasBasePrompt}
                title={!hasBasePrompt ? "请先在创作台输入原始想法" : undefined}
                onClick={() => void handleSend(preset)}
                className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer disabled:cursor-not-allowed disabled:opacity-45"
              >
                + {preset}
              </button>
            ))}
          </div>

          <div ref={listRef} className="flex-1 space-y-2.5 overflow-y-auto pr-1">
            {polishTurns.length === 0 && !isStreaming ? (
              <p className="py-8 text-center text-xs text-[var(--text-muted)]">
                发送一条修改要求开始微调，例如「把背景换成清晨薄雾森林」
              </p>
            ) : (
              <>
                {polishTurns.map((t, i) => (
                  <div
                    key={`${t.created_at}-${i}`}
                    className={
                      t.role === "user"
                        ? "ml-6 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2.5 text-xs"
                        : "mr-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]"
                    }
                  >
                    <div className="mb-1 text-[10px] text-[var(--text-muted)]">
                      {t.role === "user"
                        ? i === 0
                          ? "初始想法 / 指令"
                          : "你的修改指令"
                        : i === 1
                          ? "AI 完善后 Prompt"
                          : "更新后 Prompt"}
                    </div>
                    <div className="whitespace-pre-wrap">{t.content}</div>
                  </div>
                ))}

                {isStreaming && (
                  <div className="mr-4 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--text-primary)]">
                    <div className="mb-1 inline-flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      正在生成...
                    </div>
                    <div className="whitespace-pre-wrap">
                      {streamingText || "正在思考并生成 Prompt..."}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        <div className="border-t border-[var(--border-subtle)] p-3">
          {inlineHint && (
            <div className="mb-2 flex items-start gap-1.5 rounded-md border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-2.5 py-2 text-[11px] leading-snug text-[var(--status-warning)]">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{inlineHint}</span>
            </div>
          )}
          <div className="mb-2 flex justify-between">
            <Button size="sm" variant="ghost" onClick={clearTurns} disabled={polishTurns.length === 0}>
              <Trash2 className="h-3 w-3" />
              清空对话记录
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
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={
                hasBasePrompt
                  ? "输入微调指令，按 Enter 发送..."
                  : "请先在创作台输入原始想法，再发送微调指令..."
              }
              className="h-9 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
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
