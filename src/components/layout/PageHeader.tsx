import type { ReactNode } from "react";
import { cn } from "cn";
import { CommandBar, type CommandBarProps } from "@/components/ui/command-bar";

export function PageHeader({
  title,
  description,
  icon,
  actions,
  commandBar,
  className,
}: {
  title: string;
  description?: string;
  icon?: ReactNode;
  actions?: ReactNode;
  commandBar?: CommandBarProps;
  className?: string;
}) {
  return (
    <header className={cn("flex min-w-0 flex-col gap-4 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between", className)}>
      <div className="flex min-w-0 items-start gap-3">
        {icon && <span aria-hidden="true" className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-md border border-border bg-card text-foreground shadow-xs [&_[data-mdl2-icon]]:size-5 [&_[data-mdl2-icon]]:text-xl [&_[data-mdl2-icon]]:translate-y-0">{icon}</span>}
        <div className="min-w-0">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="mt-1 max-w-3xl text-base leading-relaxed text-muted-foreground">{description}</p>}
        </div>
      </div>
      {(actions || commandBar) && (
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0 sm:justify-end">
          {actions}
          {commandBar && <CommandBar {...commandBar} />}
        </div>
      )}
    </header>
  );
}
