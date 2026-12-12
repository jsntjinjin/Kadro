import { useMemo } from "react";
import { Check, Palette } from "lucide-react";
import { stylePreviews } from "@/assets/stylePreviews";
import { useI18n } from "@/i18n";
import { localizeRecipeBlockLabel } from "@/i18n/domainHelpers";
import {
  BUILTIN_COLOR_BLOCKS,
  BUILTIN_LAYOUT_BLOCKS,
  BUILTIN_STYLE_BLOCKS,
} from "@/lib/presets";
import { usePackStore } from "@/stores/packStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useStudioStore } from "@/stores/studioStore";
import {
  Badge,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/Primitives";

export function RecipeBar() {
  const { locale, t } = useI18n();
  const { recipeBlocks, setRecipeBlocks } = useStudioStore();
  const { items: packItems } = usePackStore();
  const { recipeBlocks: presetBlocks, initialized } = useSettingsStore();

  const styleOptions = useMemo(() => {
    const base =
      initialized || presetBlocks.length > 0
        ? presetBlocks
            .filter((b) => b.block_type === "style")
            .map((b) => ({
              id: b.id,
              label: b.label,
              displayLabel: localizeRecipeBlockLabel(b.id, b.label, locale),
              prompt: b.prompt,
            }))
        : BUILTIN_STYLE_BLOCKS.map((b) => ({
            ...b,
            displayLabel: localizeRecipeBlockLabel(b.id, b.label, locale),
          }));
    const ext = packItems
      .filter((i) => i.kind === "style_block")
      .map((i) => {
        const displayLabel = t("studio.recipe.extPrefix", { title: i.title });
        return {
          id: i.id,
          label: displayLabel,
          displayLabel,
          prompt: i.prompt_snippet || i.title,
        };
      });
    return [...base, ...ext];
  }, [presetBlocks, initialized, packItems, locale, t]);

  const colorOptions = useMemo(() => {
    const base =
      initialized || presetBlocks.length > 0
        ? presetBlocks
            .filter((b) => b.block_type === "color")
            .map((b) => ({
              id: b.id,
              label: b.label,
              displayLabel: localizeRecipeBlockLabel(b.id, b.label, locale),
              prompt: b.prompt,
              swatch: b.swatch ?? undefined,
            }))
        : BUILTIN_COLOR_BLOCKS.map((b) => ({
            ...b,
            displayLabel: localizeRecipeBlockLabel(b.id, b.label, locale),
          }));
    const ext = packItems
      .filter((i) => i.kind === "color_block")
      .map((i) => {
        const displayLabel = t("studio.recipe.extPrefix", { title: i.title });
        return {
          id: i.id,
          label: displayLabel,
          displayLabel,
          prompt: i.prompt_snippet || i.title,
          swatch: undefined,
        };
      });
    return [...base, ...ext];
  }, [presetBlocks, initialized, packItems, locale, t]);

  const layoutOptions = useMemo(() => {
    const base =
      initialized || presetBlocks.length > 0
        ? presetBlocks
            .filter((b) => b.block_type === "layout")
            .map((b) => ({
              id: b.id,
              label: b.label,
              displayLabel: localizeRecipeBlockLabel(b.id, b.label, locale),
              prompt: b.prompt,
            }))
        : BUILTIN_LAYOUT_BLOCKS.map((b) => ({
            ...b,
            displayLabel: localizeRecipeBlockLabel(b.id, b.label, locale),
          }));
    const ext = packItems
      .filter((i) => i.kind === "layout_block")
      .map((i) => {
        const displayLabel = t("studio.recipe.extPrefix", { title: i.title });
        return {
          id: i.id,
          label: displayLabel,
          displayLabel,
          prompt: i.prompt_snippet || i.title,
        };
      });
    return [...base, ...ext];
  }, [presetBlocks, initialized, packItems, locale, t]);

  const activeBlockCount =
    Number(Boolean(recipeBlocks.style_id)) +
    Number(Boolean(recipeBlocks.color_id)) +
    Number(Boolean(recipeBlocks.layout_id));

  const selectedStyle = styleOptions.find((option) => option.id === recipeBlocks.style_id);
  const selectedColorOption = colorOptions.find((o) => o.id === recipeBlocks.color_id);
  const previewStyles = styleOptions.filter((option) => stylePreviews[`./${option.id}.webp`]);

  const selectStyle = (id: string) => {
    const option = styleOptions.find((item) => item.id === id);
    setRecipeBlocks({
      style_id: option?.id ?? null,
      style_label: option?.label ?? null,
      style_prompt: option?.prompt ?? null,
    });
  };

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Palette className="size-4 text-[var(--accent)]" />
          {t("studio.recipe.title")}
          {activeBlockCount > 0 && (
            <Badge variant="accent">{activeBlockCount}</Badge>
          )}
        </h2>
        <div className="grid max-w-[570px] flex-1 grid-cols-[1.3fr_1fr_1fr] gap-2">
          <div className="min-w-0">
            <Select
              value={recipeBlocks.style_id ?? "__none"}
              onValueChange={selectStyle}
            >
              <SelectTrigger
                aria-label={t("studio.recipe.style")}
                title={selectedStyle?.displayLabel}
                className={recipeBlocks.style_id ? "border-[var(--accent-border)]" : ""}
              >
                <SelectValue placeholder={t("studio.recipe.styleNone")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none">{t("studio.recipe.styleNone")}</SelectItem>
                {styleOptions.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    {o.displayLabel}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="min-w-0">
            <Select
              value={recipeBlocks.color_id ?? "__none"}
              onValueChange={(val) => {
                if (val === "__none") {
                  setRecipeBlocks({ color_id: null, color_label: null, color_prompt: null });
                  return;
                }
                const found = colorOptions.find((o) => o.id === val);
                if (found) {
                  setRecipeBlocks({
                    color_id: found.id,
                    color_label: found.label,
                    color_prompt: found.prompt,
                  });
                }
              }}
            >
              <SelectTrigger aria-label={t("studio.recipe.color")} className={recipeBlocks.color_id ? "border-[var(--accent-border)]" : ""}>
                <span
                  className="mr-2 inline-block size-3 rounded-full align-middle"
                  style={{ background: selectedColorOption?.swatch || "conic-gradient(#ff9674, #f4df82, #67d6bf, #9b9aff, #ff9674)" }}
                />
                <SelectValue>{selectedColorOption?.displayLabel ?? t("studio.recipe.colorNone")}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none">{t("studio.recipe.colorNone")}</SelectItem>
                {colorOptions.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    <span className="inline-flex items-center gap-2">
                      {o.swatch && (
                        <span
                          className="h-3 w-3 shrink-0 rounded-full border border-black/20"
                          style={{ backgroundColor: o.swatch }}
                        />
                      )}
                      <span>{o.displayLabel}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="min-w-0">
            <Select
              value={recipeBlocks.layout_id ?? "__none"}
              onValueChange={(val) => {
                if (val === "__none") {
                  setRecipeBlocks({ layout_id: null, layout_label: null, layout_prompt: null });
                  return;
                }
                const found = layoutOptions.find((o) => o.id === val);
                if (found) {
                  setRecipeBlocks({
                    layout_id: found.id,
                    layout_label: found.label,
                    layout_prompt: found.prompt,
                  });
                }
              }}
            >
              <SelectTrigger aria-label={t("studio.recipe.layout")} className={recipeBlocks.layout_id ? "border-[var(--accent-border)]" : ""}>
                <SelectValue placeholder={t("studio.recipe.layoutNone")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none">{t("studio.recipe.layoutNone")}</SelectItem>
                {layoutOptions.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    {o.displayLabel}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>
      {previewStyles.length > 0 && (
        <div className="grid grid-cols-6 gap-2 xl:gap-3">
          {previewStyles.map((option) => {
            const active = option.id === recipeBlocks.style_id;
            return (
              <button
                key={option.id}
                type="button"
                title={option.displayLabel}
                aria-pressed={active}
                onClick={() => selectStyle(active ? "__none" : option.id)}
                className="group relative h-[clamp(90px,8vw,128px)] cursor-pointer overflow-hidden rounded-lg text-left text-white outline-offset-2 aria-pressed:outline-2 aria-pressed:outline-[var(--accent)]"
              >
                <img
                  src={stylePreviews[`./${option.id}.webp`]}
                  alt=""
                  draggable={false}
                  className="size-full object-cover motion-safe:transition-transform motion-safe:duration-300 group-hover:scale-105"
                />
                <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/90 via-black/55 to-transparent px-2 pt-6 pb-2 text-[11px] leading-tight font-medium xl:px-3 xl:text-xs">
                  <span className="line-clamp-2 break-words">{option.displayLabel}</span>
                </span>
                {active && <Check className="absolute right-2 top-2 size-5 rounded-full bg-[var(--cta-bg)] p-1 stroke-3 text-[var(--cta-text)]" />}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
