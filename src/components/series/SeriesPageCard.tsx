import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  ArrowDown,
  ArrowUp,
  FolderPlus,
  History,
  Loader2,
  Maximize2,
  Play,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { PAGE_ROLE_LABELS } from "@/lib/presets";
import { api, packThumbUrl, vaultAssetUrl } from "@/lib/tauri-api";
import { cn } from "@/lib/utils";
import { parseJsonSafe, useSeriesStore } from "@/stores/seriesStore";
import { useSettingsStore } from "@/stores/settingsStore";
import type { ReferenceImageSlot, SeriesPage, SeriesPageAsset } from "@/types";
import { Button } from "@/components/ui/Button";
import {
  Badge,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/Primitives";

function refThumbUrl(slot: ReferenceImageSlot): string {
  if (slot.source === "pack" && slot.pack_id && slot.pack_item_id) {
    return packThumbUrl(slot.pack_id, slot.pack_item_id);
  }
  const idx = slot.local_path.indexOf("/vault/");
  if (idx >= 0) return vaultAssetUrl(slot.local_path.slice(idx + "/vault/".length));
  return vaultAssetUrl(slot.local_path);
}

const STATUS_BADGE: Record<string, { label: string; variant: "neutral" | "warning" | "success" | "danger" }> = {
  pending: { label: "待生成", variant: "neutral" },
  running: { label: "生成中", variant: "warning" },
  succeeded: { label: "已完成", variant: "success" },
  failed: { label: "失败", variant: "danger" },
  cancelled: { label: "已取消", variant: "neutral" },
};

export function SeriesPageCard({
  page,
  total,
  onRequestDeleteHistoryAsset,
  onRequestDeletePage,
}: {
  page: SeriesPage;
  total: number;
  onRequestDeleteHistoryAsset?: (page: SeriesPage, asset: SeriesPageAsset) => void;
  onRequestDeletePage?: (page: SeriesPage) => void;
}) {
  const {
    savePage,
    deletePage,
    movePage,
    addPageRef,
    removePageRef,
    generateSinglePage,
    setPageActiveAsset,
    setPackPickerTarget,
    setLightboxUrl,
  } = useSeriesStore();
  const { pushToast } = useSettingsStore();

  const [title, setTitle] = useState(page.title);
  const [copyText, setCopyText] = useState(page.copy_text);
  const [prompt, setPrompt] = useState(page.prompt);
  const [role, setRole] = useState(page.page_role);

  useEffect(() => {
    setTitle(page.title);
    setCopyText(page.copy_text);
    setPrompt(page.prompt);
    setRole(page.page_role);
  }, [page.id, page.title, page.copy_text, page.prompt, page.page_role]);

  const pageRefs = parseJsonSafe<ReferenceImageSlot[]>(page.page_refs_json, []);
  const statusInfo = STATUS_BADGE[page.status] ?? STATUS_BADGE.pending;
  const historyAssets = page.history_assets ?? [];

  const commitEdits = (nextRole?: string) => {
    const r = nextRole ?? role;
    if (
      title === page.title &&
      copyText === page.copy_text &&
      prompt === page.prompt &&
      r === page.page_role
    ) {
      return;
    }
    void savePage({
      ...page,
      title,
      copy_text: copyText,
      prompt,
      page_role: r,
    });
  };

  const handleUploadPageRef = async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
      });
      if (typeof selected === "string") {
        const slot = await api.importReferenceImage(selected, "pose");
        await addPageRef(page.id, slot);
      }
    } catch (err) {
      pushToast("error", `导入参考图失败: ${String(err)}`);
    }
  };

  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">
            #{String(page.page_index + 1).padStart(2, "0")}
          </span>
          <div className="w-28">
            <Select
              value={role}
              onValueChange={(v) => {
                setRole(v);
                commitEdits(v);
              }}
            >
              <SelectTrigger className="h-6 text-[11px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(PAGE_ROLE_LABELS).map(([k, label]) => (
                  <SelectItem key={k} value={k}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
        </div>

        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            className="h-6 w-6"
            disabled={page.page_index === 0}
            onClick={() => void movePage(page.id, -1)}
            title="前移"
          >
            <ArrowUp className="h-3 w-3" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="h-6 w-6"
            disabled={page.page_index >= total - 1}
            onClick={() => void movePage(page.id, 1)}
            title="后移"
          >
            <ArrowDown className="h-3 w-3" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="h-6 w-6 text-[var(--status-danger)]"
            onClick={() => (onRequestDeletePage ? onRequestDeletePage(page) : void deletePage(page.id))}
            title="删除该页"
          >
            <Trash2 className="h-3 w-3" />
          </Button>
        </div>
      </div>

      {/* Preview Box (natural aspect ratio masonry) */}
      <div className="relative overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
        {page.status === "running" ? (
          <div className="flex min-h-36 flex-col items-center justify-center gap-2 text-xs text-[var(--text-secondary)]">
            <Loader2 className="h-5 w-5 animate-spin" />
            <span>正在生成该页...</span>
          </div>
        ) : page.thumb_path ? (
          <>
            <img
              src={vaultAssetUrl(page.thumb_path)}
              alt={page.title}
              loading="lazy"
              onClick={() =>
                page.file_path && setLightboxUrl(vaultAssetUrl(page.file_path))
              }
              className="block h-auto w-full cursor-zoom-in"
            />
            {page.file_path && (
              <button
                type="button"
                onClick={() => setLightboxUrl(vaultAssetUrl(page.file_path!))}
                className="absolute right-2 top-2 rounded bg-black/70 p-1 text-white cursor-pointer"
                title="查看大图"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            )}
          </>
        ) : (
          <div className="flex min-h-32 items-center justify-center px-4 text-center text-[11px] text-[var(--text-muted)]">
            {page.error_message ? (
              <span className="text-[var(--status-danger)]">{page.error_message}</span>
            ) : (
              "待生成预览"
            )}
          </div>
        )}
      </div>

      {/* Historical Versions Strip for this Page Item */}
      {historyAssets.length > 0 && (
        <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-3 py-2">
          <div className="mb-1.5 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1">
              <History className="h-3 w-3" />
              本页历史出图 ({historyAssets.length})
            </span>
            <span>点击切换当前选用</span>
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {historyAssets.map((hist, idx) => {
              const isActive = hist.asset_id === page.asset_id;
              const ver = historyAssets.length - idx;
              return (
                <div
                  key={hist.asset_id}
                  onClick={() => void setPageActiveAsset(page.id, hist.asset_id)}
                  className={cn(
                    "group relative h-11 w-11 shrink-0 overflow-hidden rounded border cursor-pointer",
                    isActive
                      ? "border-[var(--cta-bg)] ring-1 ring-[var(--cta-bg)]"
                      : "border-[var(--border-subtle)] opacity-75 hover:opacity-100",
                  )}
                  title={`版本 v${ver}${isActive ? " (当前选用)" : ""}`}
                >
                  <img
                    src={vaultAssetUrl(hist.thumb_path)}
                    alt={`v${ver}`}
                    className="h-full w-full object-cover"
                  />
                  <span className="absolute bottom-0 left-0 bg-black/75 px-1 text-[9px] text-white">
                    v{ver}
                  </span>
                  {onRequestDeleteHistoryAsset && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRequestDeleteHistoryAsset(page, hist);
                      }}
                      className="absolute right-0 top-0 rounded-bl bg-black/80 p-0.5 text-white opacity-0 transition-opacity group-hover:opacity-100 hover:bg-[var(--status-danger)] cursor-pointer"
                      title="删除此版本"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Editable Content */}
      <div className="flex flex-1 flex-col gap-2.5 p-3 text-xs">
        <div>
          <label className="mb-1 block text-[10px] text-[var(--text-muted)]">页面标题</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => commitEdits()}
            className="h-7 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 text-xs"
          />
        </div>

        <div>
          <label className="mb-1 block text-[10px] text-[var(--text-muted)]">
            画面内文案（可选，将要求模型精准渲染）
          </label>
          <input
            value={copyText}
            onChange={(e) => setCopyText(e.target.value)}
            onBlur={() => commitEdits()}
            placeholder="例如：01 侧身微仰抬头看镜头"
            className="h-7 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 text-xs"
          />
        </div>

        <div>
          <label className="mb-1 block text-[10px] text-[var(--text-muted)]">本页场景 Prompt</label>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onBlur={() => commitEdits()}
            rows={6}
            className="min-h-[124px] w-full resize-y rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2 font-mono text-[11px] leading-relaxed"
          />
        </div>

        {/* Page Specific References */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-[var(--text-muted)]">
              本页专属参考图 ({pageRefs.length})
            </span>
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="ghost"
                className="h-6 px-1.5 text-[10px]"
                onClick={() => setPackPickerTarget({ type: "page", pageId: page.id })}
              >
                <FolderPlus className="h-3 w-3" />
                素材包
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-6 px-1.5 text-[10px]"
                onClick={() => void handleUploadPageRef()}
              >
                <Upload className="h-3 w-3" />
                上传
              </Button>
            </div>
          </div>

          {pageRefs.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {pageRefs.map((slot) => (
                <div
                  key={slot.id}
                  className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-0.5 pl-1 pr-1.5 text-[10px]"
                >
                  <img
                    src={refThumbUrl(slot)}
                    alt={slot.label}
                    className="h-5 w-5 rounded-xs object-cover"
                  />
                  <span className="max-w-20 truncate">{slot.label}</span>
                  <button
                    type="button"
                    onClick={() => void removePageRef(page.id, slot.id)}
                    className="text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Footer CTA */}
      <div className="border-t border-[var(--border-subtle)] p-2.5">
        <Button
          size="sm"
          variant="secondary"
          className="w-full"
          disabled={page.status === "running"}
          onClick={() => void generateSinglePage(page.id)}
        >
          <Play className="h-3 w-3" />
          {page.status === "succeeded" ? "重新生成该页" : "生成该页"}
        </Button>
      </div>
    </div>
  );
}
