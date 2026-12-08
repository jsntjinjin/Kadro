export const zhCommon = {
  // Navigation
  "nav.studio": "创作台",
  "nav.series": "套图",
  "nav.gallery": "作品库",
  "nav.inspirations": "灵感库",
  "nav.packs": "素材包",
  "nav.settings": "设置",

  // Theme & Language rail controls
  "theme.switchToLight": "切换为浅色主题",
  "theme.switchToDark": "切换为深色主题",
  "lang.toggleToEn": "Switch UI to English",
  "lang.toggleToZh": "切换界面为简体中文",
  "lang.system": "跟随系统",
  "lang.zhCN": "简体中文",
  "lang.en": "English",

  // Background jobs popover
  "jobs.title": "后台运行中任务",
  "jobs.empty": "当前没有后台生图或流式任务",
  "jobs.cancel": "取消",
  "jobs.ariaRunning": "后台运行中任务: {{count}}",
  "jobs.ariaIdle": "后台任务（当前空闲）",
  "jobs.titleRunning": "后台任务 ({{count}})",
  "jobs.titleIdle": "后台任务（当前空闲）",

  // Quit HUD (macOS Cmd+Q)
  "quit.pressAgain": "再次按下 ⌘Q 以退出 Kadro",
  "quit.activeJobsWarning": "当前有 {{count}} 个后台任务运行中，退出将会中断",
  "quit.quitNow": "立即退出",

  // Global App event toasts
  "toast.storageFallbackDefault": "自定义存储目录不可用，已自动回退到默认数据目录",
  "toast.imageGenSucceeded": "图片生成完成，已保存至本地作品库",
  "toast.imageGenFailed": "生图失败: {{error}}",
  "toast.imageGenCancelled": "生图任务已取消",
  "toast.seriesBatchSucceeded": "套图批量生成已完成",
  "toast.seriesBatchFailed": "套图批量生成异常: {{error}}",
  "toast.seriesBatchCancelled": "套图批量生成已取消",
  "toast.unknownError": "未知错误",
  "toast.initFailed": "初始化失败: {{error}}",

  // Common actions & labels
  "common.cancel": "取消",
  "common.confirm": "确认",
  "common.save": "保存",
  "common.delete": "删除",
  "common.edit": "编辑",
  "common.close": "关闭",
  "common.copy": "复制",
  "common.copied": "已复制",
  "common.loading": "加载中...",
  "common.all": "全部",
  "common.none": "无",
  "common.reset": "重置",
  "common.referenceImage": "参考图",
  "common.untitledSeries": "未命名套图",
  "common.legacySeries": "历史套图",
  "common.jsonMustBeObject": "必须是一个 JSON 对象 { ... }",
  "common.jsonSyntaxError": "JSON 语法错误",
  "common.previous": "上一张",
  "common.next": "下一张",
  "common.preview": "预览",

  // Prompt target languages
  "promptLang.en": "英文 Prompt",
  "promptLang.zh": "中文 Prompt",
  "promptLang.bilingual": "中英双语",
} as const;
