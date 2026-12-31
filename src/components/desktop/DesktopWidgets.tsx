import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Mdl2Icon, type Mdl2GlyphName } from "@/components/ui/mdl2-icon";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatMoney } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import type { Page } from "@/app/navigation";
import type { Cheque, Dashboard, OfficeConnection, PendingGood } from "@/types";
import {
  DESKTOP_WIDGET_CATALOG,
  DESKTOP_WIDGET_CELL_HEIGHT,
  moveWidgetInGrid,
  pixelToWidgetGrid,
  resolveWidgetGridPositions,
  widgetGridToPixel,
  type DesktopWidgetGridPosition,
  type DesktopWidgetId,
  type DesktopWidgetPlacement,
} from "@/lib/desktop-widgets";
import {
  DESKTOP_DISPLAY_METRICS,
  type DesktopDisplaySize,
  type StageSize,
} from "@/lib/desktop-windows";

export interface DesktopWidgetData {
  dashboard: Dashboard | null;
  cheques: Cheque[];
  pendingGoods: PendingGood[];
  connection: OfficeConnection;
  clock: Date;
  permittedPages: Set<Page>;
}

function WidgetShell({
  title,
  icon,
  width,
  height,
  displaySize,
  dragging = false,
  onRemove,
  onDragStart,
  children,
}: {
  title: string;
  icon: Mdl2GlyphName;
  width: number;
  height: number;
  displaySize: DesktopDisplaySize;
  dragging?: boolean;
  onRemove: () => void;
  onDragStart: (event: React.PointerEvent) => void;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={`${title} widget`}
      className={cn(
        "group/widget pointer-events-auto flex flex-col overflow-hidden rounded-xl border bg-card/85 text-card-foreground backdrop-blur-md",
        dragging
          ? "border-primary/70 shadow-2xl scale-[1.02] opacity-95"
          : "border-border/75 shadow-sm transition-shadow hover:border-border hover:shadow-md",
      )}
      style={{ width, height }}
    >
      <header
        onPointerDown={onDragStart}
        className={cn(
          "flex cursor-grab items-center justify-between gap-2 border-b border-border/50 bg-muted/35 select-none active:cursor-grabbing",
          displaySize === "small"
            ? "h-7 px-2.5"
            : displaySize === "large"
              ? "h-9 px-3.5"
              : "h-8 px-3",
        )}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <Mdl2Icon name={icon} className="size-3.5 shrink-0 text-primary" />
          <span
            className={cn(
              "truncate font-semibold tracking-tight text-foreground/90",
              displaySize === "small"
                ? "text-[10.5px]"
                : displaySize === "large"
                  ? "text-[13px]"
                  : "text-[11px]",
            )}
          >
            {title}
          </span>
        </div>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onRemove}
          aria-label={`Hide ${title} widget`}
          title="Remove widget"
          className="grid size-5 place-items-center rounded-sm text-muted-foreground opacity-0 transition-opacity group-hover/widget:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100"
        >
          <Mdl2Icon name="cancel" className="size-3" />
        </button>
      </header>
      <div
        className={cn(
          "min-h-0 flex-1 overflow-y-auto",
          displaySize === "small"
            ? "p-2.5 text-[11px]"
            : displaySize === "large"
              ? "p-3.5 text-sm"
              : "p-3 text-xs",
        )}
      >
        {children}
      </div>
    </section>
  );
}

function renderWidgetBody(
  id: DesktopWidgetId,
  data: DesktopWidgetData,
  onOpenPage: (page: Page) => void,
  displaySize: DesktopDisplaySize,
): ReactNode {
  const { dashboard, cheques, pendingGoods, connection, clock, permittedPages } = data;
  const subText =
    displaySize === "small"
      ? "text-[10px]"
      : displaySize === "large"
        ? "text-[11.5px]"
        : "text-[10.5px]";
  const valueText =
    displaySize === "small"
      ? "text-sm"
      : displaySize === "large"
        ? "text-[17px]"
        : "text-base";
  const itemText =
    displaySize === "small"
      ? "text-[11px]"
      : displaySize === "large"
        ? "text-[13px]"
        : "text-xs";

  if (id === "todayPulse") {
    const counts = dashboard?.counts;
    const stats: Array<{ label: string; value: string; page?: Page }> = [
      {
        label: "Purchases today",
        value: counts?.purchasesToday !== null && counts?.purchasesToday !== undefined
          ? String(counts.purchasesToday)
          : "—",
        page: "purchase",
      },
      {
        label: "Sales today",
        value: counts?.salesToday !== null && counts?.salesToday !== undefined
          ? String(counts.salesToday)
          : "—",
        page: "sale",
      },
      {
        label: "Challans today",
        value: counts?.challansToday !== null && counts?.challansToday !== undefined
          ? String(counts.challansToday)
          : "—",
      },
      {
        label: "Stocked items",
        value: dashboard?.stockedItems !== null && dashboard?.stockedItems !== undefined
          ? String(dashboard.stockedItems)
          : "—",
        page: "items",
      },
    ];
    return (
      <div className="grid grid-cols-2 gap-2">
        {stats.map((stat) => {
          const clickable = Boolean(stat.page && permittedPages.has(stat.page));
          return (
            <button
              key={stat.label}
              type="button"
              disabled={!clickable}
              onClick={() => stat.page && onOpenPage(stat.page)}
              className={cn(
                "flex flex-col items-start rounded-lg border border-border/50 bg-background/60 px-2.5 py-2 text-left transition-colors",
                clickable
                  ? "hover:border-primary/40 hover:bg-background/90"
                  : "cursor-default opacity-85",
              )}
            >
              <span className={cn("text-muted-foreground", subText)}>{stat.label}</span>
              <span className={cn("mt-0.5 font-semibold tabular-nums text-foreground", valueText)}>
                {stat.value}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  if (id === "quickActions") {
    const candidates: Array<{ page: Page; label: string; icon: Mdl2GlyphName }> = [
      { page: "purchase", label: "Purchase", icon: "download" },
      { page: "sale", label: "Sale", icon: "upload" },
      { page: "payment", label: "Payment", icon: "paymentCards" },
      { page: "cheques", label: "Cheques", icon: "walletCards" },
      { page: "reports", label: "Reports", icon: "report" },
      { page: "rateList", label: "Rate List", icon: "calculator" },
    ];
    const actions = candidates.filter((a) => permittedPages.has(a.page));

    if (!actions.length) {
      return (
        <p className="text-muted-foreground">No quick actions permitted.</p>
      );
    }

    return (
      <div className="grid grid-cols-2 gap-1.5">
        {actions.slice(0, 6).map((action) => (
          <Button
            key={action.page}
            type="button"
            variant="outline"
            size="xs"
            onClick={() => onOpenPage(action.page)}
            className={cn(
              "justify-start gap-2 bg-background/70 px-2.5 font-medium",
              displaySize === "small"
                ? "h-7 text-[10.5px]"
                : displaySize === "large"
                  ? "h-9 text-xs"
                  : "h-8 text-[11px]",
            )}
          >
            <Mdl2Icon name={action.icon} className="size-3.5 text-primary" />
            <span className="truncate">{action.label}</span>
          </Button>
        ))}
      </div>
    );
  }

  if (id === "pendingCheques") {
    const pendingCheques = cheques.filter(
      (c) => c.status.toUpperCase() !== "CLEARED" && !c.clearedDate,
    );
    const pendingChequeAmount = pendingCheques.reduce(
      (sum, c) => sum + (Number.isFinite(c.amount) ? c.amount : 0),
      0,
    );
    const pendingQty = pendingGoods.reduce(
      (sum, g) => sum + (Number.isFinite(g.quantity) ? g.quantity : 0),
      0,
    );
    return (
      <div className="space-y-2">
        <button
          type="button"
          disabled={!permittedPages.has("cheques")}
          onClick={() => onOpenPage("cheques")}
          className="flex w-full items-center justify-between rounded-lg border border-border/50 bg-background/60 px-2.5 py-2 text-left transition-colors hover:border-primary/40 hover:bg-background/90 disabled:cursor-default"
        >
          <div>
            <p className={cn("text-muted-foreground", subText)}>Uncleared cheques</p>
            <p className={cn("font-semibold tabular-nums", valueText)}>
              {pendingCheques.length}
            </p>
          </div>
          <span className={cn("font-medium tabular-nums text-primary", itemText)}>
            {formatMoney(pendingChequeAmount)}
          </span>
        </button>
        <button
          type="button"
          disabled={!permittedPages.has("pendingGoods")}
          onClick={() => onOpenPage("pendingGoods")}
          className="flex w-full items-center justify-between rounded-lg border border-border/50 bg-background/60 px-2.5 py-2 text-left transition-colors hover:border-primary/40 hover:bg-background/90 disabled:cursor-default"
        >
          <div>
            <p className={cn("text-muted-foreground", subText)}>Pending goods</p>
            <p className={cn("font-semibold tabular-nums", valueText)}>
              {pendingGoods.length} lines
            </p>
          </div>
          <span className={cn("font-medium tabular-nums text-muted-foreground", itemText)}>
            {pendingQty} qty
          </span>
        </button>
      </div>
    );
  }

  if (id === "recentActivity") {
    const rows = dashboard?.canSeeRecent ? dashboard.recent.slice(0, 4) : [];
    if (!rows.length) {
      return (
        <p className="text-muted-foreground">
          {dashboard?.canSeeRecent === false
            ? "Recent challans hidden for this account."
            : "No recent challans recorded."}
        </p>
      );
    }
    return (
      <div className="space-y-1.5">
        {rows.map((row) => {
          const isSale = row.type.toUpperCase().includes("SALE");
          const targetPage: Page = isSale ? "sale" : "purchase";
          const canOpen = permittedPages.has(targetPage);
          return (
            <button
              key={row.number}
              type="button"
              disabled={!canOpen}
              onClick={() => onOpenPage(targetPage)}
              className="flex w-full items-center justify-between gap-2 rounded-md border border-border/40 bg-background/60 px-2 py-1.5 text-left transition-colors hover:border-primary/40 hover:bg-background/90 disabled:cursor-default"
            >
              <div className="min-w-0">
                <p className={cn("truncate font-medium text-foreground", itemText)}>
                  {row.party || row.number}
                </p>
                <p className={cn("truncate text-muted-foreground", subText)}>
                  {row.number} · {row.date}
                </p>
              </div>
              <span className={cn("shrink-0 font-semibold tabular-nums text-foreground", itemText)}>
                {formatMoney(row.total)}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  if (id === "clockCalendar") {
    const time = clock.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    const weekday = clock.toLocaleDateString([], { weekday: "long" });
    const fullDate = clock.toLocaleDateString([], {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
    return (
      <div className="flex items-center justify-between gap-3">
        <div>
          <p
            className={cn(
              "font-semibold tracking-tight tabular-nums text-foreground",
              displaySize === "small"
                ? "text-xl"
                : displaySize === "large"
                  ? "text-[26px]"
                  : "text-2xl",
            )}
          >
            {time}
          </p>
          <p className={cn("font-medium text-muted-foreground", subText)}>
            {weekday}, {fullDate}
          </p>
        </div>
        <span className={cn("rounded-md border border-border/60 bg-background/70 px-2 py-1 font-medium text-muted-foreground", subText)}>
          {connection.mode === "remote" ? "Shared" : "Local"}
        </span>
      </div>
    );
  }

  const brands = (dashboard?.brandTotals ?? []).slice(0, 4);
  if (!brands.length) {
    return <p className="text-muted-foreground">No brand totals yet.</p>;
  }
  return (
    <div className="space-y-1.5">
      {brands.map((b) => (
        <div
          key={b.brand}
          className="flex items-center justify-between gap-2 rounded-md border border-border/40 bg-background/60 px-2 py-1.5"
        >
          <span className={cn("truncate font-medium text-foreground", itemText)}>{b.brand}</span>
          <span className={cn("shrink-0 tabular-nums text-muted-foreground", subText)}>
            S: {b.sales !== null ? formatMoney(b.sales) : "—"}
          </span>
        </div>
      ))}
    </div>
  );
}

export function DesktopWidgetLayer({
  widgets,
  stageSize,
  displaySize = "medium",
  data,
  onOpenPage,
  onMoveWidgets,
  onRemoveWidget,
}: {
  widgets: DesktopWidgetPlacement[];
  stageSize: StageSize;
  displaySize?: DesktopDisplaySize;
  data: DesktopWidgetData;
  onOpenPage: (page: Page) => void;
  onMoveWidgets: (next: DesktopWidgetPlacement[]) => void;
  onRemoveWidget: (id: DesktopWidgetId) => void;
}) {
  const widgetWidth = DESKTOP_DISPLAY_METRICS[displaySize].widgetWidth;
  const widgetHeight = DESKTOP_WIDGET_CELL_HEIGHT[displaySize];
  const [draggedWidget, setDraggedWidget] = useState<{
    id: DesktopWidgetId;
    x: number;
    y: number;
    targetCell: DesktopWidgetGridPosition;
  } | null>(null);

  const dragRef = useRef<{
    id: DesktopWidgetId;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const stageSizeRef = useRef(stageSize);
  stageSizeRef.current = stageSize;
  const displaySizeRef = useRef(displaySize);
  displaySizeRef.current = displaySize;
  const widgetsRef = useRef(widgets);
  widgetsRef.current = widgets;
  const onMoveRef = useRef(onMoveWidgets);
  onMoveRef.current = onMoveWidgets;

  useEffect(() => {
    const handleMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) < 6) return;
      drag.moved = true;
      const stage = stageSizeRef.current;
      const size = displaySizeRef.current;
      const w = DESKTOP_DISPLAY_METRICS[size].widgetWidth;
      const h = DESKTOP_WIDGET_CELL_HEIGHT[size];
      const nextX = Math.max(
        8,
        Math.min(stage.width - w - 8, drag.originX + dx),
      );
      const nextY = Math.max(
        8,
        Math.min(stage.height - h - 8, drag.originY + dy),
      );
      const targetCell = pixelToWidgetGrid(nextX, nextY, stage, size);
      setDraggedWidget({
        id: drag.id,
        x: Math.round(nextX),
        y: Math.round(nextY),
        targetCell,
      });
      document.body.style.cursor = "grabbing";
      document.body.style.userSelect = "none";
    };

    const handleUp = () => {
      const drag = dragRef.current;
      if (!drag) return;
      dragRef.current = null;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      if (drag.moved) {
        setDraggedWidget((current) => {
          if (current) {
            const next = moveWidgetInGrid(
              widgetsRef.current,
              current.id,
              current.targetCell,
              stageSizeRef.current,
              displaySizeRef.current,
            );
            onMoveRef.current(next);
          }
          return null;
        });
      }
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
    };
  }, []);

  const enabled = widgets.filter((w) => w.enabled);
  const resolvedPositions = useMemo(
    () => resolveWidgetGridPositions(widgets, stageSize, displaySize),
    [widgets, stageSize, displaySize],
  );

  const startDrag = (
    id: DesktopWidgetId,
    origin: { x: number; y: number },
    event: React.PointerEvent,
  ) => {
    if (event.button !== 0) return;
    dragRef.current = {
      id,
      startX: event.clientX,
      startY: event.clientY,
      originX: origin.x,
      originY: origin.y,
      moved: false,
    };
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <>
      {draggedWidget && (
        <div
          aria-hidden="true"
          style={{
            left: widgetGridToPixel(draggedWidget.targetCell, stageSize, displaySize).x,
            top: widgetGridToPixel(draggedWidget.targetCell, stageSize, displaySize).y,
            width: widgetWidth,
            height: widgetHeight,
            zIndex: 2,
          }}
          className="pointer-events-none absolute rounded-xl border-2 border-dashed border-primary/60 bg-primary/10 transition-all duration-75"
        />
      )}

      {enabled.map((placement) => {
        const def = DESKTOP_WIDGET_CATALOG.find((d) => d.id === placement.id);
        if (!def) return null;
        const gridPos = resolvedPositions[def.id] ?? { col: 0, row: 0 };
        const basePx = widgetGridToPixel(gridPos, stageSize, displaySize);
        const isDragging = draggedWidget?.id === def.id;
        const px = isDragging
          ? { x: draggedWidget.x, y: draggedWidget.y }
          : basePx;

        return (
          <div
            key={def.id}
            style={{
              left: px.x,
              top: px.y,
              zIndex: isDragging ? 5 : 2,
            }}
            className="pointer-events-none absolute"
          >
            <WidgetShell
              title={def.title}
              icon={def.icon}
              width={widgetWidth}
              height={widgetHeight}
              displaySize={displaySize}
              dragging={isDragging}
              onRemove={() => onRemoveWidget(def.id)}
              onDragStart={(e) => startDrag(def.id, basePx, e)}
            >
              {renderWidgetBody(def.id, data, onOpenPage, displaySize)}
            </WidgetShell>
          </div>
        );
      })}
    </>
  );
}

export function DesktopWidgetLibraryDialog({
  open,
  onOpenChange,
  widgets,
  onToggleWidget,
  onResetWidgets,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  widgets: DesktopWidgetPlacement[];
  onToggleWidget: (id: DesktopWidgetId) => void;
  onResetWidgets: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mdl2Icon name="grid" className="size-4 text-primary" />
            Desktop Widget Library
          </DialogTitle>
          <DialogDescription>
            Pin live office widgets to your desktop. Drag any widget header to reposition it.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 px-6 py-3 sm:grid-cols-2">
          {DESKTOP_WIDGET_CATALOG.map((def) => {
            const placement = widgets.find((w) => w.id === def.id);
            const active = Boolean(placement?.enabled);
            return (
              <button
                key={def.id}
                type="button"
                onClick={() => onToggleWidget(def.id)}
                className={cn(
                  "flex items-start gap-3 rounded-lg border p-3 text-left transition-colors",
                  active
                    ? "border-primary/60 bg-primary/8 text-foreground"
                    : "border-border bg-card/60 text-foreground hover:bg-muted/60",
                )}
              >
                <span
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-md border",
                    active
                      ? "border-primary/40 bg-primary/15 text-primary"
                      : "border-border bg-muted/50 text-muted-foreground",
                  )}
                >
                  <Mdl2Icon name={def.icon} className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold">
                      {def.title}
                    </span>
                    <span
                      className={cn(
                        "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium",
                        active
                          ? "bg-primary/15 text-primary"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {active ? "Pinned" : "Add"}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">
                    {def.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
        <DialogFooter className="sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onResetWidgets}
          >
            Reset to defaults
          </Button>
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
