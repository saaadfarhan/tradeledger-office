import {
  sanitizeDesktopWidgets,
  type DesktopWidgetPlacement,
} from "./desktop-widgets";
import {
  isValidDesktopPage,
  sanitizeDesktopSnapshot,
  type DesktopIconLayout,
  type DesktopIconSize,
  type DesktopWorkspaceSnapshot,
  type StageSize,
} from "./desktop-windows";

export const TABLE_PAGE_SIZE_KEY = "purchase-sale-table-page-size";
export const TABLE_PAGE_SIZE_EVENT = "purchase-sale-table-page-size-change";
export const TABLE_PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;
export const DESKTOP_MODE_KEY = "purchase-sale-desktop-mode";
export const DESKTOP_WINDOWS_KEY = "purchase-sale-desktop-windows";
export const DESKTOP_ICON_LAYOUT_KEY = "purchase-sale-desktop-icons";
export const DESKTOP_ICON_SIZE_KEY = "purchase-sale-desktop-icon-size";
export const DESKTOP_WIDGETS_KEY = "purchase-sale-desktop-widgets";

export function readDesktopMode(): boolean {
  try {
    return window.localStorage.getItem(DESKTOP_MODE_KEY) === "true";
  } catch {
    return false;
  }
}

export function saveDesktopMode(enabled: boolean) {
  try {
    window.localStorage.setItem(DESKTOP_MODE_KEY, String(enabled));
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function readDesktopWorkspaceSnapshot(
  stage: StageSize = {
    width: typeof window !== "undefined" ? window.innerWidth : 1280,
    height: typeof window !== "undefined" ? Math.max(400, window.innerHeight - 100) : 720,
  },
): DesktopWorkspaceSnapshot {
  try {
    const raw = window.localStorage.getItem(DESKTOP_WINDOWS_KEY);
    if (!raw) return { windows: [], activePage: null };
    return sanitizeDesktopSnapshot(JSON.parse(raw), stage);
  } catch {
    return { windows: [], activePage: null };
  }
}

export function saveDesktopWorkspaceSnapshot(snapshot: DesktopWorkspaceSnapshot) {
  try {
    window.localStorage.setItem(DESKTOP_WINDOWS_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function readDesktopIconLayout(): DesktopIconLayout {
  try {
    const raw = window.localStorage.getItem(DESKTOP_ICON_LAYOUT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return {};
    const layout: DesktopIconLayout = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (!isValidDesktopPage(key) || !value || typeof value !== "object") continue;
      const pos = value as Record<string, unknown>;
      if (
        typeof pos.col === "number" &&
        Number.isFinite(pos.col) &&
        typeof pos.row === "number" &&
        Number.isFinite(pos.row)
      ) {
        layout[key] = { col: Math.max(0, Math.round(pos.col)), row: Math.max(0, Math.round(pos.row)) };
      }
    }
    return layout;
  } catch {
    return {};
  }
}

export function saveDesktopIconLayout(layout: DesktopIconLayout) {
  try {
    window.localStorage.setItem(DESKTOP_ICON_LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function readDesktopIconSize(): DesktopIconSize {
  try {
    const raw = window.localStorage.getItem(DESKTOP_ICON_SIZE_KEY);
    if (raw === "small" || raw === "medium" || raw === "large") return raw;
    return "large";
  } catch {
    return "large";
  }
}

export function saveDesktopIconSize(size: DesktopIconSize) {
  try {
    window.localStorage.setItem(DESKTOP_ICON_SIZE_KEY, size);
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function readDesktopWidgets(): DesktopWidgetPlacement[] {
  try {
    const raw = window.localStorage.getItem(DESKTOP_WIDGETS_KEY);
    if (!raw) return sanitizeDesktopWidgets(null);
    return sanitizeDesktopWidgets(JSON.parse(raw));
  } catch {
    return sanitizeDesktopWidgets(null);
  }
}

export function saveDesktopWidgets(widgets: DesktopWidgetPlacement[]) {
  try {
    window.localStorage.setItem(DESKTOP_WIDGETS_KEY, JSON.stringify(widgets));
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function readTablePageSize() {
  const saved = Number(window.localStorage.getItem(TABLE_PAGE_SIZE_KEY));
  return TABLE_PAGE_SIZE_OPTIONS.includes(
    saved as (typeof TABLE_PAGE_SIZE_OPTIONS)[number],
  )
    ? saved
    : 25;
}

export function saveTablePageSize(pageSize: number) {
  if (
    !TABLE_PAGE_SIZE_OPTIONS.includes(
      pageSize as (typeof TABLE_PAGE_SIZE_OPTIONS)[number],
    )
  )
    return;
  window.localStorage.setItem(TABLE_PAGE_SIZE_KEY, String(pageSize));
  window.dispatchEvent(
    new CustomEvent<number>(TABLE_PAGE_SIZE_EVENT, { detail: pageSize }),
  );
}
