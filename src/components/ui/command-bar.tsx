import * as React from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Mdl2Icon, type Mdl2GlyphName } from "@/components/ui/mdl2-icon";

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
  className,
  children,
}: CommandBarProps) {
  const hasOverflow = secondary.length > 0;
  const [overflowOpen, setOverflowOpen] = React.useState(false);
  const primaryLabels = showLabels;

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
          size={primaryLabels ? "sm" : "icon-lg"}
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
            className={primaryLabels ? undefined : "size-5"}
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
                size="icon-lg"
                aria-label="More commands"
                aria-expanded={overflowOpen}
                title="See more"
              >
                <Mdl2Icon name="more" className="size-5" />
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-56">
            {secondary.map((action) => (
              <React.Fragment key={action.id}>
                {action.separatorBefore && <DropdownMenuSeparator />}
                <DropdownMenuItem
                  disabled={action.disabled}
                  variant={action.variant}
                  onClick={action.onSelect}
                  className="gap-2.5 px-2.5 py-2"
                >
                  <Mdl2Icon name={action.icon} className="shrink-0" />
                  <span className="flex-1 truncate">{action.label}</span>
                  {action.shortcut && (
                    <span className="ml-auto text-xs text-muted-foreground">
                      {action.shortcut}
                    </span>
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
