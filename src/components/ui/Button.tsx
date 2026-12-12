import * as React from "react";
import { cn } from "@/lib/utils";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "accent";
  size?: "sm" | "md" | "lg" | "icon";
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "secondary", size = "md", type = "button", ...props }, ref) => {
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition-[color,background-color,border-color,box-shadow,scale] duration-150 [&>svg]:shrink-0",
          variant === "primary" && "btn-primary-gradient",
          variant === "accent" &&
            "border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)] enabled:hover:border-[var(--accent)] enabled:hover:text-[var(--accent-hover)]",
          variant === "secondary" &&
            "border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] enabled:hover:bg-[var(--bg-hover)] enabled:hover:border-[var(--border-strong)]",
          variant === "ghost" &&
            "bg-transparent text-[var(--text-secondary)] enabled:hover:bg-[var(--bg-hover)] enabled:hover:text-[var(--text-primary)]",
          variant === "danger" &&
            "border border-[var(--status-danger)]/30 bg-[var(--status-danger)]/5 text-[var(--status-danger)] enabled:hover:bg-[var(--status-danger)]/12 enabled:hover:border-[var(--status-danger)]/60",
          size === "sm" && "h-7 px-2.5 text-xs",
          size === "md" && "h-8 px-3.5 text-xs",
          size === "lg" && "h-9 px-4 text-sm",
          size === "icon" && "h-8 w-8 p-0",
          className,
        )}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";
