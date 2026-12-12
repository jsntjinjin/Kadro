import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  Bookmark,
  CheckCircle2,
  FolderOpen,
  Images,
  Info,
  Languages,
  Layers,
  Loader2,
  Moon,
  Settings,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { useI18n, type TranslationKey } from "@/i18n";
import { localizeJobLabel } from "@/i18n/errorTranslator";
import { cn } from "@/lib/utils";
import appLogo from "@/assets/app-logo.png";
import { useSettingsStore, type NavTab } from "@/stores/settingsStore";
import { useStudioStore } from "@/stores/studioStore";

const NAV_ITEMS: Array<{
  id: NavTab;
  labelKey: TranslationKey;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "studio", labelKey: "nav.studio", icon: Sparkles },
  { id: "series", labelKey: "nav.series", icon: Layers },
  { id: "gallery", labelKey: "nav.gallery", icon: Images },
  { id: "inspirations", labelKey: "nav.inspirations", icon: Bookmark },
  { id: "packs", labelKey: "nav.packs", icon: FolderOpen },
  { id: "settings", labelKey: "nav.settings", icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { activeTab, setActiveTab, settings, updateSettings, toasts, dismissToast } =
    useSettingsStore();
  const activeJobs = useStudioStore((state) => state.activeJobs);
  const { cancelJob } = useStudioStore.getState();
  const { locale, t } = useI18n();
  const [jobsPinned, setJobsPinned] = useState(false);
  const [jobsHovered, setJobsHovered] = useState(false);
  const jobsContainerRef = useRef<HTMLDivElement>(null);

  const jobsOpen = jobsPinned || jobsHovered;

  useEffect(() => {
    if (!jobsPinned) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (jobsContainerRef.current && !jobsContainerRef.current.contains(e.target as Node)) {
        setJobsPinned(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setJobsPinned(false);
        setJobsHovered(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [jobsPinned]);

  const toggleTheme = () => {
    void updateSettings({ theme: settings.theme === "dark" ? "light" : "dark" });
  };

  const toggleLanguage = () => {
    const nextLanguage = locale === "zh-CN" ? "en" : "zh-CN";
    void updateSettings({ ui_language: nextLanguage });
  };

  return (
    <div
      className="flex h-full w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]"
      style={{ backgroundImage: "var(--bg-ambient)" }}
    >
      {/* Left Navigation Rail */}
      <aside className="z-30 flex w-[74px] shrink-0 flex-col items-center justify-between border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 py-4 backdrop-blur-md">
        <div className="flex flex-col items-center gap-5">
          <div className="group relative flex items-center justify-center">
            <div className="pointer-events-none absolute -inset-1.5 rounded-2xl bg-[var(--accent-glow)] opacity-0 blur-md transition-opacity duration-300 group-hover:opacity-60" />
            <img
              src={appLogo}
              alt="Kadro"
              title="Kadro"
              draggable={false}
              className="relative h-10 w-10 select-none rounded-xl shadow-[0_6px_18px_-6px_var(--accent-glow)] transition-transform duration-200 group-hover:scale-105"
            />
          </div>

          <nav className="flex flex-col items-center gap-1.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={cn(
                    "group relative flex w-14 flex-col items-center gap-1 rounded-xl px-1 py-2 text-[10px] font-medium transition-all duration-150 cursor-pointer",
                    active
                      ? "bg-[var(--accent-soft)] text-[var(--accent)] shadow-[inset_0_0_0_1px_var(--accent-border)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
                  )}
                >
                  {active && (
                    <span className="absolute -left-[9px] top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-[var(--accent)] shadow-[0_0_10px_var(--accent-glow)]" />
                  )}
                  <Icon
                    className={cn(
                      "h-[17px] w-[17px] transition-transform duration-150",
                      active ? "scale-105" : "group-hover:scale-105",
                    )}
                  />
                  <span className="max-w-full truncate leading-tight">{t(item.labelKey)}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Utility Capsule */}
        <div className="flex flex-col items-center gap-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-1.5">
          <div
            ref={jobsContainerRef}
            className="relative"
            onMouseEnter={() => setJobsHovered(true)}
            onMouseLeave={() => setJobsHovered(false)}
          >
            <button
              type="button"
              onClick={() => setJobsPinned((prev) => !prev)}
              aria-expanded={jobsOpen}
              aria-label={
                activeJobs.length > 0
                  ? t("jobs.ariaRunning", { count: activeJobs.length })
                  : t("jobs.ariaIdle")
              }
              title={
                activeJobs.length > 0
                  ? t("jobs.titleRunning", { count: activeJobs.length })
                  : t("jobs.titleIdle")
              }
              className={cn(
                "relative flex h-8 w-8 items-center justify-center rounded-xl transition-all duration-150 cursor-pointer",
                activeJobs.length > 0
                  ? "bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent-border)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
                jobsOpen && "bg-[var(--bg-hover)] text-[var(--text-primary)]",
              )}
            >
              {activeJobs.length > 0 ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-semibold leading-none text-white shadow-sm">
                    {activeJobs.length}
                  </span>
                </>
              ) : (
                <Activity className="h-4 w-4" />
              )}
            </button>

            {jobsOpen && (
              <div className="absolute bottom-0 left-full z-[60] pl-3">
                <div className="w-76 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-glass)] p-3.5 shadow-[var(--shadow-elevated)] backdrop-blur-xl">
                  <div className="mb-2.5 flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {t("jobs.title")} ({activeJobs.length})
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {activeJobs.length > 0
                        ? t("jobs.titleRunning", { count: activeJobs.length })
                        : t("jobs.ariaIdle")}
                    </span>
                  </div>
                  {activeJobs.length === 0 ? (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/80 px-3 py-2.5 text-xs text-[var(--text-muted)]">
                      {t("jobs.empty")}
                    </div>
                  ) : (
                    <div className="flex max-h-60 flex-col gap-1.5 overflow-y-auto">
                      {activeJobs.map((job) => {
                        const jobLabel = localizeJobLabel(job.label, locale);
                        return (
                          <div
                            key={job.job_id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent)]" />
                              <span
                                className="truncate text-[var(--text-primary)]"
                                title={jobLabel}
                              >
                                {jobLabel}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => void cancelJob(job.job_id)}
                              title={t("jobs.cancel")}
                              className="shrink-0 rounded-lg p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--status-danger)] cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={toggleLanguage}
            title={locale === "zh-CN" ? t("lang.toggleToEn") : t("lang.toggleToZh")}
            aria-label={locale === "zh-CN" ? t("lang.toggleToEn") : t("lang.toggleToZh")}
            className="flex h-8 w-8 items-center justify-center rounded-xl text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Languages className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            title={settings.theme === "dark" ? t("theme.switchToLight") : t("theme.switchToDark")}
            aria-label={
              settings.theme === "dark" ? t("theme.switchToLight") : t("theme.switchToDark")
            }
            className="flex h-8 w-8 items-center justify-center rounded-xl text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] cursor-pointer"
          >
            {settings.theme === "dark" ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <main className="min-h-0 flex-1 overflow-hidden">{children}</main>

        {/* Floating Toasts */}
        {toasts.length > 0 && (
          <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex flex-col gap-2">
            {toasts.map((toast) => (
              <div
                key={toast.id}
                className={cn(
                  "pointer-events-auto flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs shadow-[var(--shadow-elevated)] backdrop-blur-xl bg-[var(--bg-glass)] animate-[toast-in_180ms_cubic-bezier(0.16,1,0.3,1)]",
                  toast.type === "error" &&
                    "border-[var(--status-danger)]/45 text-[var(--status-danger)]",
                  toast.type === "success" &&
                    "border-[var(--status-success)]/40 text-[var(--text-primary)]",
                  toast.type === "info" &&
                    "border-[var(--border-strong)] text-[var(--text-primary)]",
                )}
              >
                {toast.type === "success" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--status-success)]" />
                ) : toast.type === "error" ? (
                  <AlertCircle className="h-4 w-4 shrink-0 text-[var(--status-danger)]" />
                ) : (
                  <Info className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                )}
                <span className="max-w-xs leading-snug">{toast.message}</span>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  className="ml-1 rounded-md p-0.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
