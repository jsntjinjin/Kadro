import type { zhCommon } from "../zh-CN/common";

export const enCommon: Record<keyof typeof zhCommon, string> = {
  // Navigation
  "nav.studio": "Studio",
  "nav.series": "Series",
  "nav.gallery": "Gallery",
  "nav.inspirations": "Ideas",
  "nav.packs": "Packs",
  "nav.settings": "Settings",

  // Theme & Language rail controls
  "theme.switchToLight": "Switch to Light Theme",
  "theme.switchToDark": "Switch to Dark Theme",
  "lang.toggleToEn": "Switch UI to English",
  "lang.toggleToZh": "切换界面为简体中文",
  "lang.system": "Follow System",
  "lang.zhCN": "简体中文",
  "lang.en": "English",

  // Background jobs popover
  "jobs.title": "Active Background Jobs",
  "jobs.empty": "No active generation or streaming jobs",
  "jobs.cancel": "Cancel",
  "jobs.ariaRunning": "Active background jobs: {{count}}",
  "jobs.ariaIdle": "Background jobs (idle)",
  "jobs.titleRunning": "Background jobs ({{count}})",
  "jobs.titleIdle": "Background jobs (idle)",

  // Quit HUD (macOS Cmd+Q)
  "quit.pressAgain": "Press ⌘Q again to quit Kadro",
  "quit.activeJobsWarning": "{{count}} background job(s) running — quitting will interrupt them",
  "quit.quitNow": "Quit Now",

  // Global App event toasts
  "toast.storageFallbackDefault": "Custom storage directory unavailable; automatically reverted to default data directory",
  "toast.imageGenSucceeded": "Image generated and saved to local Gallery",
  "toast.imageGenFailed": "Generation failed: {{error}}",
  "toast.imageGenCancelled": "Generation job cancelled",
  "toast.seriesBatchSucceeded": "Series batch generation completed",
  "toast.seriesBatchFailed": "Series batch generation failed: {{error}}",
  "toast.seriesBatchCancelled": "Series batch generation cancelled",
  "toast.unknownError": "Unknown error",
  "toast.initFailed": "Initialization failed: {{error}}",

  // Common actions & labels
  "common.cancel": "Cancel",
  "common.confirm": "Confirm",
  "common.save": "Save",
  "common.delete": "Delete",
  "common.edit": "Edit",
  "common.close": "Close",
  "common.copy": "Copy",
  "common.copied": "Copied",
  "common.loading": "Loading...",
  "common.all": "All",
  "common.none": "None",
  "common.reset": "Reset",
  "common.referenceImage": "Reference",
  "common.untitledSeries": "Untitled Series",
  "common.legacySeries": "Historical Series",
  "common.jsonMustBeObject": "Must be a JSON object { ... }",
  "common.jsonSyntaxError": "JSON syntax error",
  "common.previous": "Previous",
  "common.next": "Next",
  "common.preview": "Preview",

  // Prompt target languages
  "promptLang.en": "English Prompt",
  "promptLang.zh": "Chinese Prompt",
  "promptLang.bilingual": "Bilingual (EN + ZH)",
};
