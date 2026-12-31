import { useEffect, useRef, type ReactNode } from "react";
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
  displaySize,
  onRemove,
  onDragStart,
  children,
}: {
  title: string;
  icon: Mdl2GlyphName;
  width: number;
  displaySize: DesktopDisplaySize;
  onRemove: () => void;
  onDragStart: (event: React.PointerEvent) => void;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={`${title} widget`}
      className="group/widget pointer-events-auto flex flex-col overflow-hidden rounded-xl border border-border/75 bg-card/85 text-card-foreground shadow-sm backdrop-blur-md transition-shadow hover:border-border hover:shadow-md"
      style={{ width }}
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
): ReactNode {
  const { dashboard, cheques, pendingGoods, connection, clock, permittedPages } = data;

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
              <span className="text-[10px] text-muted-foreground">{stat.label}</span>
              <span className="mt-0.5 text-base font-semibold tabular-nums text-foreground">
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
            className="h-8 justify-start gap-2 bg-background/70 px-2.5 text-[11px] font-medium"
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
            <p className="text-[10px] text-muted-foreground">Uncleared cheques</p>
            <p className="text-sm font-semibold tabular-nums">
              {pendingCheques.length}
            </p>
          </div>
          <span className="text-xs font-medium tabular-nums text-primary">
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
            <p className="text-[10px] text-muted-foreground">Pending goods</p>
            <p className="text-sm font-semibold tabular-nums">
              {pendingGoods.length} lines
            </p>
          </div>
          <span className="text-xs font-medium tabular-nums text-muted-foreground">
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
                <p className="truncate font-medium text-foreground">
                  {row.party || row.number}
                </p>
                <p className="truncate text-[10px] text-muted-foreground">
                  {row.number} · {row.date}
                </p>
              </div>
              <span className="shrink-0 font-semibold tabular-nums text-foreground">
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
          <p className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
            {time}
          </p>
          <p className="text-[11px] font-medium text-muted-foreground">
            {weekday}, {fullDate}
          </p>
        </div>
        <span className="rounded-md border border-border/60 bg-background/70 px-2 py-1 text-[10px] font-medium text-muted-foreground">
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
          <span className="truncate font-medium text-foreground">{b.brand}</span>
          <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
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
  onUpdateWidgetPosition,
  onRemoveWidget,
}: {
  widgets: DesktopWidgetPlacement[];
  stageSize: StageSize;
  displaySize?: DesktopDisplaySize;
  data: DesktopWidgetData;
  onOpenPage: (page: Page) => void;
  onUpdateWidgetPosition: (id: DesktopWidgetId, x: number, y: number) => void;
  onRemoveWidget: (id: DesktopWidgetId) => void;
}) {
  const widgetWidth = DESKTOP_DISPLAY_METRICS[displaySize].widgetWidth;
  const widgetWidthRef = useRef(widgetWidth);
  widgetWidthRef.current = widgetWidth;
  const dragRef = useRef<{
    id: DesktopWidgetId;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const stageSizeRef = useRef(stageSize);
  stageSizeRef.current = stageSize;
  const onUpdateRef = useRef(onUpdateWidgetPosition);
  onUpdateRef.current = onUpdateWidgetPosition;

  useEffect(() => {
    const handleMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const stage = stageSizeRef.current;
      const nextX = Math.max(
        12,
        Math.min(stage.width - widgetWidthRef.current - 12, drag.originX + (event.clientX - drag.startX)),
      );
      const nextY = Math.max(
        12,
        Math.min(stage.height - 96, drag.originY + (event.clientY - drag.startY)),
      );
      onUpdateRef.current(drag.id, Math.round(nextX), Math.round(nextY));
    };

    const handleUp = () => {
      if (dragRef.current) {
        dragRef.current = null;
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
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
  const docked = enabled.filter((w) => w.x === undefined || w.y === undefined);
  const floating = enabled.filter((w) => w.x !== undefined && w.y !== undefined);

  const startDrag = (
    id: DesktopWidgetId,
    event: React.PointerEvent,
  ) => {
    if (event.button !== 0) return;
    const card = (event.currentTarget as HTMLElement).closest("section");
    const stage = card?.parentElement?.closest("[data-desktop-stage]");
    const cardRect = card?.getBoundingClientRect();
    const stageRect = stage?.getBoundingClientRect();
    const originX =
      cardRect && stageRect
        ? cardRect.left - stageRect.left
        : Math.max(12, stageSize.width - widgetWidth - 16);
    const originY = cardRect && stageRect ? cardRect.top - stageRect.top : 16;

    dragRef.current = {
      id,
      startX: event.clientX,
      startY: event.clientY,
      originX,
      originY,
    };
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <>
      {docked.length > 0 && (
        <div
          aria-label="Desktop widgets"
          className="pointer-events-none absolute top-3 right-4 bottom-12 z-[2] flex flex-col items-end gap-3 overflow-y-auto pr-0.5"
        >
          {docked.map((placement) => {
            const def = DESKTOP_WIDGET_CATALOG.find((d) => d.id === placement.id);
            if (!def) return null;
            return (
              <WidgetShell
                key={def.id}
                title={def.title}
                icon={def.icon}
                width={widgetWidth}
                displaySize={displaySize}
                onRemove={() => onRemoveWidget(def.id)}
                onDragStart={(e) => startDrag(def.id, e)}
              >
                {renderWidgetBody(def.id, data, onOpenPage)}
              </WidgetShell>
            );
          })}
        </div>
      )}

      {floating.map((placement) => {
        const def = DESKTOP_WIDGET_CATALOG.find((d) => d.id === placement.id);
        if (!def) return null;
        const left = Math.max(
          12,
          Math.min(stageSize.width - widgetWidth - 12, placement.x ?? 16),
        );
        const top = Math.max(12, Math.min(stageSize.height - 96, placement.y ?? 16));
        return (
          <div
            key={def.id}
            style={{ left, top, zIndex: 3 }}
            className="pointer-events-none absolute"
          >
            <WidgetShell
              title={def.title}
              icon={def.icon}
              width={widgetWidth}
              displaySize={displaySize}
              onRemove={() => onRemoveWidget(def.id)}
              onDragStart={(e) => startDrag(def.id, e)}
            >
              {renderWidgetBody(def.id, data, onOpenPage)}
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
