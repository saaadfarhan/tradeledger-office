import * as React from "react";
import { cn } from "cn";

export interface ToggleSwitchProps
  extends Omit<React.ComponentProps<"button">, "onChange"> {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  onLabel?: string;
  offLabel?: string;
}

/**
 * Windows 10 UWP ToggleSwitch: for binary settings that take effect immediately.
 */
export function ToggleSwitch({
  checked,
  onCheckedChange,
  onLabel = "On",
  offLabel = "Off",
  className,
  disabled,
  ...props
}: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "group/toggle inline-flex shrink-0 items-center gap-2.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          "relative inline-flex h-5 w-11 shrink-0 items-center rounded-full border-2 transition-colors duration-100",
          checked
            ? "border-primary bg-primary"
            : "border-input bg-background group-hover/toggle:border-foreground/70",
        )}
      >
        <span
          className={cn(
            "block size-2.5 rounded-full transition-transform duration-100",
            checked
              ? "translate-x-6 bg-primary-foreground"
              : "translate-x-1 bg-foreground/80",
          )}
        />
      </span>
      <span className="min-w-6 text-left text-foreground">
        {checked ? onLabel : offLabel}
      </span>
    </button>
  );
}
