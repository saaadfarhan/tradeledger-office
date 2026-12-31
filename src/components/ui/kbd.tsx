import * as React from "react"
import { cn } from "cn"
import { Mdl2Icon } from "@/components/ui/mdl2-icon"

const SHORTCUT_ICON_MAP = {
  "←": "arrowLeft",
  "→": "arrowRight",
  "↑": "arrowUp",
  "↓": "arrowDown",
} as const

function ShortcutText({ value }: { value: string }) {
  const parts = value.split(/(←|→|↑|↓)/g)
  if (parts.length === 1) return value
  return (
    <span className="inline-flex items-center gap-0.5">
      {parts.map((part, index) => {
        const iconName = SHORTCUT_ICON_MAP[part as keyof typeof SHORTCUT_ICON_MAP]
        if (iconName) {
          return (
            <Mdl2Icon
              key={`${iconName}-${index}`}
              name={iconName}
              className="translate-y-0"
            />
          )
        }
        return part ? <React.Fragment key={index}>{part}</React.Fragment> : null
      })}
    </span>
  )
}

function Kbd({ className, children, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-sm border border-border bg-muted px-1.5 font-sans text-[11px] leading-none font-medium text-foreground/85 shadow-[0_1px_0_0_var(--border)] select-none [&_svg:not([class*='size-'])]:size-3",
        className
      )}
      {...props}
    >
      {typeof children === "string" ? <ShortcutText value={children} /> : children}
    </kbd>
  )
}

function KbdGroup({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="kbd-group"
      className={cn("inline-flex items-center gap-1", className)}
      {...props}
    />
  )
}

export { Kbd, KbdGroup, ShortcutText }
