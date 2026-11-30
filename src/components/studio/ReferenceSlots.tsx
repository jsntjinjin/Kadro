import { open } from "@tauri-apps/plugin-dialog";
import { Eye, FolderPlus, Loader2, ShieldCheck, Trash2, Upload } from "lucide-react";
import { REFERENCE_ROLE_LABELS } from "@/lib/presets";
import { api, packThumbUrl, vaultAssetUrl } from "@/lib/tauri-api";
import { useSettingsStore } from "@/stores/settingsStore";
import { useStudioStore } from "@/stores/studioStore";
import type { ReferenceImageSlot, ReferenceRole } from "@/types";
import { Button } from "@/components/ui/Button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/Primitives";

function slotPreviewUrl(slot: ReferenceImageSlot): string {
  if (slot.source === "pack" && slot.pack_id && slot.pack_item_id) {
    return packThumbUrl(slot.pack_id, slot.pack_item_id);
  }
  const idx = slot.local_path.indexOf("/vault/");
  if (idx >= 0) {
    return vaultAssetUrl(slot.local_path.slice(idx + "/vault/".length));
  }
  const winIdx = slot.local_path.indexOf("\\vault\\");
  if (winIdx >= 0) {
    return vaultAssetUrl(slot.local_path.slice(winIdx + "\\vault\\".length).replace(/\\/g, "/"));
  }
  return vaultAssetUrl(slot.local_path);
}

export function ReferenceSlots() {
  const {
    referenceImages,
    identityGuardEnabled,
    reversingSlotId,
    addReferenceSlot,
    updateReferenceRole,
    removeReferenceSlot,
    setIdentityGuardEnabled,
    reversePrompt,
    setPackDrawerOpen,
  } = useStudioStore();
  const { pushToast } = useSettingsStore();

  const handlePickFiles = async () => {
    try {
      const selected = await open({
        multiple: true,
        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
      });
      if (!selected) return;
      const paths = Array.isArray(selected) ? selected : [selected];
      for (const p of paths) {
        const slot = await api.importReferenceImage(p, "general");
        addReferenceSlot(slot);
      }
    } catch (err) {
      pushToast("error", `导入参考图失败: ${String(err)}`);
    }
  };

  return (
    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="text-xs font-medium text-[var(--text-secondary)]">
            参考图槽位 ({referenceImages.length})
          </span>
          <div className="flex items-center gap-1.5">
            <Switch
              checked={identityGuardEnabled}
              onCheckedChange={setIdentityGuardEnabled}
            />
            <span className="text-xs text-[var(--text-secondary)]">主体守卫 (identityGuard)</span>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex text-[var(--text-muted)] cursor-help">
                  <ShieldCheck className="h-3.5 w-3.5" />
                </span>
              </TooltipTrigger>
              <TooltipContent>
                开启后，当存在多张带角色标记的参考图（如「主体」+「姿势」+「服装」）时，自动向生图与润色模型注入身份防串扰约束。
              </TooltipContent>
            </Tooltip>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => setPackDrawerOpen(true)}>
            <FolderPlus className="h-3.5 w-3.5" />
            从外挂素材包挑选
          </Button>
          <Button size="sm" variant="secondary" onClick={() => void handlePickFiles()}>
            <Upload className="h-3.5 w-3.5" />
            上传本地参考图
          </Button>
        </div>
      </div>

      {referenceImages.length === 0 ? (
        <div className="flex items-center justify-center rounded-md border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 py-5 text-xs text-[var(--text-muted)]">
          暂无参考图。纯文生图可直接生成；需要垫图、换姿势/穿搭或看图反推 Prompt 时可点击上方添加。
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {referenceImages.map((slot, idx) => (
            <div
              key={slot.id}
              className="flex items-center gap-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2"
            >
              <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                <img
                  src={slotPreviewUrl(slot)}
                  alt={slot.label}
                  className="h-full w-full object-cover"
                />
                <span className="absolute left-1 top-1 rounded bg-black/75 px-1 text-[10px] font-medium text-white">
                  #{idx + 1}
                </span>
              </div>

              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                  {slot.label}
                </div>

                <Select
                  value={slot.role}
                  onValueChange={(val) => updateReferenceRole(slot.id, val as ReferenceRole)}
                >
                  <SelectTrigger className="h-7 text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(REFERENCE_ROLE_LABELS) as ReferenceRole[]).map((r) => (
                      <SelectItem key={r} value={r}>
                        {REFERENCE_ROLE_LABELS[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 px-1.5 text-[11px]"
                    disabled={reversingSlotId === slot.id}
                    onClick={() => void reversePrompt(slot)}
                  >
                    {reversingSlotId === slot.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Eye className="h-3 w-3" />
                    )}
                    反推词
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 px-1.5 text-[11px] text-[var(--status-danger)]"
                    onClick={() => removeReferenceSlot(slot.id)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
