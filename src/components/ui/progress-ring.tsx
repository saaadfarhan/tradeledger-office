import * as React from "react";
import { cn } from "@/lib/utils";

export interface ProgressRingProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Accessible label announced while the indeterminate ring is spinning. */
  label?: string;
  size?: "default" | "lg";
}

/**
 * Windows 10 UWP ProgressRing. Indeterminate by design; use a ProgressBar for
 * measurable work.
 */
export function ProgressRing({
  label = "Loading",
  size = "default",
  className,
  ...props
}: ProgressRingProps) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuetext={label}
      className={cn("inline-flex items-center justify-center", className)}
      {...props}
    >
      <span
        aria-hidden="true"
        className="uwp-progress-ring"
        data-size={size === "lg" ? "lg" : undefined}
      />
    </div>
  );
}

export interface ProgressBarProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Completion between 0 and 100. Omit for the indeterminate Win10 bar. */
  value?: number;
  label?: string;
}

/** Windows 10 UWP ProgressBar (determinate or indeterminate). */
export function ProgressBar({
  value,
  label = "Progress",
  className,
  ...props
}: ProgressBarProps) {
  const determinate = typeof value === "number";
  const clamped = determinate
    ? Math.min(100, Math.max(0, Math.round(value)))
    : undefined;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={determinate ? 0 : undefined}
      aria-valuemax={determinate ? 100 : undefined}
      aria-valuenow={clamped}
      className={cn(
        "relative h-1 w-full overflow-hidden rounded-full bg-muted",
        !determinate && "uwp-progress-bar-indeterminate",
        className,
      )}
      {...props}
    >
      <span
        className={cn(
          "absolute inset-y-0 left-0 rounded-full bg-primary transition-[width] duration-300",
          determinate ? "w-(--progress-value)" : "w-2/5",
        )}
        style={
          determinate
            ? ({ "--progress-value": `${clamped}%` } as React.CSSProperties)
            : undefined
        }
      />
    </div>
  );
}
