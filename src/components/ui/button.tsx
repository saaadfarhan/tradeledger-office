import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-[2px] border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-[colors,transform] duration-100 outline-none select-none active:scale-[0.98] focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 disabled:active:scale-100 aria-invalid:border-destructive aria-invalid:ring-1 aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "border-primary bg-primary text-primary-foreground hover:border-[color-mix(in_srgb,var(--primary),black_12%)] hover:bg-[color-mix(in_srgb,var(--primary),black_12%)] active:bg-[color-mix(in_srgb,var(--primary),black_24%)]",
        outline:
          "border-input bg-background text-foreground hover:border-foreground/60 hover:bg-muted aria-expanded:bg-muted aria-expanded:text-foreground",
        secondary:
          "border-border bg-secondary text-secondary-foreground hover:bg-[color-mix(in_srgb,var(--secondary),var(--foreground)_10%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "hover:border-border hover:bg-muted hover:text-foreground aria-expanded:border-border aria-expanded:bg-muted aria-expanded:text-foreground",
        destructive:
          "border-destructive bg-destructive text-destructive-foreground hover:border-[color-mix(in_srgb,var(--destructive),black_12%)] hover:bg-[color-mix(in_srgb,var(--destructive),black_12%)] focus-visible:border-destructive/60 focus-visible:ring-destructive/30",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-10 gap-2 px-4 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        xs: "h-8 gap-1 px-2.5 text-xs has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3.5",
        sm: "h-9 gap-1.5 px-3 text-sm has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-4",
        lg: "h-11 gap-2 px-5 text-base has-data-[icon=inline-end]:pr-4 has-data-[icon=inline-start]:pl-4",
        icon: "size-10 text-base",
        "icon-xs": "size-8 text-base [&_svg:not([class*='size-'])]:size-4",
        "icon-sm": "size-9 text-base [&_svg:not([class*='size-'])]:size-5",
        "icon-lg": "size-11 text-base",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  title,
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  const iconSize = ["icon", "icon-xs", "icon-sm", "icon-lg"].includes(size ?? "default");
  const tooltipText = title ?? (iconSize ? props["aria-label"] : undefined);
  const hasTooltip = Boolean(tooltipText);
  const button = (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }), iconSize && "[&_[data-mdl2-icon]]:translate-y-0")}
      title={hasTooltip ? undefined : title}
      {...props}
    />
  )
  if (!hasTooltip) return button;

  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent>{tooltipText}</TooltipContent>
    </Tooltip>
  )
}

export { Button, buttonVariants }
