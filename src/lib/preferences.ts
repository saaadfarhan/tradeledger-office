import {
  sanitizeDesktopWidgets,
  type DesktopWidgetPlacement,
} from "./desktop-widgets";
import {
  clampWindowBounds,
  clampWindowZoom,
  isValidDesktopPage,
  sanitizeDesktopSnapshot,
  type DesktopIconLayout,
  type DesktopIconSize,
  type DesktopWindowBounds,
  type DesktopWorkspaceSnapshot,
  type StageSize,
} from "./desktop-windows";
import type { Page } from "../app/navigation.ts";

export const TABLE_PAGE_SIZE_KEY = "purchase-sale-table-page-size";
export const TABLE_PAGE_SIZE_EVENT = "purchase-sale-table-page-size-change";
export const TABLE_PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;
export const DESKTOP_MODE_KEY = "purchase-sale-desktop-mode";
export const DESKTOP_WINDOWS_KEY = "purchase-sale-desktop-windows";
export const DESKTOP_WINDOW_MEMORY_KEY = "purchase-sale-desktop-window-memory";
export const DESKTOP_TASKBAR_PINS_KEY = "purchase-sale-desktop-taskbar-pins";
export const DESKTOP_SHORTCUTS_KEY = "purchase-sale-desktop-shortcuts";
export const DESKTOP_ICON_LAYOUT_KEY = "purchase-sale-desktop-icons";
export const DESKTOP_ICON_AUTO_ARRANGE_KEY = "purchase-sale-desktop-icon-auto-arrange";
export const DESKTOP_ICON_SIZE_KEY = "purchase-sale-desktop-icon-size";
export const DESKTOP_WIDGETS_KEY = "purchase-sale-desktop-widgets";
export const DESKTOP_WALLPAPER_KEY = "purchase-sale-desktop-wallpaper";
export const DESKTOP_WALLPAPER_EVENT = "purchase-sale-desktop-wallpaper-change";
export const REMEMBERED_USERNAME_KEY = "purchase-sale-remembered-username";

export interface RememberedWindowState extends DesktopWindowBounds {
  maximized: boolean;
  zoom: number;
}

export type DesktopWindowMemory = Partial<Record<Page, RememberedWindowState>>;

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

export function readDesktopWindowMemory(
  stage: StageSize = {
    width: typeof window !== "undefined" ? window.innerWidth : 1280,
    height: typeof window !== "undefined" ? Math.max(400, window.innerHeight - 100) : 720,
  },
): DesktopWindowMemory {
  try {
    const raw = window.localStorage.getItem(DESKTOP_WINDOW_MEMORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return {};
    const result: DesktopWindowMemory = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (!isValidDesktopPage(key) || !val || typeof val !== "object") continue;
      const obj = val as Record<string, unknown>;
      const bounds = clampWindowBounds(
        {
          x: typeof obj.x === "number" && Number.isFinite(obj.x) ? obj.x : 112,
          y: typeof obj.y === "number" && Number.isFinite(obj.y) ? obj.y : 20,
          width:
            typeof obj.width === "number" && Number.isFinite(obj.width) ? obj.width : 820,
          height:
            typeof obj.height === "number" && Number.isFinite(obj.height) ? obj.height : 540,
        },
        stage,
      );
      result[key] = {
        ...bounds,
        maximized: Boolean(obj.maximized),
        zoom:
          typeof obj.zoom === "number" && Number.isFinite(obj.zoom)
            ? clampWindowZoom(obj.zoom)
            : 1,
      };
    }
    return result;
  } catch {
    return {};
  }
}

export function saveDesktopWindowMemory(memory: DesktopWindowMemory) {
  try {
    window.localStorage.setItem(DESKTOP_WINDOW_MEMORY_KEY, JSON.stringify(memory));
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function readDesktopTaskbarPins(): Page[] {
  try {
    const raw = window.localStorage.getItem(DESKTOP_TASKBAR_PINS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter(isValidDesktopPage))];
  } catch {
    return [];
  }
}

export function saveDesktopTaskbarPins(pages: Page[]) {
  try {
    window.localStorage.setItem(DESKTOP_TASKBAR_PINS_KEY, JSON.stringify(pages));
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function readDesktopShortcuts(defaultPages: Page[]): Page[] {
  try {
    const raw = window.localStorage.getItem(DESKTOP_SHORTCUTS_KEY);
    if (!raw) return defaultPages;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return defaultPages;
    return [...new Set(parsed.filter(isValidDesktopPage))];
  } catch {
    return defaultPages;
  }
}

export function saveDesktopShortcuts(pages: Page[]) {
  try {
    window.localStorage.setItem(DESKTOP_SHORTCUTS_KEY, JSON.stringify(pages));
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

export function readDesktopIconAutoArrange(): boolean {
  try {
    const raw = window.localStorage.getItem(DESKTOP_ICON_AUTO_ARRANGE_KEY);
    if (raw === "true") return true;
    if (raw === "false") return false;
    return Object.keys(readDesktopIconLayout()).length === 0;
  } catch {
    return true;
  }
}

export function saveDesktopIconAutoArrange(enabled: boolean) {
  try {
    window.localStorage.setItem(DESKTOP_ICON_AUTO_ARRANGE_KEY, String(enabled));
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

export function readDesktopWallpaper(): string | null {
  try {
    const raw = window.localStorage.getItem(DESKTOP_WALLPAPER_KEY);
    return raw && raw.startsWith("data:image/") ? raw : null;
  } catch {
    return null;
  }
}

export function saveDesktopWallpaper(dataUrl: string | null) {
  try {
    if (dataUrl) {
      window.localStorage.setItem(DESKTOP_WALLPAPER_KEY, dataUrl);
    } else {
      window.localStorage.removeItem(DESKTOP_WALLPAPER_KEY);
    }
    window.dispatchEvent(
      new CustomEvent<string | null>(DESKTOP_WALLPAPER_EVENT, { detail: dataUrl }),
    );
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function readRememberedUsername(): string {
  try {
    return window.localStorage.getItem(REMEMBERED_USERNAME_KEY) || "";
  } catch {
    return "";
  }
}

export function saveRememberedUsername(username: string | null) {
  try {
    if (username && username.trim()) {
      window.localStorage.setItem(REMEMBERED_USERNAME_KEY, username.trim());
    } else {
      window.localStorage.removeItem(REMEMBERED_USERNAME_KEY);
    }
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
