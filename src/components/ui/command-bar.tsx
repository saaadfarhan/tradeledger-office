import * as React from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Mdl2Icon, type Mdl2GlyphName } from "@/components/ui/mdl2-icon";
import { ShortcutText } from "@/components/ui/kbd";

export interface CommandBarAction {
  id: string;
  label: string;
  icon: Mdl2GlyphName;
  onSelect: () => void;
  disabled?: boolean;
  shortcut?: string;
  variant?: "default" | "destructive";
  separatorBefore?: boolean;
}

export interface CommandBarProps {
  /** Primary commands shown directly in the bar. */
  primary?: CommandBarAction[];
  /** Secondary commands placed in the Win10 "More" (...) overflow menu. */
  secondary?: CommandBarAction[];
  /** Show text labels next to icons on primary commands (default false for compact Win10 app bars). */
  showLabels?: boolean;
  /** Render compact 32px icon buttons suited for Windows 11 title bars. */
  compact?: boolean;
  className?: string;
  children?: React.ReactNode;
}

/**
 * Windows 10 UWP CommandBar: primary action space + "More" (...) overflow menu.
 */
export function CommandBar({
  primary = [],
  secondary = [],
  showLabels = false,
  compact = false,
  className,
  children,
}: CommandBarProps) {
  const hasOverflow = secondary.length > 0;
  const [overflowOpen, setOverflowOpen] = React.useState(false);
  const primaryLabels = showLabels;
  const iconButtonSize = compact ? "icon-sm" : "icon-lg";
  const iconSizeClass = compact ? "size-4" : "size-5";

  return (
    <div
      role="toolbar"
      aria-label="Commands"
      className={cn("inline-flex items-center gap-0.5", className)}
    >
      {children}
      {primary.map((action) => (
        <Button
          key={action.id}
          type="button"
          variant="ghost"
          size={primaryLabels ? "sm" : iconButtonSize}
          disabled={action.disabled}
          aria-label={action.label}
          title={
            action.shortcut
              ? `${action.label} (${action.shortcut})`
              : action.label
          }
          onClick={action.onSelect}
          className={cn(
            action.variant === "destructive"
                ? "text-destructive hover:text-destructive"
                : undefined,
          )}
        >
          <Mdl2Icon
            name={action.icon}
            className={primaryLabels ? undefined : iconSizeClass}
            data-icon={primaryLabels ? "inline-start" : undefined}
          />
          {primaryLabels && <span>{action.label}</span>}
        </Button>
      ))}
      {hasOverflow && (
        <DropdownMenu open={overflowOpen} onOpenChange={setOverflowOpen}>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size={iconButtonSize}
                aria-label="More commands"
                aria-expanded={overflowOpen}
                title="See more"
              >
                <Mdl2Icon name="more" className={iconSizeClass} />
              </Button>
            }
          />
          <DropdownMenuContent align="end" sideOffset={6} className="min-w-56 w-auto max-w-72">
            {secondary.map((action) => (
              <React.Fragment key={action.id}>
                {action.separatorBefore && <DropdownMenuSeparator />}
                <DropdownMenuItem
                  disabled={action.disabled}
                  variant={action.variant}
                  onClick={action.onSelect}
                  className="gap-3 px-2.5 py-1.5"
                >
                  <Mdl2Icon name={action.icon} className="shrink-0" />
                  <span className="flex-1 truncate">{action.label}</span>
                  {action.shortcut && (
                    <DropdownMenuShortcut>
                      <ShortcutText value={action.shortcut} />
                    </DropdownMenuShortcut>
                  )}
                </DropdownMenuItem>
              </React.Fragment>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
