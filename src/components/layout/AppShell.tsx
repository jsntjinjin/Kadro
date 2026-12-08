import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  Bookmark,
  FolderOpen,
  Images,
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
  const { activeJobs, cancelJob } = useStudioStore();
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
    <div className="flex h-full w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Left Navigation Rail */}
      <aside className="z-30 flex w-16 shrink-0 flex-col items-center justify-between border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] py-4">
        <div className="flex flex-col items-center gap-5">
          <img
            src={appLogo}
            alt="Kadro"
            title="Kadro"
            draggable={false}
            className="h-9 w-9 select-none"
          />

          <nav className="flex flex-col items-center gap-2">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={cn(
                    "flex w-14 flex-col items-center gap-1 rounded-lg px-1 py-2 text-[10px] font-medium transition-colors cursor-pointer",
                    active
                      ? "bg-[var(--cta-bg)] text-[var(--cta-text)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
                  )}
                >
                  <Icon className="h-4 w-4" />
                  <span className="truncate">{t(item.labelKey)}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-col items-center gap-2.5">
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
                "relative flex h-8 w-8 items-center justify-center rounded-md border bg-[var(--bg-elevated)] transition-colors cursor-pointer",
                activeJobs.length > 0
                  ? "text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                jobsOpen
                  ? "border-[var(--text-primary)]"
                  : activeJobs.length > 0
                    ? "border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
                    : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]",
              )}
            >
              {activeJobs.length > 0 ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--cta-bg)] px-1 text-[10px] font-semibold leading-none text-[var(--cta-text)]">
                    {activeJobs.length}
                  </span>
                </>
              ) : (
                <Activity className="h-4 w-4" />
              )}
            </button>

            {jobsOpen && (
              <div className="absolute bottom-0 left-full z-[60] pl-2.5">
                <div className="w-72 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 shadow-2xl">
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--text-primary)]">
                      {t("jobs.title")} ({activeJobs.length})
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {activeJobs.length > 0 ? t("jobs.titleRunning", { count: activeJobs.length }) : t("jobs.ariaIdle")}
                    </span>
                  </div>
                  {activeJobs.length === 0 ? (
                    <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs text-[var(--text-muted)]">
                      {t("jobs.empty")}
                    </div>
                  ) : (
                    <div className="flex max-h-60 flex-col gap-1.5 overflow-y-auto">
                      {activeJobs.map((job) => {
                        const jobLabel = localizeJobLabel(job.label, locale);
                        return (
                          <div
                            key={job.job_id}
                            className="flex items-center justify-between gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--text-secondary)]" />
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
                              className="shrink-0 rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--status-danger)] cursor-pointer"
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
            className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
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
            className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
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
                  "pointer-events-auto flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs shadow-xl bg-[var(--bg-elevated)]",
                  toast.type === "error" && "border-[var(--status-danger)]/50 text-[var(--status-danger)]",
                  toast.type === "success" && "border-[var(--status-success)]/50 text-[var(--text-primary)]",
                  toast.type === "info" && "border-[var(--border-strong)] text-[var(--text-primary)]",
                )}
              >
                <span className="max-w-xs">{toast.message}</span>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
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
