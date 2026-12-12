import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  FolderInput,
  FolderOpen,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Server,
  SlidersHorizontal,
  Trash2,
  Zap,
} from "lucide-react";
import { stylePreviews } from "@/assets/stylePreviews";
import { useI18n } from "@/i18n";
import {
  localizeProviderPreset,
  localizeRecipeBlockLabel,
  localizeTemplate,
} from "@/i18n/domainHelpers";
import { formatAppError } from "@/i18n/errorTranslator";
import { PROVIDER_PRESETS } from "@/lib/presets";
import { api } from "@/lib/tauri-api";
import { useGalleryStore } from "@/stores/galleryStore";
import { useInspirationStore } from "@/stores/inspirationStore";
import { usePackStore } from "@/stores/packStore";
import { useSeriesStore } from "@/stores/seriesStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useStudioStore } from "@/stores/studioStore";
import type {
  EditTransport,
  ImageProtocol,
  ModelInput,
  ModelRole,
  PromptTemplateInput,
  Provider,
  RecipeBlockPreset,
  RecipeBlockPresetInput,
  RecipeBlockType,
  RemoteModelInfo,
  TargetLang,
  UiFontSize,
  UiLanguage,
} from "@/types";
import { Button } from "@/components/ui/Button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import {
  Badge,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/Primitives";

export function SettingsView() {
  const { locale, t } = useI18n();
  const {
    providers,
    models,
    templates,
    recipeBlocks,
    settings,
    dataDirPath,
    storageInfo,
    switchingStorage,
    saveProvider,
    deleteProvider,
    saveModel,
    deleteModel,
    updateSettings,
    saveTemplate,
    deleteTemplate,
    saveRecipeBlock,
    deleteRecipeBlock,
    setCustomStorageDir,
    resetStorageDirToDefault,
    pushToast,
  } = useSettingsStore();
  const { syncDefaultModels } = useStudioStore();

  // Provider form dialog state
  const [providerDialog, setProviderDialog] = useState(false);
  const [pId, setPId] = useState<string | null>(null);
  const [pName, setPName] = useState("");
  const [pPreset, setPPreset] = useState("openai");
  const [pUrl, setPUrl] = useState("https://api.openai.com/v1");
  const [pKey, setPKey] = useState("");
  const [pHeaders, setPHeaders] = useState("{}");

  // Fetch models modal state
  const [fetchModalProvider, setFetchModalProvider] = useState<Provider | null>(null);
  const [remoteModels, setRemoteModels] = useState<RemoteModelInfo[]>([]);
  const [fetchingRemote, setFetchingRemote] = useState(false);

  // Manual add model modal state
  const [modelDialog, setModelDialog] = useState(false);
  const [mProviderId, setMProviderId] = useState("");
  const [mModelId, setMModelId] = useState("");
  const [mDisplayName, setMDisplayName] = useState("");
  const [mRole, setMRole] = useState<ModelRole>("image_gen");
  const [mVision, setMVision] = useState(false);
  const [mEdit, setMEdit] = useState(true);
  const [mProtocol, setMProtocol] = useState<ImageProtocol>("images_api");
  const [mEditTransport, setMEditTransport] = useState<EditTransport>("multipart");

  // Template dialog state
  const [tplDialog, setTplDialog] = useState(false);
  const [tId, setTId] = useState<string | null>(null);
  const [tName, setTName] = useState("");
  const [tDesc, setTDesc] = useState("");
  const [tPrompt, setTPrompt] = useState("");
  const [tLang, setTLang] = useState<TargetLang>("en");

  // Recipe blocks tab & dialog state
  const [blockFilter, setBlockFilter] = useState<"all" | RecipeBlockType>("all");
  const [blockDialog, setBlockDialog] = useState(false);
  const [bId, setBId] = useState<string | null>(null);
  const [bType, setBType] = useState<RecipeBlockType>("style");
  const [bLabel, setBLabel] = useState("");
  const [bPrompt, setBPrompt] = useState("");
  const [bSwatch, setBSwatch] = useState("#6B8E78");
  const [bOrder, setBOrder] = useState(50);

  // Secondary confirmation state for deleting custom presets/templates
  const [pendingDelete, setPendingDelete] = useState<{
    kind: "recipe_block" | "template";
    id: string;
    title: string;
    subtitle: string;
  } | null>(null);
  const [deletingPreset, setDeletingPreset] = useState(false);

  // Storage directory switch / reset confirmation dialog state
  const [storageDialog, setStorageDialog] = useState<{
    mode: "custom" | "reset";
    targetDir: string | null;
    migrate: boolean;
  } | null>(null);

  const openNewProvider = (presetId = "openai") => {
    const rawPreset = PROVIDER_PRESETS.find((p) => p.id === presetId) ?? PROVIDER_PRESETS[0];
    const preset = localizeProviderPreset(rawPreset, locale);
    setPId(null);
    setPName(preset.name);
    setPPreset(preset.preset_type);
    setPUrl(preset.base_url);
    setPKey("");
    setPHeaders("{}");
    setProviderDialog(true);
  };

  const openEditProvider = (p: Provider) => {
    setPId(p.id);
    setPName(p.name);
    setPPreset(p.preset_type);
    setPUrl(p.base_url);
    setPKey("");
    setPHeaders(p.extra_headers_json || "{}");
    setProviderDialog(true);
  };

  const handleSaveProvider = async () => {
    try {
      const saved = await saveProvider({
        id: pId,
        name: pName,
        preset_type: pPreset,
        base_url: pUrl,
        api_key: pId && !pKey ? null : pKey,
        extra_headers_json: pHeaders,
        enabled: true,
      });

      // If creating new provider from preset with suggested models, seed them automatically
      if (!pId) {
        const rawPreset = PROVIDER_PRESETS.find((pr) => pr.preset_type === pPreset);
        const preset = rawPreset ? localizeProviderPreset(rawPreset, locale) : undefined;
        if (preset && preset.suggestedModels.length > 0) {
          for (const sm of preset.suggestedModels) {
            await saveModel({ ...sm, provider_id: saved.id });
          }
          syncDefaultModels();
        }
      }
      setProviderDialog(false);
      pushToast("success", t("settings.toast.providerSaved", { name: saved.name }));
    } catch (err) {
      pushToast("error", t("settings.toast.providerSaveFailed", { error: formatAppError(err) }));
    }
  };

  const handleTestProvider = async (providerId: string) => {
    try {
      const count = await api.testProviderConnection(providerId);
      pushToast("success", t("settings.toast.connSuccess", { count }));
    } catch (err) {
      pushToast("error", t("settings.toast.connFailed", { error: formatAppError(err) }));
    }
  };

  const handleOpenFetchModels = async (provider: Provider) => {
    setFetchModalProvider(provider);
    setFetchingRemote(true);
    setRemoteModels([]);
    try {
      const list = await api.fetchProviderModels(provider.id);
      setRemoteModels(list);
    } catch (err) {
      pushToast("error", t("settings.toast.fetchFailed", { error: formatAppError(err) }));
    } finally {
      setFetchingRemote(false);
    }
  };

  const handleQuickImportModel = async (providerId: string, modelId: string, role: ModelRole) => {
    const isImage = role === "image_gen";
    const input: ModelInput = {
      provider_id: providerId,
      model_id: modelId,
      display_name: modelId,
      role,
      supports_vision: !isImage,
      supports_edit: isImage,
      image_protocol: "images_api",
      edit_transport: "multipart",
      param_schema_json: "{}",
    };
    await saveModel(input);
    syncDefaultModels();
    pushToast("success", t("settings.toast.modelImported", { id: modelId }));
  };

  const handleSaveManualModel = async () => {
    try {
      await saveModel({
        provider_id: mProviderId,
        model_id: mModelId,
        display_name: mDisplayName || mModelId,
        role: mRole,
        supports_vision: mVision,
        supports_edit: mEdit,
        image_protocol: mProtocol,
        edit_transport: mEditTransport,
        param_schema_json: "{}",
      });
      syncDefaultModels();
      setModelDialog(false);
      pushToast("success", t("settings.toast.modelAdded"));
    } catch (err) {
      pushToast("error", t("settings.toast.modelSaveFailed", { error: formatAppError(err) }));
    }
  };

  const handleSaveTemplate = async () => {
    try {
      const input: PromptTemplateInput = {
        id: tId,
        name: tName,
        description: tDesc,
        system_prompt: tPrompt,
        target_lang: tLang,
        sort_order: 99,
      };
      await saveTemplate(input);
      setTplDialog(false);
      pushToast("success", t("settings.toast.templateSaved"));
    } catch (err) {
      pushToast("error", t("settings.toast.templateSaveFailed", { error: formatAppError(err) }));
    }
  };

  const openNewBlock = (typeOverride?: RecipeBlockType) => {
    const nextType: RecipeBlockType = typeOverride ?? (blockFilter === "all" ? "style" : blockFilter);
    setBId(null);
    setBType(nextType);
    setBLabel("");
    setBPrompt("");
    setBSwatch("#6B8E78");
    setBOrder(99);
    setBlockDialog(true);
  };

  const openEditBlock = (block: RecipeBlockPreset) => {
    setBId(block.id);
    setBType(
      block.block_type === "color" || block.block_type === "layout" ? block.block_type : "style",
    );
    setBLabel(block.label);
    setBPrompt(block.prompt);
    setBSwatch(block.swatch || "#6B8E78");
    setBOrder(block.sort_order);
    setBlockDialog(true);
  };

  const handleSaveRecipeBlock = async () => {
    try {
      const input: RecipeBlockPresetInput = {
        id: bId,
        block_type: bType,
        label: bLabel,
        prompt: bPrompt,
        swatch: bType === "color" ? bSwatch : null,
        sort_order: bOrder,
      };
      await saveRecipeBlock(input);
      setBlockDialog(false);
      pushToast("success", t("settings.toast.blockSaved"));
    } catch (err) {
      pushToast("error", t("settings.toast.blockSaveFailed", { error: formatAppError(err) }));
    }
  };

  const handleConfirmDeletePreset = async () => {
    if (!pendingDelete) return;
    setDeletingPreset(true);
    try {
      if (pendingDelete.kind === "recipe_block") {
        await deleteRecipeBlock(pendingDelete.id);
      } else {
        await deleteTemplate(pendingDelete.id);
      }
      pushToast("info", t("settings.toast.presetDeleted", { title: pendingDelete.title }));
      setPendingDelete(null);
    } catch (err) {
      pushToast("error", t("settings.toast.deleteFailed", { error: formatAppError(err) }));
    } finally {
      setDeletingPreset(false);
    }
  };

  const handlePickCustomStorageDir = async () => {
    const selected = await open({
      directory: true,
      multiple: false,
      title: t("settings.storage.pickTitle"),
    });
    if (typeof selected === "string" && selected) {
      setStorageDialog({ mode: "custom", targetDir: selected, migrate: true });
    }
  };

  const handleOpenResetStorageDialog = () => {
    setStorageDialog({
      mode: "reset",
      targetDir: storageInfo?.default_dir ?? null,
      migrate: Boolean(storageInfo?.is_custom),
    });
  };

  const handleOpenActiveDataDir = async () => {
    try {
      await api.openDataDir();
    } catch (err) {
      pushToast("error", t("settings.toast.openDirFailed", { error: formatAppError(err) }));
    }
  };

  const handleConfirmStorageSwitch = async () => {
    if (!storageDialog) return;
    try {
      const nextInfo =
        storageDialog.mode === "custom" && storageDialog.targetDir
          ? await setCustomStorageDir(storageDialog.targetDir, storageDialog.migrate)
          : await resetStorageDirToDefault(storageDialog.migrate);

      syncDefaultModels();
      useStudioStore
        .getState()
        .setTargetLang(useSettingsStore.getState().settings.default_prompt_lang || "en");
      await Promise.all([
        useGalleryStore.getState().loadGallery(),
        useSeriesStore.getState().loadSeriesList(),
        usePackStore.getState().loadPacksAndSearch(),
        useInspirationStore.getState().loadInspirations(),
      ]);

      setStorageDialog(null);
      pushToast(
        "success",
        storageDialog.mode === "custom"
          ? t("settings.toast.storageSwitched", { dir: nextInfo.active_dir })
          : t("settings.toast.storageRestored"),
      );
    } catch (err) {
      pushToast("error", t("settings.toast.storageSwitchFailed", { error: formatAppError(err) }));
    }
  };

  const filteredBlocks =
    blockFilter === "all"
      ? recipeBlocks
      : recipeBlocks.filter((b) => b.block_type === blockFilter);

  const BLOCK_TYPE_LABELS: Record<RecipeBlockType, string> = {
    style: t("settings.blocks.typeStyle"),
    color: t("settings.blocks.typeColor"),
    layout: t("settings.blocks.typeLayout"),
  };

  const promptModels = models.filter((m) => m.role === "prompt_llm");
  const imageModels = models.filter((m) => m.role === "image_gen");

  return (
    <div className="h-full overflow-hidden">
      <Tabs defaultValue="providers" orientation="vertical" className="flex h-full overflow-hidden">
        {/* Left Vertical Navigation Column */}
        <aside className="workspace-sidebar">
          <div className="workspace-heading">
            <h1>{t("nav.settings")}</h1>
          </div>

          <TabsList className="flex h-auto flex-col items-stretch gap-1 rounded-none border-0 bg-transparent p-3">
            {[
              { value: "providers", label: t("settings.tab.providers"), icon: Server },
              { value: "defaults", label: t("settings.tab.defaults"), icon: SlidersHorizontal },
              { value: "templates", label: t("settings.tab.templates"), icon: FileText },
              { value: "recipe_blocks", label: t("settings.tab.recipeBlocks"), icon: Palette },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <TabsTrigger
                  key={tab.value}
                  value={tab.value}
                  className="flex w-full items-center gap-2.5 border border-transparent px-3 py-2.5 text-left text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] data-[state=active]:border-[var(--accent-border)] data-[state=active]:bg-[var(--accent-soft)] data-[state=active]:text-[var(--accent)] data-[state=active]:shadow-none"
                >
                  <Icon className="size-4 shrink-0" />
                  <span>{tab.label}</span>
                </TabsTrigger>
              );
            })}
          </TabsList>
        </aside>

        {/* Right Scrollable Settings Content */}
        <div className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-5 xl:px-8">
          <div className="mx-auto max-w-5xl">
            {/* Tab 1: Providers & Models */}
            <TabsContent value="providers" className="space-y-5 outline-none">
              <h2 className="flex h-8 items-center gap-2 text-base font-semibold">
                <Server className="size-4 text-[var(--accent)]" />
                {t("settings.providers.heading")}
              </h2>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-5">
                <div className="text-xs font-medium text-[var(--text-secondary)]">{t("settings.providers.quickAddTitle")}</div>
                <div className="flex flex-wrap gap-2">
                  {PROVIDER_PRESETS.map((rawPreset) => {
                    const preset = localizeProviderPreset(rawPreset, locale);
                    return (
                      <Button
                        key={preset.id}
                        variant="secondary"
                        onClick={() => openNewProvider(preset.id)}
                      >
                        <Plus className="size-3.5 text-[var(--accent)]" />
                        {preset.name}
                      </Button>
                    );
                  })}
                </div>
              </div>

              {providers.length === 0 ? (
                <div className="workspace-empty">
                  <Server />
                  {t("settings.providers.empty")}
                </div>
              ) : (
                <div className="space-y-3">
                  {providers.map((p) => {
                    const pModels = models.filter((m) => m.provider_id === p.id);
                    return (
                      <div
                        key={p.id}
                        className="atelier-panel p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold">{p.name}</span>
                              <Badge>{p.preset_type}</Badge>
                              {p.has_api_key && (
                                <Badge variant="success">Key: {p.api_key_masked}</Badge>
                              )}
                            </div>
                            <div className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                              {p.base_url}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <Button size="sm" onClick={() => void handleTestProvider(p.id)}>
                              <Zap className="h-3.5 w-3.5" />
                              {t("settings.providers.testConn")}
                            </Button>
                            <Button size="sm" onClick={() => void handleOpenFetchModels(p)}>
                              <RefreshCw className="h-3.5 w-3.5" />
                              {t("settings.providers.fetchModels")}
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => {
                                setMProviderId(p.id);
                                setMModelId("");
                                setMDisplayName("");
                                setMRole("image_gen");
                                setMProtocol("images_api");
                                setMEditTransport("multipart");
                                setModelDialog(true);
                              }}
                            >
                              <Plus className="h-3.5 w-3.5" />
                              {t("settings.providers.addModel")}
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => openEditProvider(p)}>
                              {t("common.edit")}
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => void deleteProvider(p.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>

                        {/* Models under this provider */}
                        {pModels.length > 0 && (
                          <div className="mt-3 grid grid-cols-1 gap-2 border-t border-[var(--border-subtle)] pt-3 md:grid-cols-2">
                            {pModels.map((m) => (
                              <div
                                key={m.id}
                                className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] py-2.5 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="truncate font-medium">{m.display_name}</div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                                    <span>
                                      {m.role === "prompt_llm"
                                        ? t("settings.providers.rolePrompt")
                                        : t("settings.providers.roleImage")}
                                    </span>
                                    {m.role === "image_gen" && <span>· {m.image_protocol}</span>}
                                    {m.supports_vision && <span>· Vision</span>}
                                    {m.supports_edit && (
                                      <span>
                                        ·{" "}
                                        {t("settings.providers.editMode", {
                                          transport: m.edit_transport,
                                        })}
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7 text-[var(--status-danger)]"
                                  onClick={() => void deleteModel(m.id)}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </TabsContent>

            {/* Tab 2: Default Bindings & Storage */}
            <TabsContent value="defaults" className="space-y-5">
              <h2 className="flex h-8 items-center gap-2 text-base font-semibold">
                <SlidersHorizontal className="size-4 text-[var(--accent)]" />
                {t("settings.tab.defaults")}
              </h2>
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium">
                    {t("settings.defaults.promptModel")}
                  </label>
                  <Select
                    value={settings.default_prompt_model_id ?? "__none"}
                    onValueChange={(v) =>
                      void updateSettings({ default_prompt_model_id: v === "__none" ? null : v })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("settings.defaults.unbound")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none">{t("settings.defaults.unbound")}</SelectItem>
                      {promptModels.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.display_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium">
                    {t("settings.defaults.imageModel")}
                  </label>
                  <Select
                    value={settings.default_image_model_id ?? "__none"}
                    onValueChange={(v) =>
                      void updateSettings({ default_image_model_id: v === "__none" ? null : v })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("settings.defaults.unbound")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none">{t("settings.defaults.unbound")}</SelectItem>
                      {imageModels.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.display_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium">
                    {t("settings.defaults.promptLang")}
                  </label>
                  <Select
                    value={settings.default_prompt_lang || "en"}
                    onValueChange={(v) => {
                      const lang = v as TargetLang;
                      void updateSettings({ default_prompt_lang: lang });
                      useStudioStore.getState().setTargetLang(lang);
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="zh">{t("settings.defaults.promptLangZh")}</SelectItem>
                      <SelectItem value="bilingual">
                        {t("settings.defaults.promptLangBilingual")}
                      </SelectItem>
                      <SelectItem value="en">{t("settings.defaults.promptLangEn")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium">
                    {t("settings.defaults.concurrency")}
                  </label>
                  <Select
                    value={String(settings.default_concurrency || 2)}
                    onValueChange={(v) => void updateSettings({ default_concurrency: Number(v) })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">{t("settings.defaults.concurrencySerial")}</SelectItem>
                      <SelectItem value="2">{t("settings.defaults.concurrencyN", { n: 2 })}</SelectItem>
                      <SelectItem value="3">{t("settings.defaults.concurrencyN", { n: 3 })}</SelectItem>
                      <SelectItem value="4">{t("settings.defaults.concurrencyN", { n: 4 })}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium">
                    {t("settings.defaults.uiLanguage")}
                  </label>
                  <Select
                    value={settings.ui_language || "system"}
                    onValueChange={(v) => void updateSettings({ ui_language: v as UiLanguage })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="system">{t("lang.system")}</SelectItem>
                      <SelectItem value="zh-CN">{t("lang.zhCN")}</SelectItem>
                      <SelectItem value="en">{t("lang.en")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium">
                    {t("settings.defaults.fontSize")}
                  </label>
                  <div className="segmented grid grid-cols-3">
                    {(
                      [
                        { id: "compact", label: t("settings.defaults.fontCompact") },
                        { id: "standard", label: t("settings.defaults.fontStandard") },
                        { id: "comfortable", label: t("settings.defaults.fontComfortable") },
                      ] as Array<{ id: UiFontSize; label: string }>
                    ).map((opt) => {
                      const active = (settings.ui_font_size || "standard") === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => void updateSettings({ ui_font_size: opt.id })}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="md:col-span-2">
                  <label className="mb-2 block text-xs font-medium">
                    {t("settings.defaults.theme")}
                  </label>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {[
                      {
                        id: "dark" as const,
                        label: t("settings.defaults.themeDark"),
                      },
                      {
                        id: "light" as const,
                        label: t("settings.defaults.themeLight"),
                      },
                    ].map((themeCard) => {
                      const active = (settings.theme || "dark") === themeCard.id;
                      return (
                        <button
                          key={themeCard.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => void updateSettings({ theme: themeCard.id })}
                          className={`group flex items-center gap-3 rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                            active
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] ring-2 ring-[var(--accent-soft)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 hover:border-[var(--border-strong)]"
                          }`}
                        >
                          {/* Mini Window Preview */}
                          <div
                            data-theme={themeCard.id}
                            className="flex h-12 w-20 shrink-0 overflow-hidden rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)]"
                          >
                            <div className="flex w-4 flex-col items-center gap-1 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1.5">
                              <span className="size-2 rounded-xs bg-[var(--accent)]" />
                              <span className="h-1 w-2 rounded-xs bg-[var(--text-primary)] opacity-40" />
                              <span className="h-1 w-2 rounded-xs bg-[var(--text-primary)] opacity-25" />
                            </div>
                            <div className="flex flex-1 flex-col gap-1.5 p-1.5">
                              <div className="h-2 w-9 rounded-xs bg-[var(--text-primary)] opacity-75" />
                              <div className="flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)]" />
                            </div>
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                                {themeCard.label}
                              </span>
                              {active && (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-medium">
                      {t("settings.defaults.identityGuard")}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {t("settings.defaults.identityGuardDesc")}
                    </div>
                  </div>
                  <Switch
                    checked={settings.identity_guard_default}
                    onCheckedChange={(v) => void updateSettings({ identity_guard_default: v })}
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-medium">{t("settings.defaults.sfwOnly")}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {t("settings.defaults.sfwOnlyDesc")}
                    </div>
                  </div>
                  <Switch
                    checked={settings.sfw_only}
                    onCheckedChange={(v) => void updateSettings({ sfw_only: v })}
                  />
                </div>
              </div>

              <div className="space-y-3 border-t border-[var(--border-subtle)] pt-5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                      <FolderOpen className="size-4 text-[var(--accent)]" />
                      <span>{t("settings.storage.title")}</span>
                      {storageInfo?.fallback_to_default ? (
                        <Badge variant="warning">{t("settings.storage.badgeFallback")}</Badge>
                      ) : storageInfo?.is_custom ? (
                        <Badge variant="success">{t("settings.storage.badgeCustom")}</Badge>
                      ) : (
                        <Badge>{t("settings.storage.badgeDefault")}</Badge>
                      )}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                      {t("settings.storage.desc")}
                    </div>
                  </div>
                </div>

                {storageInfo?.fallback_to_default && (
                  <div className="flex items-start gap-2 rounded-md border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 p-3 text-[11px] text-[var(--text-primary)]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]" />
                    <div className="space-y-1">
                      <div className="font-medium">
                        {storageInfo.fallback_reason
                          ? formatAppError(storageInfo.fallback_reason, locale)
                          : t("settings.storage.fallbackDefaultReason")}
                      </div>
                      {storageInfo.configured_custom_dir && (
                        <div className="font-mono text-[10px] text-[var(--text-secondary)]">
                          {t("settings.storage.configuredPath", {
                            path: storageInfo.configured_custom_dir,
                          })}
                        </div>
                      )}
                      <div className="text-[var(--text-muted)]">
                        {t("settings.storage.fallbackHint")}
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <div className="mb-1 text-[11px] text-[var(--text-muted)]">
                    {t("settings.storage.activeDir")}
                  </div>
                  <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-[11px] text-[var(--text-secondary)]">
                    {storageInfo?.active_dir || dataDirPath || "-"}
                  </div>
                </div>

                {storageInfo && storageInfo.active_dir !== storageInfo.default_dir && (
                  <div>
                    <div className="mb-1 text-[11px] text-[var(--text-muted)]">
                      {t("settings.storage.defaultDir")}
                    </div>
                    <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-[11px] text-[var(--text-muted)]">
                      {storageInfo.default_dir}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={switchingStorage}
                    onClick={() => void handleOpenActiveDataDir()}
                  >
                    <FolderOpen className="mr-1 h-3.5 w-3.5" />
                    {t("settings.storage.openDir")}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={switchingStorage}
                    onClick={() => void handlePickCustomStorageDir()}
                  >
                    <FolderInput className="mr-1 h-3.5 w-3.5" />
                    {t("settings.storage.changeDir")}
                  </Button>
                  {(storageInfo?.is_custom || storageInfo?.fallback_to_default) && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={switchingStorage}
                      onClick={handleOpenResetStorageDialog}
                    >
                      <RotateCcw className="mr-1 h-3.5 w-3.5" />
                      {t("settings.storage.restoreDefault")}
                    </Button>
                  )}
                </div>
              </div>
            </TabsContent>

            {/* Tab 3: Prompt Templates */}
            <TabsContent value="templates" className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-base font-semibold">
                  <FileText className="size-4 text-[var(--accent)]" />
                  {t("settings.tab.templates")}
                </h2>
                <Button
                  variant="primary"
                  onClick={() => {
                    setTId(null);
                    setTName("");
                    setTDesc("");
                    setTPrompt("");
                    setTLang(settings.default_prompt_lang || "en");
                    setTplDialog(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t("settings.templates.new")}
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {templates.map((rawTpl) => {
                  const tpl = localizeTemplate(rawTpl, locale);
                  return (
                    <div
                      key={rawTpl.id}
                      className="atelier-panel flex flex-col justify-between p-4 hover:border-[var(--border-strong)]"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold">{tpl.name}</span>
                          <div className="flex items-center gap-1.5">
                            <Badge>{rawTpl.target_lang}</Badge>
                            {rawTpl.is_builtin && <Badge>{t("settings.templates.builtin")}</Badge>}
                          </div>
                        </div>
                        <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                          {tpl.description}
                        </p>
                        <p className="mt-2 line-clamp-3 text-[11px] leading-relaxed text-[var(--text-muted)]">
                          {rawTpl.system_prompt}
                        </p>
                      </div>

                      <div className="mt-3 flex justify-end gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setTId(rawTpl.id);
                            setTName(rawTpl.name);
                            setTDesc(rawTpl.description);
                            setTPrompt(rawTpl.system_prompt);
                            setTLang(rawTpl.target_lang);
                            setTplDialog(true);
                          }}
                        >
                          {t("common.edit")}
                        </Button>
                        {!rawTpl.is_builtin && (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() =>
                              setPendingDelete({
                                kind: "template",
                                id: rawTpl.id,
                                title: rawTpl.name,
                                subtitle: rawTpl.description || t("settings.templates.customSubtitle"),
                              })
                            }
                          >
                            {t("common.delete")}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </TabsContent>

            {/* Tab 4: Visual Recipe Blocks (Style / Color / Layout) */}
            <TabsContent value="recipe_blocks" className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-semibold">
                  <Palette className="size-4 text-[var(--accent)]" />
                  {t("studio.recipe.title")}
                </h2>
                <Button variant="primary" onClick={() => openNewBlock()}>
                  <Plus className="size-3.5" />
                  {t("settings.blocks.new")}
                </Button>
              </div>
              <div className="flex flex-wrap gap-1">
                  {(
                    [
                      { id: "all", label: t("settings.blocks.all", { count: recipeBlocks.length }) },
                      {
                        id: "style",
                        label: t("settings.blocks.style", {
                          count: recipeBlocks.filter((b) => b.block_type === "style").length,
                        }),
                      },
                      {
                        id: "color",
                        label: t("settings.blocks.color", {
                          count: recipeBlocks.filter((b) => b.block_type === "color").length,
                        }),
                      },
                      {
                        id: "layout",
                        label: t("settings.blocks.layout", {
                          count: recipeBlocks.filter((b) => b.block_type === "layout").length,
                        }),
                      },
                    ] as Array<{ id: "all" | RecipeBlockType; label: string }>
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setBlockFilter(tab.id)}
                      aria-pressed={blockFilter === tab.id}
                      className="filter-option"
                    >
                      {tab.label}
                    </button>
                  ))}
              </div>

              {filteredBlocks.length === 0 ? (
                <div className="workspace-empty">
                  <Palette />
                  {t("settings.blocks.empty")}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {filteredBlocks.map((b) => {
                    const displayLabel = localizeRecipeBlockLabel(b.id, b.label, locale);
                    return (
                      <div
                        key={b.id}
                        className="atelier-panel flex flex-col justify-between p-4 hover:border-[var(--border-strong)]"
                      >
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              {b.block_type === "style" && stylePreviews[`./${b.id}.webp`] && (
                                <img src={stylePreviews[`./${b.id}.webp`]} alt="" className="h-12 w-16 rounded-md object-cover" />
                              )}
                              {b.block_type === "color" && b.swatch && (
                                <span
                                  className="h-4 w-4 shrink-0 rounded-full border border-black/20 shadow-xs"
                                  style={{ backgroundColor: b.swatch }}
                                  title={b.swatch}
                                />
                              )}
                              <span className="truncate text-sm font-semibold" title={displayLabel}>{displayLabel}</span>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <Badge>
                                {BLOCK_TYPE_LABELS[b.block_type as RecipeBlockType] || b.block_type}
                              </Badge>
                              {b.is_builtin && <Badge>{t("settings.templates.builtin")}</Badge>}
                            </div>
                          </div>
                          <p className="mt-3 line-clamp-3 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                            {b.prompt}
                          </p>
                        </div>

                        <div className="mt-3 flex justify-end gap-2">
                          <Button size="sm" variant="ghost" onClick={() => openEditBlock(b)}>
                            {t("common.edit")}
                          </Button>
                          {!b.is_builtin && (
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() =>
                                setPendingDelete({
                                  kind: "recipe_block",
                                  id: b.id,
                                  title: b.label,
                                  subtitle: `${BLOCK_TYPE_LABELS[b.block_type as RecipeBlockType] || b.block_type} · ${b.prompt}`,
                                })
                              }
                            >
                              {t("common.delete")}
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </TabsContent>
          </div>
        </div>
      </Tabs>

      {/* Provider Dialog */}
      <Dialog open={providerDialog} onOpenChange={setProviderDialog}>
        <DialogContent>
          <DialogHeader icon={Server}>
            <DialogTitle>
              {pId ? t("settings.dialog.providerEdit") : t("settings.dialog.providerAdd")}
            </DialogTitle>
            <DialogDescription>{t("settings.dialog.providerDesc")}</DialogDescription>
          </DialogHeader>
          <div className="dialog-body space-y-4">
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">
                {t("settings.dialog.providerName")}
              </label>
              <input
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                className="atelier-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">
                {t("settings.dialog.baseUrl")}
              </label>
              <input
                value={pUrl}
                onChange={(e) => setPUrl(e.target.value)}
                placeholder="http://127.0.0.1:8080/v1"
                className="atelier-input font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">
                {t("settings.dialog.apiKey")}
                {pId && t("settings.dialog.apiKeyKeepHint")}
              </label>
              <input
                type="password"
                value={pKey}
                onChange={(e) => setPKey(e.target.value)}
                placeholder="sk-..."
                className="atelier-input font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">
                {t("settings.dialog.extraHeaders")}
              </label>
              <input
                value={pHeaders}
                onChange={(e) => setPHeaders(e.target.value)}
                className="atelier-input font-mono"
              />
            </div>
            <div className="dialog-actions">
              <Button variant="secondary" onClick={() => setProviderDialog(false)}>
                {t("common.cancel")}
              </Button>
              <Button variant="primary" onClick={() => void handleSaveProvider()}>
                {t("settings.dialog.saveProvider")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Fetch Models Modal */}
      <Dialog
        open={Boolean(fetchModalProvider)}
        onOpenChange={(o) => {
          if (!o) setFetchModalProvider(null);
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader icon={RefreshCw}>
            <DialogTitle>
              {t("settings.dialog.fetchTitle", { name: fetchModalProvider?.name ?? "" })}
            </DialogTitle>
            <DialogDescription className="sr-only">{t("settings.dialog.fetchDesc")}</DialogDescription>
          </DialogHeader>
          {fetchingRemote ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              {t("settings.dialog.fetching")}
            </div>
          ) : remoteModels.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              {t("settings.dialog.fetchEmpty")}
            </div>
          ) : (
            <div className="dialog-body max-h-[65vh] divide-y divide-[var(--border-subtle)] py-1">
              {remoteModels.map((rm) => {
                const exists = models.some(
                  (m) => m.provider_id === fetchModalProvider?.id && m.model_id === rm.id,
                );
                return (
                  <div
                    key={rm.id}
                    className="flex items-center justify-between gap-2 py-3 text-xs"
                  >
                    <span className="truncate font-mono">{rm.id}</span>
                    {exists ? (
                      <Badge variant="success">
                        <CheckCircle2 className="h-3 w-3" />
                        {t("settings.dialog.imported")}
                      </Badge>
                    ) : (
                      <div className="flex shrink-0 gap-1.5">
                        <Button
                          size="sm"
                          onClick={() =>
                            fetchModalProvider &&
                            void handleQuickImportModel(fetchModalProvider.id, rm.id, "prompt_llm")
                          }
                        >
                          {t("settings.dialog.setAsPrompt")}
                        </Button>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() =>
                            fetchModalProvider &&
                            void handleQuickImportModel(fetchModalProvider.id, rm.id, "image_gen")
                          }
                        >
                          {t("settings.dialog.setAsImage")}
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Manual Model Dialog */}
      <Dialog open={modelDialog} onOpenChange={setModelDialog}>
        <DialogContent>
          <DialogHeader icon={SlidersHorizontal}>
            <DialogTitle>{t("settings.dialog.modelTitle")}</DialogTitle>
            <DialogDescription className="sr-only">{t("settings.dialog.modelDesc")}</DialogDescription>
          </DialogHeader>
          <div className="dialog-body space-y-4">
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">
                {t("settings.dialog.modelId")}
              </label>
              <input
                value={mModelId}
                onChange={(e) => setMModelId(e.target.value)}
                placeholder={t("settings.dialog.modelIdPlaceholder")}
                className="atelier-input font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">
                {t("settings.dialog.displayName")}
              </label>
              <input
                value={mDisplayName}
                onChange={(e) => setMDisplayName(e.target.value)}
                placeholder={t("settings.dialog.displayNamePlaceholder")}
                className="atelier-input"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[var(--text-secondary)]">
                  {t("settings.dialog.modelRole")}
                </label>
                <Select value={mRole} onValueChange={(v) => setMRole(v as ModelRole)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="image_gen">{t("settings.dialog.roleImage")}</SelectItem>
                    <SelectItem value="prompt_llm">{t("settings.dialog.rolePrompt")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {mRole === "image_gen" && (
                <div>
                  <label className="mb-1 block text-[var(--text-secondary)]">
                    {t("settings.dialog.imageProtocol")}
                  </label>
                  <Select
                    value={mProtocol}
                    onValueChange={(v) => setMProtocol(v as ImageProtocol)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="images_api">
                        {t("settings.dialog.protocolImages")}
                      </SelectItem>
                      <SelectItem value="chat_completions">
                        {t("settings.dialog.protocolChat")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {mRole === "prompt_llm" ? (
              <div className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
                <span>{t("settings.dialog.supportsVision")}</span>
                <Switch checked={mVision} onCheckedChange={setMVision} />
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
                  <span>{t("settings.dialog.supportsEdit")}</span>
                  <Switch checked={mEdit} onCheckedChange={setMEdit} />
                </div>
                {mEdit && (
                  <div>
                    <label className="mb-1 block text-[var(--text-secondary)]">
                      {t("settings.dialog.editTransport")}
                    </label>
                    <Select
                      value={mEditTransport}
                      onValueChange={(v) => setMEditTransport(v as EditTransport)}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="multipart">
                          {t("settings.dialog.transportMultipart")}
                        </SelectItem>
                        <SelectItem value="json_refs">
                          {t("settings.dialog.transportJsonRefs")}
                        </SelectItem>
                        <SelectItem value="chat_multimodal">
                          {t("settings.dialog.transportChat")}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            )}

            <div className="dialog-actions">
              <Button variant="secondary" onClick={() => setModelDialog(false)}>
                {t("common.cancel")}
              </Button>
              <Button variant="primary" onClick={() => void handleSaveManualModel()}>
                {t("settings.dialog.saveModel")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Template Dialog */}
      <Dialog open={tplDialog} onOpenChange={setTplDialog}>
        <DialogContent className="max-w-2xl" aria-describedby={undefined}>
          <DialogHeader icon={FileText}>
            <DialogTitle>
              {tId ? t("settings.dialog.tplEdit") : t("settings.dialog.tplNew")}
            </DialogTitle>
          </DialogHeader>
          <div className="dialog-body space-y-4">
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">
                {t("settings.dialog.tplName")}
              </label>
              <input
                value={tName}
                onChange={(e) => setTName(e.target.value)}
                className="atelier-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">
                {t("settings.dialog.tplDesc")}
              </label>
              <input
                value={tDesc}
                onChange={(e) => setTDesc(e.target.value)}
                className="atelier-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">
                {t("settings.dialog.tplLang")}
              </label>
              <Select value={tLang} onValueChange={(v) => setTLang(v as TargetLang)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="en">{t("settings.dialog.tplLangEn")}</SelectItem>
                  <SelectItem value="bilingual">
                    {t("settings.dialog.tplLangBilingual")}
                  </SelectItem>
                  <SelectItem value="zh">{t("settings.dialog.tplLangZh")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">
                {t("settings.dialog.tplSystemPrompt")}
              </label>
              <textarea
                rows={6}
                value={tPrompt}
                onChange={(e) => setTPrompt(e.target.value)}
                className="atelier-input font-mono text-[11px]"
              />
            </div>
            <div className="dialog-actions">
              <Button variant="secondary" onClick={() => setTplDialog(false)}>
                {t("common.cancel")}
              </Button>
              <Button variant="primary" onClick={() => void handleSaveTemplate()}>
                {t("settings.dialog.saveTpl")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Recipe Block Preset Dialog */}
      <Dialog open={blockDialog} onOpenChange={setBlockDialog}>
        <DialogContent>
          <DialogHeader icon={Palette}>
            <DialogTitle>
              {bId ? t("settings.dialog.blockEdit") : t("settings.dialog.blockNew")}
            </DialogTitle>
            <DialogDescription className="sr-only">{t("settings.dialog.blockDesc")}</DialogDescription>
          </DialogHeader>
          <div className="dialog-body space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[var(--text-secondary)]">
                  {t("settings.dialog.blockType")}
                </label>
                <Select value={bType} onValueChange={(v) => setBType(v as RecipeBlockType)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="style">{t("settings.blocks.typeStyle")}</SelectItem>
                    <SelectItem value="color">{t("settings.blocks.typeColor")}</SelectItem>
                    <SelectItem value="layout">{t("settings.blocks.typeLayout")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-[var(--text-secondary)]">
                  {t("settings.dialog.blockLabel")}
                </label>
                <input
                  value={bLabel}
                  onChange={(e) => setBLabel(e.target.value)}
                  placeholder={t("settings.dialog.blockLabelPlaceholder")}
                  className="atelier-input"
                />
              </div>
            </div>

            {bType === "color" && (
              <div>
                <label className="mb-1 block text-[var(--text-secondary)]">
                  {t("settings.dialog.blockSwatch")}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(bSwatch) ? bSwatch : "#6B8E78"}
                    onChange={(e) => setBSwatch(e.target.value)}
                    className="atelier-input w-10 cursor-pointer p-1 [&::-webkit-color-swatch]:rounded [&::-webkit-color-swatch]:border-none [&::-webkit-color-swatch-wrapper]:p-0"
                  />
                  <input
                    value={bSwatch}
                    onChange={(e) => setBSwatch(e.target.value)}
                    placeholder="#6B8E78"
                    className="atelier-input flex-1 font-mono"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">
                {t("settings.dialog.blockPrompt")}
              </label>
              <textarea
                rows={4}
                value={bPrompt}
                onChange={(e) => setBPrompt(e.target.value)}
                placeholder={t("settings.dialog.blockPromptPlaceholder")}
                className="atelier-input font-mono text-[11px]"
              />
            </div>

            <div className="dialog-actions">
              <Button variant="secondary" onClick={() => setBlockDialog(false)}>
                {t("common.cancel")}
              </Button>
              <Button variant="primary" onClick={() => void handleSaveRecipeBlock()}>
                {t("settings.dialog.saveBlock")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Secondary Confirmation Dialog for Deleting Custom Preset / Template */}
      <Dialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open && !deletingPreset) setPendingDelete(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader icon={Trash2}>
            <DialogTitle>
              {pendingDelete?.kind === "template"
                ? t("settings.dialog.deleteTplTitle")
                : t("settings.dialog.deleteBlockTitle")}
            </DialogTitle>
            <DialogDescription>{t("settings.dialog.deletePresetDesc")}</DialogDescription>
          </DialogHeader>

          {pendingDelete && (
            <div className="dialog-body space-y-5">
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs">
                <div className="font-medium text-[var(--text-primary)]">{pendingDelete.title}</div>
                <div className="mt-1 line-clamp-2 text-[11px] text-[var(--text-muted)]">
                  {pendingDelete.subtitle}
                </div>
              </div>

              <div className="dialog-actions">
                <Button
                  variant="secondary"
                  disabled={deletingPreset}
                  onClick={() => setPendingDelete(null)}
                >
                  {t("common.cancel")}
                </Button>
                <Button
                  variant="danger"
                  disabled={deletingPreset}
                  onClick={() => void handleConfirmDeletePreset()}
                >
                  {deletingPreset
                    ? t("settings.dialog.deleting")
                    : t("settings.dialog.confirmDelete")}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Storage Directory Switch / Reset Confirmation Dialog */}
      <Dialog
        open={Boolean(storageDialog)}
        onOpenChange={(open) => {
          if (!open && !switchingStorage) setStorageDialog(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader icon={FolderInput}>
            <DialogTitle>
              {storageDialog?.mode === "custom"
                ? t("settings.dialog.storageCustomTitle")
                : t("settings.dialog.storageResetTitle")}
            </DialogTitle>
            <DialogDescription>
              {storageDialog?.mode === "custom"
                ? t("settings.dialog.storageCustomDesc")
                : storageInfo?.fallback_to_default
                  ? t("settings.dialog.storageResetFallbackDesc")
                  : t("settings.dialog.storageResetDesc")}
            </DialogDescription>
          </DialogHeader>

          {storageDialog && (
            <div className="dialog-body space-y-5">
              <div className="space-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                <div className="text-[11px] text-[var(--text-muted)]">
                  {t("settings.dialog.storageTargetDir")}
                </div>
                <div className="break-all font-mono text-[11px] text-[var(--text-primary)]">
                  {storageDialog.targetDir || "-"}
                </div>
              </div>

              {(storageDialog.mode === "custom" || storageInfo?.is_custom) && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                  <input
                    type="checkbox"
                    checked={storageDialog.migrate}
                    onChange={(e) =>
                      setStorageDialog((prev) =>
                        prev ? { ...prev, migrate: e.target.checked } : prev,
                      )
                    }
                    className="mt-0.5 h-3.5 w-3.5 accent-[var(--cta-bg)]"
                  />
                  <div className="space-y-0.5">
                    <div className="font-medium text-[var(--text-primary)]">
                      {t("settings.dialog.storageMigrateTitle")}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {t("settings.dialog.storageMigrateDesc")}
                    </div>
                  </div>
                </label>
              )}

              <div className="dialog-actions">
                <Button
                  variant="secondary"
                  disabled={switchingStorage}
                  onClick={() => setStorageDialog(null)}
                >
                  {t("common.cancel")}
                </Button>
                <Button
                  variant="primary"
                  disabled={switchingStorage}
                  onClick={() => void handleConfirmStorageSwitch()}
                >
                  {switchingStorage
                    ? t("settings.dialog.storageSwitching")
                    : t("settings.dialog.storageConfirm")}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
