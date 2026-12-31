import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"
import { Mdl2Icon } from "@/components/ui/mdl2-icon"
import { cn } from "cn"
import { focusNextFormControl } from "@/lib/form-navigation"

function Input({
  className,
  type,
  onKeyDown,
  ...props
}: React.ComponentProps<"input">) {
  const [showPassword, setShowPassword] = React.useState(false)
  const isPassword = type === 'password'
  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(event);
    if (
      event.defaultPrevented ||
      event.key !== "Enter" ||
      event.nativeEvent.isComposing ||
      event.shiftKey ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      ["button", "checkbox", "radio", "reset", "submit"].includes(
        event.currentTarget.type,
      )
    )
      return;
    if (focusNextFormControl(event.currentTarget)) {
      event.preventDefault();
      return;
    }
    const container =
      event.currentTarget.closest<HTMLElement>('[role="dialog"]') ??
      event.currentTarget.closest<HTMLElement>("form");
    const saveButton =
      container?.querySelector<HTMLButtonElement>(
        "button[data-operator-save-and-add]:not(:disabled)",
      ) ??
      container?.querySelector<HTMLButtonElement>(
        "button[data-operator-save]:not(:disabled)",
      );
    if (saveButton) {
      event.preventDefault();
      saveButton.click();
      return;
    }
    if (event.currentTarget.type === "file") {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }
  const input = <InputPrimitive
      type={isPassword && showPassword ? 'text' : type}
      data-slot="input"
      className={cn(
        "h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 py-1.5 text-base transition-colors outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-base file:font-medium file:text-foreground placeholder:text-muted-foreground hover:border-foreground/50 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/20 disabled:opacity-60 aria-invalid:border-destructive aria-invalid:ring-1 aria-invalid:ring-destructive/20",
        isPassword && 'pr-10',
        className
      )}
      onKeyDown={handleKeyDown}
      {...props}
    />
  if (!isPassword) return input
  return <span className="relative block w-full min-w-0">
    {input}
    <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} title={showPassword ? 'Hide password' : 'Show password'} className="absolute inset-y-0 right-1 flex w-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none" disabled={props.disabled} onMouseDown={(event) => event.preventDefault()} onClick={() => setShowPassword((visible) => !visible)}>
      {showPassword ? <Mdl2Icon name="hide" className="size-4" /> : <Mdl2Icon name="view" className="size-4" />}
    </button>
  </span>
}

export { Input }
