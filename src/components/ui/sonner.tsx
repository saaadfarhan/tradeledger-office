"use client"

import { Toaster as Sonner, type ToasterProps } from "sonner"
import { Mdl2Icon } from "@/components/ui/mdl2-icon"

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="system"
      className="toaster group"
      icons={{
        success: (
          <Mdl2Icon name="checkCircle" className="size-4" />
        ),
        info: (
          <Mdl2Icon name="info" className="size-4" />
        ),
        warning: (
          <Mdl2Icon name="warning" className="size-4" />
        ),
        error: (
          <Mdl2Icon name="error" className="size-4" />
        ),
        loading: (
          <Mdl2Icon name="sync" className="size-4 animate-spin" />
        ),
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
