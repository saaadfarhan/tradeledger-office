import { pageNames, type Page } from "../app/navigation.ts";

export const MIN_DESKTOP_WINDOW_WIDTH = 440;
export const MIN_DESKTOP_WINDOW_HEIGHT = 320;
export const DESKTOP_WINDOW_ZOOM_MIN = 0.7;
export const DESKTOP_WINDOW_ZOOM_MAX = 1.5;
export const DESKTOP_WINDOW_ZOOM_STEP = 0.1;

export function clampWindowZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  const clamped = Math.min(
    DESKTOP_WINDOW_ZOOM_MAX,
    Math.max(DESKTOP_WINDOW_ZOOM_MIN, value),
  );
  return Math.round(clamped * 100) / 100;
}

export type DesktopIconSize = "small" | "medium" | "large";
export type DesktopDisplaySize = DesktopIconSize;

export const DESKTOP_ICON_METRICS: Record<
  DesktopIconSize,
  { cellW: number; cellH: number }
> = {
  small: { cellW: 78, cellH: 84 },
  medium: { cellW: 92, cellH: 98 },
  large: { cellW: 102, cellH: 108 },
};

export const DESKTOP_DISPLAY_METRICS: Record<
  DesktopDisplaySize,
  {
    widgetWidth: number;
    contentZoom: number;
  }
> = {
  small: { widgetWidth: 244, contentZoom: 0.92 },
  medium: { widgetWidth: 276, contentZoom: 1 },
  large: { widgetWidth: 298, contentZoom: 1.04 },
};

export const DESKTOP_ICON_CELL_W = DESKTOP_ICON_METRICS.medium.cellW;
export const DESKTOP_ICON_CELL_H = DESKTOP_ICON_METRICS.medium.cellH;
export const DESKTOP_ICON_GAP = 8;
export const DESKTOP_ICON_PAD = 12;

export interface DesktopIconPosition {
  col: number;
  row: number;
}

export type DesktopIconLayout = Partial<Record<Page, DesktopIconPosition>>;

export interface StageSize {
  width: number;
  height: number;
}

export interface DesktopWindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SnapZone = "left" | "right" | "maximize" | null;

export interface SerializedDesktopWindow {
  page: Page;
  x: number;
  y: number;
  width: number;
  height: number;
  minimized: boolean;
  maximized: boolean;
  zIndex: number;
  zoom?: number;
}

export interface DesktopWorkspaceSnapshot {
  windows: SerializedDesktopWindow[];
  activePage: Page | null;
}

const VALID_PAGES = new Set<string>(Object.keys(pageNames));

export function isValidDesktopPage(value: unknown): value is Page {
  return typeof value === "string" && VALID_PAGES.has(value);
}

/**
 * Clamp floating window bounds so the title bar remains reachable inside the stage.
 */
export function clampWindowBounds(
  bounds: DesktopWindowBounds,
  stage: StageSize,
): DesktopWindowBounds {
  const stageW = Math.max(MIN_DESKTOP_WINDOW_WIDTH, Math.round(stage.width));
  const stageH = Math.max(MIN_DESKTOP_WINDOW_HEIGHT, Math.round(stage.height));
  const width = Math.max(
    MIN_DESKTOP_WINDOW_WIDTH,
    Math.min(stageW, Math.round(bounds.width)),
  );
  const height = Math.max(
    MIN_DESKTOP_WINDOW_HEIGHT,
    Math.min(stageH, Math.round(bounds.height)),
  );
  const minX = Math.min(0, -width + 160);
  const maxX = Math.max(0, stageW - 160);
  const maxY = Math.max(0, stageH - 40);
  const x = Math.max(minX, Math.min(maxX, Math.round(bounds.x)));
  const y = Math.max(0, Math.min(maxY, Math.round(bounds.y)));
  return { x, y, width, height };
}

/**
 * Compute target bounds for Aero Snap zones within the desktop stage.
 */
export function computeSnapBounds(
  zone: Exclude<SnapZone, null>,
  stage: StageSize,
): DesktopWindowBounds {
  const stageW = Math.max(MIN_DESKTOP_WINDOW_WIDTH, Math.round(stage.width));
  const stageH = Math.max(MIN_DESKTOP_WINDOW_HEIGHT, Math.round(stage.height));
  if (zone === "left") {
    return {
      x: 0,
      y: 0,
      width: Math.max(MIN_DESKTOP_WINDOW_WIDTH, Math.floor(stageW / 2)),
      height: stageH,
    };
  }
  if (zone === "right") {
    const half = Math.floor(stageW / 2);
    const width = Math.max(MIN_DESKTOP_WINDOW_WIDTH, stageW - half);
    return {
      x: Math.max(0, stageW - width),
      y: 0,
      width,
      height: stageH,
    };
  }
  return { x: 0, y: 0, width: stageW, height: stageH };
}

/**
 * Compute cascaded window bounds for a window at `index`.
 */
export function computeCascadeBounds(
  index: number,
  stage: StageSize,
): DesktopWindowBounds {
  const stageW = Math.max(MIN_DESKTOP_WINDOW_WIDTH, Math.round(stage.width));
  const stageH = Math.max(MIN_DESKTOP_WINDOW_HEIGHT, Math.round(stage.height));
  const leftMargin = stageW >= 960 ? 112 : 16;
  const width = Math.min(920, Math.max(MIN_DESKTOP_WINDOW_WIDTH, stageW - leftMargin - 48));
  const height = Math.min(620, Math.max(MIN_DESKTOP_WINDOW_HEIGHT, stageH - 64));
  const step = (index % 6) * 28;
  return clampWindowBounds(
    {
      x: leftMargin + step,
      y: 16 + step,
      width,
      height,
    },
    stage,
  );
}

/**
 * Compute grid-tiled bounds for `count` visible windows.
 */
export function computeTileLayout(
  count: number,
  stage: StageSize,
): DesktopWindowBounds[] {
  if (count <= 0) return [];
  const stageW = Math.max(MIN_DESKTOP_WINDOW_WIDTH, Math.round(stage.width));
  const stageH = Math.max(MIN_DESKTOP_WINDOW_HEIGHT, Math.round(stage.height));
  const leftInset = stageW >= 1020 ? 104 : 12;
  const gap = 12;
  const usableW = Math.max(MIN_DESKTOP_WINDOW_WIDTH, stageW - leftInset - gap);
  const cols = count === 1 ? 1 : usableW >= MIN_DESKTOP_WINDOW_WIDTH * 2 + gap ? 2 : 1;
  const rows = Math.ceil(count / cols);
  const cellW = Math.max(
    MIN_DESKTOP_WINDOW_WIDTH,
    Math.floor((usableW - (cols - 1) * gap) / cols),
  );
  const cellH = Math.max(
    MIN_DESKTOP_WINDOW_HEIGHT,
    Math.floor((stageH - (rows + 1) * gap) / rows),
  );

  return Array.from({ length: count }, (_, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    return clampWindowBounds(
      {
        x: leftInset + col * (cellW + gap),
        y: gap + row * (cellH + gap),
        width: cellW,
        height: cellH,
      },
      stage,
    );
  });
}

/**
 * Validate and sanitize a parsed desktop workspace snapshot from storage.
 */
export function sanitizeDesktopSnapshot(
  raw: unknown,
  stage: StageSize,
): DesktopWorkspaceSnapshot {
  if (!raw || typeof raw !== "object") {
    return { windows: [], activePage: null };
  }
  const obj = raw as Record<string, unknown>;
  const rawWindows = Array.isArray(obj.windows) ? obj.windows : [];
  const seenPages = new Set<Page>();
  const windows: SerializedDesktopWindow[] = [];

  for (const item of rawWindows) {
    if (!item || typeof item !== "object") continue;
    const w = item as Record<string, unknown>;
    if (!isValidDesktopPage(w.page) || seenPages.has(w.page)) continue;
    seenPages.add(w.page);
    const bounds = clampWindowBounds(
      {
        x: typeof w.x === "number" && Number.isFinite(w.x) ? w.x : 112,
        y: typeof w.y === "number" && Number.isFinite(w.y) ? w.y : 20,
        width:
          typeof w.width === "number" && Number.isFinite(w.width) ? w.width : 820,
        height:
          typeof w.height === "number" && Number.isFinite(w.height) ? w.height : 540,
      },
      stage,
    );
    windows.push({
      page: w.page,
      ...bounds,
      minimized: Boolean(w.minimized),
      maximized: Boolean(w.maximized),
      zIndex:
        typeof w.zIndex === "number" && Number.isFinite(w.zIndex)
          ? Math.max(10, Math.round(w.zIndex))
          : 10 + windows.length,
      zoom:
        typeof w.zoom === "number" && Number.isFinite(w.zoom)
          ? clampWindowZoom(w.zoom)
          : 1,
    });
  }

  const activePage =
    isValidDesktopPage(obj.activePage) && seenPages.has(obj.activePage)
      ? obj.activePage
      : null;

  return { windows, activePage };
}

export function getIconGridBounds(
  stage: StageSize,
  size: DesktopIconSize = "medium",
): { maxCols: number; maxRows: number } {
  const { cellW, cellH } = DESKTOP_ICON_METRICS[size];
  const stepX = cellW + DESKTOP_ICON_GAP;
  const stepY = cellH + DESKTOP_ICON_GAP;
  const maxCols = Math.max(
    1,
    Math.floor((stage.width - DESKTOP_ICON_PAD * 2 + DESKTOP_ICON_GAP) / stepX),
  );
  const maxRows = Math.max(
    1,
    Math.floor((stage.height - DESKTOP_ICON_PAD * 2 + DESKTOP_ICON_GAP) / stepY),
  );
  return { maxCols, maxRows };
}

export function iconGridToPixel(
  pos: DesktopIconPosition,
  size: DesktopIconSize = "medium",
): { x: number; y: number } {
  const { cellW, cellH } = DESKTOP_ICON_METRICS[size];
  return {
    x: DESKTOP_ICON_PAD + pos.col * (cellW + DESKTOP_ICON_GAP),
    y: DESKTOP_ICON_PAD + pos.row * (cellH + DESKTOP_ICON_GAP),
  };
}

export function pixelToIconGrid(
  x: number,
  y: number,
  stage: StageSize,
  size: DesktopIconSize = "medium",
): DesktopIconPosition {
  const { maxCols, maxRows } = getIconGridBounds(stage, size);
  const { cellW, cellH } = DESKTOP_ICON_METRICS[size];
  const stepX = cellW + DESKTOP_ICON_GAP;
  const stepY = cellH + DESKTOP_ICON_GAP;
  const col = Math.max(
    0,
    Math.min(maxCols - 1, Math.round((x - DESKTOP_ICON_PAD) / stepX)),
  );
  const row = Math.max(
    0,
    Math.min(maxRows - 1, Math.round((y - DESKTOP_ICON_PAD) / stepY)),
  );
  return { col, row };
}

/**
 * Resolve every permitted shortcut to a unique `(col, row)` grid cell,
 * honoring saved positions where valid and filling remaining icons column-major.
 */
export function resolveIconGridPositions(
  pages: Page[],
  saved: DesktopIconLayout,
  stage: StageSize,
  size: DesktopIconSize = "medium",
): Record<Page, DesktopIconPosition> {
  const { maxCols, maxRows } = getIconGridBounds(stage, size);
  const occupied = new Set<string>();
  const result = {} as Record<Page, DesktopIconPosition>;

  for (const page of pages) {
    const pos = saved[page];
    if (
      pos &&
      typeof pos.col === "number" &&
      typeof pos.row === "number" &&
      Number.isFinite(pos.col) &&
      Number.isFinite(pos.row)
    ) {
      const col = Math.max(0, Math.min(maxCols - 1, Math.round(pos.col)));
      const row = Math.max(0, Math.min(maxRows - 1, Math.round(pos.row)));
      const key = `${col}:${row}`;
      if (!occupied.has(key)) {
        occupied.add(key);
        result[page] = { col, row };
      }
    }
  }

  let cursorCol = 0;
  let cursorRow = 0;
  for (const page of pages) {
    if (result[page]) continue;
    while (occupied.has(`${cursorCol}:${cursorRow}`)) {
      cursorRow += 1;
      if (cursorRow >= maxRows) {
        cursorRow = 0;
        cursorCol += 1;
      }
    }
    occupied.add(`${cursorCol}:${cursorRow}`);
    result[page] = { col: cursorCol, row: cursorRow };
  }

  return result;
}

/**
 * Move an icon to `targetCell`, swapping with any existing occupant.
 */
export function moveIconInGrid(
  pages: Page[],
  saved: DesktopIconLayout,
  page: Page,
  targetCell: DesktopIconPosition,
  stage: StageSize,
  size: DesktopIconSize = "medium",
): DesktopIconLayout {
  const resolved = resolveIconGridPositions(pages, saved, stage, size);
  const fromCell = resolved[page];
  const occupant = pages.find(
    (other) =>
      other !== page &&
      resolved[other]?.col === targetCell.col &&
      resolved[other]?.row === targetCell.row,
  );
  const next: DesktopIconLayout = { ...resolved, [page]: targetCell };
  if (occupant && fromCell) {
    next[occupant] = fromCell;
  }
  return next;
}
