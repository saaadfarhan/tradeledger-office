import * as React from "react";
import { Mdl2Icon, type Mdl2GlyphName } from "@/components/ui/mdl2-icon";
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuItem,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@/components/ui/context-menu";

export type ContextMenuPoint = { x: number; y: number };

export type ContextMenuAction = {
  id: string;
  label: string;
  icon?: Mdl2GlyphName;
  shortcut?: string;
  variant?: "default" | "destructive";
  disabled?: boolean;
  /** When defined, renders as a checkbox item with a check indicator. */
  checked?: boolean;
  /** Draw a separator above this item. */
  separatorBefore?: boolean;
  /** Optional section heading rendered above this item. */
  groupLabel?: string;
  /** Nested submenu items. */
  children?: ContextMenuAction[];
  onSelect?: () => void;
};

export type ContextMenuDefinition = {
  label?: string;
  headerIcon?: Mdl2GlyphName;
  subtitle?: string;
  actions: ContextMenuAction[];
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
      ) {
        return;
      }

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

function renderActionList(
  actions: ContextMenuAction[],
  onClose: () => void,
) {
  return actions.map((action, index) => {
    const showSeparator = action.separatorBefore && (index > 0 || Boolean(action.groupLabel));

    const itemContent = (
      <>
        {action.icon ? (
          <Mdl2Icon name={action.icon} className="shrink-0" />
        ) : null}
        <span className="min-w-0 flex-1 truncate">{action.label}</span>
        {action.shortcut ? (
          <ContextMenuShortcut>{action.shortcut}</ContextMenuShortcut>
        ) : null}
      </>
    );

    return (
      <React.Fragment key={action.id}>
        {showSeparator ? <ContextMenuSeparator /> : null}
        {action.groupLabel ? (
          <ContextMenuLabel>{action.groupLabel}</ContextMenuLabel>
        ) : null}
        {action.children?.length ? (
          <ContextMenuSub>
            <ContextMenuSubTrigger disabled={action.disabled}>
              {action.icon ? (
                <Mdl2Icon name={action.icon} className="shrink-0" />
              ) : null}
              <span className="min-w-0 flex-1 truncate">{action.label}</span>
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="min-w-48 max-w-72">
              {renderActionList(action.children, onClose)}
            </ContextMenuSubContent>
          </ContextMenuSub>
        ) : action.checked !== undefined ? (
          <ContextMenuCheckboxItem
            checked={action.checked}
            disabled={action.disabled}
            onClick={(event) => {
              event.stopPropagation();
              onClose();
              action.onSelect?.();
            }}
          >
            {itemContent}
          </ContextMenuCheckboxItem>
        ) : (
          <ContextMenuItem
            variant={action.variant}
            disabled={action.disabled}
            onClick={(event) => {
              event.stopPropagation();
              onClose();
              action.onSelect?.();
            }}
          >
            {itemContent}
          </ContextMenuItem>
        )}
      </React.Fragment>
    );
  });
}

export function CursorContextMenu({
  point,
  label,
  headerIcon,
  subtitle,
  actions,
  onClose,
}: {
  point: ContextMenuPoint | null;
  label?: string;
  headerIcon?: Mdl2GlyphName;
  subtitle?: string;
  actions: ContextMenuAction[];
  onClose: () => void;
}) {
  const anchor = React.useMemo(
    () => (point ? pointAnchor(point) : undefined),
    [point],
  );

  if (!point || !actions.length) return null;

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
          className="min-w-52 max-w-80 w-auto"
        >
          {label ? (
            <>
              <ContextMenuGroup>
                <ContextMenuLabel className="flex items-center gap-2 py-1.5 text-foreground/90">
                  {headerIcon ? (
                    <Mdl2Icon
                      name={headerIcon}
                      className="size-3.5 shrink-0 text-muted-foreground"
                    />
                  ) : null}
                  <span className="min-w-0 flex-1 truncate font-semibold">
                    {label}
                  </span>
                  {subtitle ? (
                    <span className="shrink-0 text-[11px] font-normal text-muted-foreground">
                      {subtitle}
                    </span>
                  ) : null}
                </ContextMenuLabel>
              </ContextMenuGroup>
              <ContextMenuSeparator />
            </>
          ) : null}
          {renderActionList(actions, onClose)}
        </ContextMenuContent>
      </ContextMenu>
    </ContextMenuTooltipGuard>
  );
}
