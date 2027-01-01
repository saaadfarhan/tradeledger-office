import type { Mdl2GlyphName } from "@/components/ui/mdl2-icon";
import {
  DESKTOP_DISPLAY_METRICS,
  type DesktopDisplaySize,
  type StageSize,
} from "./desktop-windows.ts";

export type DesktopWidgetId =
  | "todayPulse"
  | "quickActions"
  | "pendingCheques"
  | "recentActivity"
  | "clockCalendar"
  | "brandSummary";

export interface DesktopWidgetDefinition {
  id: DesktopWidgetId;
  title: string;
  description: string;
  icon: Mdl2GlyphName;
  defaultEnabled: boolean;
}

export interface DesktopWidgetGridPosition {
  col: number;
  row: number;
}

export interface DesktopWidgetPlacement {
  id: DesktopWidgetId;
  enabled: boolean;
  col?: number;
  row?: number;
}

export const DESKTOP_WIDGET_GAP = 8;
export const DESKTOP_WIDGET_PAD_X = 14;
export const DESKTOP_WIDGET_PAD_Y = 10;

export const DESKTOP_WIDGET_CELL_HEIGHT: Record<DesktopDisplaySize, number> = {
  small: 148,
  medium: 164,
  large: 180,
};

export const DESKTOP_WIDGET_CATALOG: DesktopWidgetDefinition[] = [
  {
    id: "todayPulse",
    title: "Today's Pulse",
    description: "Purchases, sales, challans today, and stocked items.",
    icon: "dashboard",
    defaultEnabled: true,
  },
  {
    id: "quickActions",
    title: "Quick Launch",
    description: "One-click shortcuts to common vouchers and challans.",
    icon: "command",
    defaultEnabled: true,
  },
  {
    id: "pendingCheques",
    title: "Pending Queue",
    description: "Uncleared cheques and pending goods awaiting dispatch.",
    icon: "walletCards",
    defaultEnabled: true,
  },
  {
    id: "recentActivity",
    title: "Recent Challans",
    description: "Latest purchase and sale challans with party totals.",
    icon: "history",
    defaultEnabled: false,
  },
  {
    id: "clockCalendar",
    title: "Clock & Date",
    description: "Live office clock, day of week, and connection status.",
    icon: "calendarDay",
    defaultEnabled: false,
  },
  {
    id: "brandSummary",
    title: "Brand Totals",
    description: "Top brand purchase and sale activity snapshot.",
    icon: "report",
    defaultEnabled: false,
  },
];

const VALID_WIDGET_IDS = new Set<string>(DESKTOP_WIDGET_CATALOG.map((w) => w.id));

export function createDefaultDesktopWidgets(): DesktopWidgetPlacement[] {
  return DESKTOP_WIDGET_CATALOG.map((def) => ({
    id: def.id,
    enabled: def.defaultEnabled,
  }));
}

export function sanitizeDesktopWidgets(raw: unknown): DesktopWidgetPlacement[] {
  const defaults = createDefaultDesktopWidgets();
  if (!Array.isArray(raw)) return defaults;

  const byId = new Map<DesktopWidgetId, DesktopWidgetPlacement>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.id !== "string" || !VALID_WIDGET_IDS.has(obj.id)) continue;
    const id = obj.id as DesktopWidgetId;
    const placement: DesktopWidgetPlacement = {
      id,
      enabled: Boolean(obj.enabled),
    };
    if (
      typeof obj.col === "number" &&
      Number.isFinite(obj.col) &&
      typeof obj.row === "number" &&
      Number.isFinite(obj.row)
    ) {
      placement.col = Math.max(0, Math.round(obj.col));
      placement.row = Math.max(0, Math.round(obj.row));
    }
    byId.set(id, placement);
  }

  return defaults.map((def) => byId.get(def.id) ?? def);
}

export function getWidgetGridSteps(
  stage: StageSize,
  displaySize: DesktopDisplaySize = "large",
): { maxCols: number; maxRows: number; stepX: number; stepY: number } {
  const cellW = DESKTOP_DISPLAY_METRICS[displaySize].widgetWidth;
  const cellH = DESKTOP_WIDGET_CELL_HEIGHT[displaySize];
  const minStepX = cellW + DESKTOP_WIDGET_GAP;
  const minStepY = cellH + DESKTOP_WIDGET_GAP;
  const maxCols = Math.max(
    1,
    Math.floor((stage.width - DESKTOP_WIDGET_PAD_X * 2 + DESKTOP_WIDGET_GAP) / minStepX),
  );
  const maxRows = Math.max(
    1,
    Math.floor((stage.height - DESKTOP_WIDGET_PAD_Y * 2 + DESKTOP_WIDGET_GAP) / minStepY),
  );
  return { maxCols, maxRows, stepX: minStepX, stepY: minStepY };
}

export function getWidgetGridBounds(
  stage: StageSize,
  displaySize: DesktopDisplaySize = "large",
): { maxCols: number; maxRows: number } {
  const { maxCols, maxRows } = getWidgetGridSteps(stage, displaySize);
  return { maxCols, maxRows };
}

export function widgetGridToPixel(
  pos: DesktopWidgetGridPosition,
  stage: StageSize,
  displaySize: DesktopDisplaySize = "large",
): { x: number; y: number } {
  const cellW = DESKTOP_DISPLAY_METRICS[displaySize].widgetWidth;
  const { stepX, stepY } = getWidgetGridSteps(stage, displaySize);
  const x = Math.max(
    DESKTOP_WIDGET_PAD_X,
    stage.width - DESKTOP_WIDGET_PAD_X - cellW - pos.col * stepX,
  );
  const y = DESKTOP_WIDGET_PAD_Y + pos.row * stepY;
  return { x: Math.round(x), y: Math.round(y) };
}

export function pixelToWidgetGrid(
  x: number,
  y: number,
  stage: StageSize,
  displaySize: DesktopDisplaySize = "large",
): DesktopWidgetGridPosition {
  const { maxCols, maxRows, stepX, stepY } = getWidgetGridSteps(stage, displaySize);
  const cellW = DESKTOP_DISPLAY_METRICS[displaySize].widgetWidth;
  const rightOriginX = stage.width - DESKTOP_WIDGET_PAD_X - cellW;
  const col = Math.max(
    0,
    Math.min(maxCols - 1, Math.round((rightOriginX - x) / stepX)),
  );
  const row = Math.max(
    0,
    Math.min(maxRows - 1, Math.round((y - DESKTOP_WIDGET_PAD_Y) / stepY)),
  );
  return { col, row };
}

export function getWidgetRects(
  widgets: DesktopWidgetPlacement[],
  stage: StageSize,
  displaySize: DesktopDisplaySize = "large",
): Array<{ x: number; y: number; width: number; height: number }> {
  const enabled = widgets.filter((w) => w.enabled);
  if (!enabled.length) return [];
  const resolved = resolveWidgetGridPositions(widgets, stage, displaySize);
  const width = DESKTOP_DISPLAY_METRICS[displaySize].widgetWidth;
  const height = DESKTOP_WIDGET_CELL_HEIGHT[displaySize];
  return enabled.flatMap((widget) => {
    const pos = resolved[widget.id];
    if (!pos) return [];
    const point = widgetGridToPixel(pos, stage, displaySize);
    return [{ x: point.x, y: point.y, width, height }];
  });
}

export function resolveWidgetGridPositions(
  placements: DesktopWidgetPlacement[],
  stage: StageSize,
  displaySize: DesktopDisplaySize = "large",
): Partial<Record<DesktopWidgetId, DesktopWidgetGridPosition>> {
  const { maxCols, maxRows } = getWidgetGridBounds(stage, displaySize);
  const enabled = placements.filter((w) => w.enabled);
  const occupied = new Set<string>();
  const result: Partial<Record<DesktopWidgetId, DesktopWidgetGridPosition>> = {};

  for (const w of enabled) {
    if (
      typeof w.col === "number" &&
      typeof w.row === "number" &&
      Number.isFinite(w.col) &&
      Number.isFinite(w.row)
    ) {
      const col = Math.max(0, Math.min(maxCols - 1, Math.round(w.col)));
      const row = Math.max(0, Math.min(maxRows - 1, Math.round(w.row)));
      const key = `${col}:${row}`;
      if (!occupied.has(key)) {
        occupied.add(key);
        result[w.id] = { col, row };
      }
    }
  }

  let cursorCol = 0;
  let cursorRow = 0;
  for (const w of enabled) {
    if (result[w.id]) continue;
    while (occupied.has(`${cursorCol}:${cursorRow}`)) {
      cursorRow += 1;
      if (cursorRow >= maxRows) {
        cursorRow = 0;
        cursorCol += 1;
      }
    }
    occupied.add(`${cursorCol}:${cursorRow}`);
    result[w.id] = { col: cursorCol, row: cursorRow };
  }

  return result;
}

export function moveWidgetInGrid(
  placements: DesktopWidgetPlacement[],
  id: DesktopWidgetId,
  targetCell: DesktopWidgetGridPosition,
  stage: StageSize,
  displaySize: DesktopDisplaySize = "large",
): DesktopWidgetPlacement[] {
  const resolved = resolveWidgetGridPositions(placements, stage, displaySize);
  const fromCell = resolved[id];
  const occupant = placements.find(
    (other) =>
      other.enabled &&
      other.id !== id &&
      resolved[other.id]?.col === targetCell.col &&
      resolved[other.id]?.row === targetCell.row,
  );

  return placements.map((w) => {
    if (!w.enabled) return w;
    if (w.id === id) {
      return { ...w, col: targetCell.col, row: targetCell.row };
    }
    if (occupant && w.id === occupant.id && fromCell) {
      return { ...w, col: fromCell.col, row: fromCell.row };
    }
    const pos = resolved[w.id];
    return pos ? { ...w, col: pos.col, row: pos.row } : w;
  });
}
