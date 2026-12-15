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
    <header className={cn("flex flex-col gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-center sm:justify-between", className)}>
      <div className="flex min-w-0 items-start gap-3.5">
        {icon && <span aria-hidden="true" className="mt-0.5 grid size-11 shrink-0 place-items-center rounded-[2px] bg-primary/10 text-primary [&_[data-mdl2-icon]]:size-6 [&_[data-mdl2-icon]]:text-[1.5rem] [&_[data-mdl2-icon]]:translate-y-0">{icon}</span>}
        <div className="min-w-0">
          <h1 className="font-heading text-2xl font-normal tracking-tight">{title}</h1>
          {description && <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted-foreground sm:text-base">{description}</p>}
        </div>
      </div>
      {(actions || commandBar) && (
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
          {actions}
          {commandBar && <CommandBar {...commandBar} />}
        </div>
      )}
    </header>
  );
}
