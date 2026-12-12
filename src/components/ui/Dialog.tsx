import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Trash2, X, type LucideIcon } from "lucide-react";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({
  className,
  children,
  side,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
  side?: "right" | "left";
}) {
  const { t } = useI18n();
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[var(--overlay)] backdrop-blur-[3px]" />
      <DialogPrimitive.Content
        className={cn(
          "dialog-surface fixed z-50 flex flex-col overflow-hidden border-[var(--border-strong)] text-[var(--text-primary)] shadow-[var(--shadow-elevated)] focus:outline-none",
          !side && "left-1/2 top-1/2 max-h-[90vh] w-[92vw] max-w-xl -translate-x-1/2 -translate-y-1/2 rounded-lg border motion-safe:animate-[dialog-in_160ms_cubic-bezier(0.16,1,0.3,1)]",
          side && "inset-y-0 w-[480px] max-w-[94vw]",
          side === "right" && "right-0 border-l motion-safe:animate-[sheet-in-right_200ms_cubic-bezier(0.16,1,0.3,1)]",
          side === "left" && "left-0 border-r motion-safe:animate-[sheet-in-left_200ms_cubic-bezier(0.16,1,0.3,1)]",
          className,
        )}
        {...props}
      >
        {children}
        <DialogPrimitive.Close
          aria-label={t("common.close")}
          title={t("common.close")}
          className="absolute right-4 top-4 z-20 flex size-8 cursor-pointer items-center justify-center rounded-lg bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <X className="size-4" />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader({ icon: Icon, children }: { icon: LucideIcon; children: React.ReactNode }) {
  return (
    <div className="dialog-heading">
      <Icon className={cn("mt-0.5 size-5 shrink-0", Icon === Trash2 ? "text-[var(--status-danger)]" : "text-[var(--accent)]")} />
      <div className="min-w-0 flex-1 space-y-1">{children}</div>
    </div>
  );
}

export function DialogTitle({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      className={cn("text-base font-semibold leading-6 text-[var(--text-primary)]", className)}
      {...props}
    />
  );
}

export function DialogDescription({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      className={cn("text-xs leading-relaxed text-[var(--text-secondary)]", className)}
      {...props}
    />
  );
}

export function SheetContent({ side = "right", ...props }: React.ComponentProps<typeof DialogContent>) {
  return <DialogContent side={side} {...props} />;
}
