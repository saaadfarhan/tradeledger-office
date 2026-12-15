import * as React from "react";
import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";
import { Mdl2Icon } from "@/components/ui/mdl2-icon";
import { cn } from "cn";

const Checkbox = React.forwardRef<
  HTMLElement,
  CheckboxPrimitive.Root.Props
>(({ className, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    data-slot="checkbox"
    className={cn(
      "peer inline-flex size-[18px] shrink-0 items-center justify-center align-middle rounded-[2px] border-2 border-input bg-background text-primary-foreground outline-none transition-colors hover:border-foreground/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 data-checked:border-primary data-checked:bg-primary data-indeterminate:border-primary data-indeterminate:bg-primary",
      className,
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator className="flex items-center justify-center text-current [&_[data-mdl2-icon]]:translate-y-0">
      {props.indeterminate ? <Mdl2Icon name="remove" className="size-4" /> : <Mdl2Icon name="check" className="size-4" />}
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = "Checkbox";

export { Checkbox };
