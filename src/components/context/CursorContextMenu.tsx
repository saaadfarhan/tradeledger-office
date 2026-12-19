import * as React from "react";
import { Mdl2Icon, type Mdl2GlyphName } from "@/components/ui/mdl2-icon";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuItem,
  ContextMenuShortcut,
} from "@/components/ui/context-menu";

export type ContextMenuPoint = { x: number; y: number };

export type ContextMenuAction = {
  id: string;
  label: string;
  icon?: Mdl2GlyphName;
  shortcut?: string;
  variant?: "default" | "destructive";
  disabled?: boolean;
  /** Draw a separator above this item. */
  separatorBefore?: boolean;
  onSelect: () => void;
};

function ContextMenuTooltipGuard({ children }: { children: React.ReactNode }) {
  React.useEffect(() => {
    let clearOnPointerMove: (() => void) | undefined;
    const handlePointerMove = () => clearOnPointerMove?.();
    const handlePointerDown = (event: PointerEvent) => {
      if (
        event.button !== 0 ||
        (event.target instanceof Element &&
          event.target.closest('[data-slot="context-menu-content"]'))
      ) return;

      document.documentElement.dataset.contextMenuDismissed = "true";
      clearOnPointerMove = () => {
        delete document.documentElement.dataset.contextMenuDismissed;
        document.removeEventListener("pointermove", handlePointerMove, true);
        clearOnPointerMove = undefined;
      };
      document.addEventListener("pointermove", handlePointerMove, true);
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      if (clearOnPointerMove) clearOnPointerMove();
    };
  }, []);

  return children;
}

/**
 * A zero-size virtual anchor so a menu can open exactly where the pointer was
 * when the right-click happened, without inventing a DOM trigger element.
 */
function pointAnchor(point: ContextMenuPoint) {
  return {
    getBoundingClientRect: () =>
      DOMRect.fromRect({ x: point.x, y: point.y, width: 0, height: 0 }),
  };
}

export function CursorContextMenu({
  point,
  label,
  actions,
  onClose,
}: {
  point: ContextMenuPoint | null;
  label?: string;
  actions: ContextMenuAction[];
  onClose: () => void;
}) {
  const anchor = React.useMemo(
    () => (point ? pointAnchor(point) : undefined),
    [point],
  );

  if (!point) return null;

  return (
    <ContextMenuTooltipGuard>
      <ContextMenu
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
      <ContextMenuContent
        anchor={anchor}
        side="bottom"
        align="start"
        sideOffset={2}
        alignOffset={0}
        className="w-60"
      >
        {label ? (
          <ContextMenuGroup>
            <ContextMenuLabel>{label}</ContextMenuLabel>
          </ContextMenuGroup>
        ) : null}
        {actions.map((action) => (
          <React.Fragment key={action.id}>
            {action.separatorBefore ? <ContextMenuSeparator /> : null}
            <ContextMenuItem
              variant={action.variant}
              disabled={action.disabled}
              onClick={(event) => {
                event.stopPropagation();
                onClose();
                action.onSelect();
              }}
            >
              {action.icon ? <Mdl2Icon name={action.icon} /> : null}
              {action.label}
              {action.shortcut ? (
                <ContextMenuShortcut>{action.shortcut}</ContextMenuShortcut>
              ) : null}
            </ContextMenuItem>
          </React.Fragment>
        ))}
      </ContextMenuContent>
      </ContextMenu>
    </ContextMenuTooltipGuard>
  );
}
