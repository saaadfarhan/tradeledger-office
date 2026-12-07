import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"
import { Eye, EyeOff } from "lucide-react"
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
      ["button", "checkbox", "file", "radio", "reset", "submit"].includes(
        event.currentTarget.type,
      )
    )
      return;
    if (focusNextFormControl(event.currentTarget)) {
      event.preventDefault();
      return;
    }
    const dialog = event.currentTarget.closest<HTMLElement>('[role="dialog"]');
    const saveButton =
      dialog?.querySelector<HTMLButtonElement>(
        "button[data-operator-save-and-add]:not(:disabled)",
      ) ??
      dialog?.querySelector<HTMLButtonElement>(
        "button[data-operator-save]:not(:disabled)",
      );
    if (saveButton) {
      event.preventDefault();
      saveButton.click();
    }
  }
  const input = <InputPrimitive
      type={isPassword && showPassword ? 'text' : type}
      data-slot="input"
      className={cn(
        "h-9 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
        isPassword && 'pr-10',
        className
      )}
      onKeyDown={handleKeyDown}
      {...props}
    />
  if (!isPassword) return input
  return <span className="relative block w-full min-w-0">
    {input}
    <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} title={showPassword ? 'Hide password' : 'Show password'} className="absolute inset-y-0 right-1 flex w-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none" disabled={props.disabled} onMouseDown={(event) => event.preventDefault()} onClick={() => setShowPassword((visible) => !visible)}>
      {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
    </button>
  </span>
}

export { Input }
