import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import wallpaperDark from "@/assets/wallpaper-dark.jpg";
import wallpaperLight from "@/assets/wallpaper-light.jpg";
import { Mdl2Icon, type Mdl2GlyphName } from "@/components/ui/mdl2-icon";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { DesktopDialogProvider } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  CursorContextMenu,
  type ContextMenuAction,
  type ContextMenuPoint,
} from "@/components/context/CursorContextMenu";
import {
  DesktopWidgetLayer,
  DesktopWidgetLibraryDialog,
} from "@/components/desktop/DesktopWidgets";
import { cn } from "@/lib/utils";
import type { Page } from "@/app/navigation";
import type { Cheque, Dashboard, OfficeConnection, PendingGood } from "@/types";
import {
  createDefaultDesktopWidgets,
  getWidgetRects,
  type DesktopWidgetId,
  type DesktopWidgetPlacement,
} from "@/lib/desktop-widgets";
import {
  DESKTOP_DISPLAY_METRICS,
  DESKTOP_ICON_METRICS,
  DESKTOP_WINDOW_ZOOM_MAX,
  DESKTOP_WINDOW_ZOOM_MIN,
  DESKTOP_WINDOW_ZOOM_STEP,
  MIN_DESKTOP_WINDOW_HEIGHT,
  MIN_DESKTOP_WINDOW_WIDTH,
  clampWindowBounds,
  clampWindowZoom,
  computeSnapBounds,
  iconGridToPixel,
  moveIconInGrid,
  pixelToIconGrid,
  resolveIconGridPositions,
  type DesktopDisplaySize,
  type DesktopIconLayout,
  type DesktopIconPosition,
  type DesktopWindowBounds,
  type SnapZone,
  type StageSize,
} from "@/lib/desktop-windows";
import {
  DESKTOP_SHORTCUTS_KEY,
  DESKTOP_TASKBAR_PINS_KEY,
  DESKTOP_WALLPAPER_EVENT,
  readDesktopIconAutoArrange,
  readDesktopIconLayout,
  readDesktopIconSize,
  readDesktopShortcuts,
  readDesktopTaskbarPins,
  readDesktopWallpaper,
  readDesktopWidgets,
  saveDesktopIconAutoArrange,
  saveDesktopIconLayout,
  saveDesktopIconSize,
  saveDesktopShortcuts,
  saveDesktopTaskbarPins,
  saveDesktopWallpaper,
  saveDesktopWidgets,
} from "@/lib/preferences";

export interface DesktopWindow {
  id: string;
  page: Page;
  title: string;
  icon: Mdl2GlyphName;
  x: number;
  y: number;
  width: number;
  height: number;
  minimized: boolean;
  maximized: boolean;
  zIndex: number;
  zoom?: number;
}

export interface DesktopNavEntry {
  id: Page;
  label: string;
  icon: Mdl2GlyphName;
}

export interface DesktopNavGroup {
  title: string;
  icon: Mdl2GlyphName;
  pages: Page[];
}

type ResizeDirection = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

type DesktopContextState =
  | { kind: "desktop"; point: ContextMenuPoint }
  | { kind: "shortcut"; point: ContextMenuPoint; entry: DesktopNavEntry }
  | { kind: "start-app"; point: ContextMenuPoint; entry: DesktopNavEntry }
  | { kind: "pinned-app"; point: ContextMenuPoint; entry: DesktopNavEntry }
  | { kind: "window"; point: ContextMenuPoint; win: DesktopWindow }
  | null;

const SHORTCUT_ORDER: Page[] = [
  "home",
  "purchase",
  "sale",
  "payment",
  "cheques",
  "transfer",
  "pendingGoods",
  "accounts",
  "items",
  "rateList",
  "reports",
  "settings",
  "manual",
];

function WindowCaptionGlyph({
  kind,
}: {
  kind: "minimize" | "maximize" | "restore" | "close";
}) {
  if (kind === "minimize") {
    return (
      <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none">
        <path d="M0 5h10" stroke="currentColor" strokeWidth="1" />
      </svg>
    );
  }
  if (kind === "restore") {
    return (
      <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none">
        <path d="M2.5 2.5V0.5H9.5V7.5H7.5" stroke="currentColor" strokeWidth="1" />
        <rect x="0.5" y="2.5" width="7" height="7" stroke="currentColor" strokeWidth="1" />
      </svg>
    );
  }
  if (kind === "maximize") {
    return (
      <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none">
        <rect x="0.5" y="0.5" width="9" height="9" stroke="currentColor" strokeWidth="1" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none">
      <path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}

function DesktopWindowFrame({
  win,
  active,
  displaySize,
  stageRef,
  onFocus,
  onClose,
  onMinimize,
  onToggleMaximize,
  onZoomChange,
  onRestoreAndMove,
  onUpdateBounds,
  onSnap,
  onSnapPreview,
  onTitleBarContextMenu,
  children,
}: {
  win: DesktopWindow;
  active: boolean;
  displaySize: DesktopDisplaySize;
  stageRef: React.RefObject<HTMLDivElement | null>;
  onFocus: () => void;
  onClose: () => void;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onZoomChange: (zoom: number) => void;
  onRestoreAndMove: (bounds: DesktopWindowBounds) => void;
  onUpdateBounds: (bounds: DesktopWindowBounds) => void;
  onSnap: (zone: Exclude<SnapZone, null>) => void;
  onSnapPreview: (zone: SnapZone) => void;
  onTitleBarContextMenu: (point: ContextMenuPoint) => void;
  children: ReactNode;
}) {
  const dragState = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    fromMaximized: boolean;
    restored: boolean;
  } | null>(null);

  const resizeState = useRef<{
    dir: ResizeDirection;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    originW: number;
    originH: number;
  } | null>(null);

  const activeSnapRef = useRef<SnapZone>(null);
  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(null);
  const winRef = useRef(win);
  winRef.current = win;

  const callbacksRef = useRef({
    onRestoreAndMove,
    onUpdateBounds,
    onSnap,
    onSnapPreview,
  });
  callbacksRef.current = {
    onRestoreAndMove,
    onUpdateBounds,
    onSnap,
    onSnapPreview,
  };

  useEffect(() => {
    const getStageSize = (): StageSize => ({
      width: stageRef.current?.clientWidth ?? 1280,
      height: stageRef.current?.clientHeight ?? 720,
    });

    const handlePointerMove = (event: PointerEvent) => {
      const stage = stageRef.current;
      const stageRect = stage?.getBoundingClientRect();
      const stageSize = getStageSize();

      if (dragState.current) {
        const drag = dragState.current;
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;

        if (drag.fromMaximized && !drag.restored) {
          if (Math.hypot(dx, dy) < 6) return;
          drag.restored = true;
          const cur = winRef.current;
          const ratio = stageRect && stageRect.width > 0
            ? (event.clientX - stageRect.left) / stageRect.width
            : 0.5;
          const restoredX = Math.round(
            (stageRect ? event.clientX - stageRect.left : event.clientX) - cur.width * ratio,
          );
          const restoredY = Math.max(0, Math.round(dy));
          drag.originX = restoredX;
          drag.originY = restoredY;
          drag.startX = event.clientX;
          drag.startY = event.clientY;
          const clamped = clampWindowBounds(
            { x: restoredX, y: restoredY, width: cur.width, height: cur.height },
            stageSize,
          );
          callbacksRef.current.onRestoreAndMove(clamped);
          return;
        }

        const cur = winRef.current;
        const clamped = clampWindowBounds(
          {
            x: drag.originX + dx,
            y: drag.originY + dy,
            width: cur.width,
            height: cur.height,
          },
          stageSize,
        );
        callbacksRef.current.onUpdateBounds(clamped);

        if (stageRect) {
          const relX = event.clientX - stageRect.left;
          const relY = event.clientY - stageRect.top;
          let nextSnap: SnapZone = null;
          if (relY <= 10) {
            nextSnap = "maximize";
          } else if (relX <= 14) {
            nextSnap = "left";
          } else if (relX >= stageRect.width - 14) {
            nextSnap = "right";
          }
          if (activeSnapRef.current !== nextSnap) {
            activeSnapRef.current = nextSnap;
            callbacksRef.current.onSnapPreview(nextSnap);
          }
        }
      } else if (resizeState.current) {
        const r = resizeState.current;
        const dx = event.clientX - r.startX;
        const dy = event.clientY - r.startY;

        let nextX = r.originX;
        let nextY = r.originY;
        let nextW = r.originW;
        let nextH = r.originH;

        if (r.dir.includes("e")) {
          const maxW = stageSize.width - r.originX;
          nextW = Math.max(MIN_DESKTOP_WINDOW_WIDTH, Math.min(maxW, r.originW + dx));
        }
        if (r.dir.includes("s")) {
          const maxH = stageSize.height - r.originY;
          nextH = Math.max(MIN_DESKTOP_WINDOW_HEIGHT, Math.min(maxH, r.originH + dy));
        }
        if (r.dir.includes("w")) {
          const rightEdge = r.originX + r.originW;
          const desiredW = r.originW - dx;
          nextW = Math.max(MIN_DESKTOP_WINDOW_WIDTH, Math.min(rightEdge, desiredW));
          nextX = rightEdge - nextW;
        }
        if (r.dir.includes("n")) {
          const bottomEdge = r.originY + r.originH;
          const desiredH = r.originH - dy;
          nextH = Math.max(MIN_DESKTOP_WINDOW_HEIGHT, Math.min(bottomEdge, desiredH));
          nextY = Math.max(0, bottomEdge - nextH);
          nextH = bottomEdge - nextY;
        }

        callbacksRef.current.onUpdateBounds({
          x: Math.round(nextX),
          y: Math.round(nextY),
          width: Math.round(nextW),
          height: Math.round(nextH),
        });
      }
    };

    const handlePointerUp = () => {
      if (dragState.current || resizeState.current) {
        const pendingSnap = activeSnapRef.current;
        dragState.current = null;
        resizeState.current = null;
        activeSnapRef.current = null;
        callbacksRef.current.onSnapPreview(null);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        if (pendingSnap) {
          callbacksRef.current.onSnap(pendingSnap);
        }
      }
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [stageRef]);

  const startDrag = (event: React.PointerEvent) => {
    if (event.button !== 0) return;
    onFocus();
    dragState.current = {
      startX: event.clientX,
      startY: event.clientY,
      originX: win.x,
      originY: win.y,
      fromMaximized: win.maximized,
      restored: false,
    };
    document.body.style.cursor = win.maximized ? "default" : "grabbing";
    document.body.style.userSelect = "none";
    event.preventDefault();
  };

  const startResize = (
    dir: ResizeDirection,
    cursor: string,
    event: React.PointerEvent,
  ) => {
    if (event.button !== 0 || win.maximized) return;
    onFocus();
    resizeState.current = {
      dir,
      startX: event.clientX,
      startY: event.clientY,
      originX: win.x,
      originY: win.y,
      originW: win.width,
      originH: win.height,
    };
    document.body.style.cursor = cursor;
    document.body.style.userSelect = "none";
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <section
      aria-label={win.title}
      data-desktop-window={win.page}
      onPointerDownCapture={() => onFocus()}
      style={
        win.maximized
          ? { zIndex: win.zIndex }
          : {
              left: win.x,
              top: win.y,
              width: win.width,
              height: win.height,
              zIndex: win.zIndex,
            }
      }
      className={cn(
        "absolute flex flex-col overflow-hidden bg-background text-foreground transition-shadow duration-150",
        win.minimized && "hidden",
        win.maximized ? "inset-0 rounded-none border-0" : "rounded-lg border",
        active
          ? "border-primary/45 shadow-2xl ring-1 ring-primary/15"
          : "border-border/80 shadow-lg",
      )}
    >
      {/* Window Title Bar */}
      <header
        data-desktop-window-titlebar
        onPointerDown={startDrag}
        onDoubleClick={onToggleMaximize}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onFocus();
          onTitleBarContextMenu({ x: event.clientX, y: event.clientY });
        }}
        className={cn(
          "flex shrink-0 items-center justify-between gap-2 border-b px-2.5 select-none",
          displaySize === "small"
            ? "h-8"
            : displaySize === "large"
              ? "h-10"
              : "h-9",
          win.maximized ? "cursor-default" : "cursor-grab active:cursor-grabbing",
          active
            ? "border-border/80 bg-canvas text-foreground"
            : "border-border/60 bg-muted/60 text-muted-foreground",
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Mdl2Icon
            name={win.icon}
            className={cn("size-4 shrink-0", active ? "text-primary" : "text-muted-foreground")}
          />
          <span
            className={cn(
              "truncate font-semibold tracking-tight",
              displaySize === "large" ? "text-sm" : "text-xs",
            )}
          >
            {win.title}
          </span>
        </div>
        <div
          className="flex h-full shrink-0 items-center -mr-2.5"
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <div className="mr-1 hidden items-center rounded border border-border/50 bg-background/50 px-0.5 sm:flex">
            <button
              type="button"
              aria-label={`Zoom out ${win.title}`}
              title="Zoom out"
              disabled={(win.zoom ?? 1) <= DESKTOP_WINDOW_ZOOM_MIN}
              onClick={() =>
                onZoomChange(
                  clampWindowZoom((win.zoom ?? 1) - DESKTOP_WINDOW_ZOOM_STEP),
                )
              }
              className="grid size-5 place-items-center rounded-xs text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-35"
            >
              −
            </button>
            <button
              type="button"
              aria-label={`Reset zoom for ${win.title}`}
              title="Reset window zoom (100%)"
              onClick={() => onZoomChange(1)}
              className="px-1 text-[10px] font-medium tabular-nums text-muted-foreground transition-colors hover:text-foreground"
            >
              {Math.round((win.zoom ?? 1) * 100)}%
            </button>
            <button
              type="button"
              aria-label={`Zoom in ${win.title}`}
              title="Zoom in"
              disabled={(win.zoom ?? 1) >= DESKTOP_WINDOW_ZOOM_MAX}
              onClick={() =>
                onZoomChange(
                  clampWindowZoom((win.zoom ?? 1) + DESKTOP_WINDOW_ZOOM_STEP),
                )
              }
              className="grid size-5 place-items-center rounded-xs text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-35"
            >
              +
            </button>
          </div>
          <button
            type="button"
            aria-label={`Minimize ${win.title}`}
            title="Minimize"
            onClick={onMinimize}
            className="grid h-full w-10 place-items-center text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
          >
            <WindowCaptionGlyph kind="minimize" />
          </button>
          <button
            type="button"
            aria-label={
              win.maximized ? `Restore ${win.title}` : `Maximize ${win.title}`
            }
            title={win.maximized ? "Restore" : "Maximize"}
            onClick={onToggleMaximize}
            className="grid h-full w-10 place-items-center text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
          >
            <WindowCaptionGlyph kind={win.maximized ? "restore" : "maximize"} />
          </button>
          <button
            type="button"
            aria-label={`Close ${win.title}`}
            title="Close"
            onClick={onClose}
            className="grid h-full w-10 place-items-center text-muted-foreground transition-colors hover:bg-[#c42b1c] hover:text-white"
          >
            <WindowCaptionGlyph kind="close" />
          </button>
        </div>
      </header>

      {/* Window Body */}
      <div className="relative min-h-0 flex-1 overflow-hidden bg-background">
        <div
          className={cn(
            "h-full overflow-y-auto",
            displaySize === "small"
              ? "p-3 sm:p-4"
              : displaySize === "large"
                ? "p-5 sm:p-6"
                : "p-4 sm:p-5",
          )}
          style={{
            zoom: DESKTOP_DISPLAY_METRICS[displaySize].contentZoom * (win.zoom ?? 1),
          }}
        >
          <DesktopDialogProvider desktopMode portalContainer={portalContainer}>
            {children}
          </DesktopDialogProvider>
        </div>
        <div
          ref={setPortalContainer}
          className="pointer-events-none absolute inset-0 z-30 [&>*]:pointer-events-auto"
        />
      </div>

      {/* 8-Way Resize Handles */}
      {!win.maximized && (
        <>
          <div
            aria-hidden="true"
            onPointerDown={(e) => startResize("n", "ns-resize", e)}
            className="absolute inset-x-2 top-0 h-1 cursor-ns-resize touch-none"
          />
          <div
            aria-hidden="true"
            onPointerDown={(e) => startResize("s", "ns-resize", e)}
            className="absolute inset-x-2 bottom-0 h-1.5 cursor-ns-resize touch-none"
          />
          <div
            aria-hidden="true"
            onPointerDown={(e) => startResize("w", "ew-resize", e)}
            className="absolute inset-y-2 left-0 w-1.5 cursor-ew-resize touch-none"
          />
          <div
            aria-hidden="true"
            onPointerDown={(e) => startResize("e", "ew-resize", e)}
            className="absolute inset-y-2 right-0 w-1.5 cursor-ew-resize touch-none"
          />
          <div
            aria-hidden="true"
            onPointerDown={(e) => startResize("nw", "nwse-resize", e)}
            className="absolute top-0 left-0 size-3 cursor-nwse-resize touch-none"
          />
          <div
            aria-hidden="true"
            onPointerDown={(e) => startResize("ne", "nesw-resize", e)}
            className="absolute top-0 right-0 size-3 cursor-nesw-resize touch-none"
          />
          <div
            aria-hidden="true"
            onPointerDown={(e) => startResize("sw", "nesw-resize", e)}
            className="absolute bottom-0 left-0 size-3.5 cursor-nesw-resize touch-none"
          />
          <div
            aria-hidden="true"
            onPointerDown={(e) => startResize("se", "nwse-resize", e)}
            className="absolute right-0 bottom-0 size-3.5 cursor-nwse-resize touch-none"
          />
        </>
      )}
    </section>
  );
}

export function DesktopWorkspace({
  windows,
  activeWindowId,
  onFocusWindow,
  onCloseWindow,
  onCloseOtherWindows,
  onCloseAllWindows,
  onMinimizeWindow,
  onToggleMaximizeWindow,
  onZoomWindow,
  onUpdateWindowBounds,
  onRestoreAndMoveWindow,
  onSnapWindow,
  onOpenPage,
  onMinimizeAll,
  onRestoreAll,
  onCascadeWindows,
  onTileWindows,
  onStageResize,
  onRefresh,
  onExitDesktopMode,
  isFullscreen = false,
  onToggleFullscreen,
  startMenuOpen = false,
  onStartMenuOpenChange,
  onOpenCommandPalette,
  onOpenGlobalSearch,
  onReloadApp,
  onToggleTheme,
  resolvedTheme = "light",
  onOpenAbout,
  onSignOut,
  username,
  renderWindowContent,
  permittedNav,
  navigationGroups = [],
  companyName,
  connection,
  dashboard,
  cheques,
  pendingGoods,
  busy,
}: {
  windows: DesktopWindow[];
  activeWindowId: string | null;
  onFocusWindow: (id: string) => void;
  onCloseWindow: (id: string) => void;
  onCloseOtherWindows: (id: string) => void;
  onCloseAllWindows: () => void;
  onMinimizeWindow: (id: string) => void;
  onToggleMaximizeWindow: (id: string) => void;
  onZoomWindow: (id: string, zoom: number) => void;
  onUpdateWindowBounds: (id: string, bounds: DesktopWindowBounds) => void;
  onRestoreAndMoveWindow: (id: string, bounds: DesktopWindowBounds) => void;
  onSnapWindow: (id: string, zone: Exclude<SnapZone, null>, stage: StageSize) => void;
  onOpenPage: (page: Page, options?: { maximize?: boolean }) => void;
  onMinimizeAll: () => void;
  onRestoreAll: () => void;
  onCascadeWindows: (stage: StageSize) => void;
  onTileWindows: (stage: StageSize) => void;
  onStageResize: (stage: StageSize) => void;
  onRefresh: () => void;
  onExitDesktopMode: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  startMenuOpen?: boolean;
  onStartMenuOpenChange?: (open: boolean) => void;
  onOpenCommandPalette?: () => void;
  onOpenGlobalSearch?: () => void;
  onReloadApp?: () => void;
  onToggleTheme?: () => void;
  resolvedTheme?: "light" | "dark";
  onOpenAbout?: () => void;
  onSignOut?: () => void;
  username?: string;
  renderWindowContent: (page: Page) => ReactNode;
  permittedNav: DesktopNavEntry[];
  navigationGroups?: DesktopNavGroup[];
  companyName: string;
  connection: OfficeConnection;
  dashboard: Dashboard | null;
  cheques: Cheque[];
  pendingGoods: PendingGood[];
  busy: boolean;
}) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState<StageSize>({ width: 1280, height: 720 });
  const [selectedShortcut, setSelectedShortcut] = useState<Page | null>(null);
  const [startSearch, setStartSearch] = useState("");
  const [snapPreview, setSnapPreview] = useState<SnapZone>(null);
  const [contextMenu, setContextMenu] = useState<DesktopContextState>(null);
  const [iconLayout, setIconLayout] = useState<DesktopIconLayout>(readDesktopIconLayout);
  const [autoArrangeIcons, setAutoArrangeIcons] = useState(readDesktopIconAutoArrange);
  const [iconSize, setIconSize] = useState<DesktopDisplaySize>(readDesktopIconSize);
  const [desktopShortcutPages, setDesktopShortcutPages] = useState<Page[]>(() =>
    readDesktopShortcuts(SHORTCUT_ORDER),
  );
  const [pinnedTaskbarPages, setPinnedTaskbarPages] = useState<Page[]>(readDesktopTaskbarPins);
  const [widgets, setWidgets] = useState<DesktopWidgetPlacement[]>(readDesktopWidgets);
  const [widgetLibraryOpen, setWidgetLibraryOpen] = useState(false);
  const [desktopTipDismissed, setDesktopTipDismissed] = useState(false);
  const [customWallpaper, setCustomWallpaper] = useState<string | null>(readDesktopWallpaper);
  const wallpaperInputRef = useRef<HTMLInputElement | null>(null);
  const [draggedIcon, setDraggedIcon] = useState<{
    page: Page;
    x: number;
    y: number;
    targetCell: DesktopIconPosition;
  } | null>(null);
  const iconDragRef = useRef<{
    page: Page;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const [clock, setClock] = useState(() => new Date());
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() => new Date());

  const onStageResizeRef = useRef(onStageResize);
  onStageResizeRef.current = onStageResize;

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const onWallpaperChange = (event: Event) => {
      const detail = (event as CustomEvent<string | null>).detail;
      setCustomWallpaper(detail ?? null);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === DESKTOP_TASKBAR_PINS_KEY) {
        setPinnedTaskbarPages(readDesktopTaskbarPins());
      } else if (event.key === DESKTOP_SHORTCUTS_KEY) {
        setDesktopShortcutPages(readDesktopShortcuts(SHORTCUT_ORDER));
      }
    };
    window.addEventListener(DESKTOP_WALLPAPER_EVENT, onWallpaperChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(DESKTOP_WALLPAPER_EVENT, onWallpaperChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  useEffect(() => {
    if (!startMenuOpen) {
      setStartSearch("");
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onStartMenuOpenChange?.(false);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Element &&
        (target.closest("[data-start-menu]") ||
          target.closest("[data-start-button]") ||
          target.closest('[data-slot="context-menu-content"]'))
      ) {
        return;
      }
      onStartMenuOpenChange?.(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [startMenuOpen, onStartMenuOpenChange]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const updateSize = () => {
      const next = {
        width: el.clientWidth,
        height: el.clientHeight,
      };
      if (next.width > 0 && next.height > 0) {
        setStageSize(next);
        onStageResizeRef.current(next);
      }
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const iconMetrics = DESKTOP_ICON_METRICS[iconSize];

  const desktopShortcuts = useMemo(() => {
    const byId = new Map(permittedNav.map((entry) => [entry.id, entry]));
    return desktopShortcutPages
      .map((id) => byId.get(id))
      .filter((entry): entry is DesktopNavEntry => Boolean(entry));
  }, [permittedNav, desktopShortcutPages]);

  const pinnedEntries = useMemo(() => {
    const byId = new Map(permittedNav.map((entry) => [entry.id, entry]));
    return pinnedTaskbarPages
      .map((id) => byId.get(id))
      .filter((entry): entry is DesktopNavEntry => Boolean(entry));
  }, [permittedNav, pinnedTaskbarPages]);

  const filteredStartApps = useMemo(() => {
    const q = startSearch.trim().toLowerCase();
    if (!q) return null;
    return permittedNav.filter((entry) =>
      entry.label.toLowerCase().includes(q),
    );
  }, [permittedNav, startSearch]);

  const togglePinToTaskbar = (targetPage: Page) => {
    setPinnedTaskbarPages((current) => {
      const next = current.includes(targetPage)
        ? current.filter((p) => p !== targetPage)
        : [...current, targetPage];
      saveDesktopTaskbarPins(next);
      return next;
    });
  };

  const toggleDesktopShortcut = (targetPage: Page) => {
    setDesktopShortcutPages((current) => {
      const next = current.includes(targetPage)
        ? current.filter((p) => p !== targetPage)
        : [...current, targetPage];
      saveDesktopShortcuts(next);
      return next;
    });
  };

  const shortcutPages = useMemo(
    () => desktopShortcuts.map((s) => s.id),
    [desktopShortcuts],
  );

  const widgetRects = useMemo(
    () => getWidgetRects(widgets, stageSize, iconSize),
    [iconSize, stageSize, widgets],
  );

  const resolvedIconPositions = useMemo(
    () =>
      resolveIconGridPositions(
        shortcutPages,
        autoArrangeIcons ? {} : iconLayout,
        stageSize,
        iconSize,
        widgetRects,
      ),
    [autoArrangeIcons, shortcutPages, iconLayout, stageSize, iconSize, widgetRects],
  );

  const stageSizeRef = useRef(stageSize);
  stageSizeRef.current = stageSize;
  const widgetRectsRef = useRef(widgetRects);
  widgetRectsRef.current = widgetRects;
  const shortcutPagesRef = useRef(shortcutPages);
  shortcutPagesRef.current = shortcutPages;
  const iconLayoutRef = useRef(iconLayout);
  iconLayoutRef.current = iconLayout;
  const iconSizeRef = useRef(iconSize);
  iconSizeRef.current = iconSize;

  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      const drag = iconDragRef.current;
      if (!drag) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) < 6) return;
      drag.moved = true;
      const stage = stageSizeRef.current;
      const currentSize = iconSizeRef.current;
      const metrics = DESKTOP_ICON_METRICS[currentSize];
      const nextX = Math.max(
        4,
        Math.min(stage.width - metrics.cellW - 4, drag.originX + dx),
      );
      const nextY = Math.max(
        4,
        Math.min(stage.height - metrics.cellH - 4, drag.originY + dy),
      );
      const targetCell = pixelToIconGrid(
        nextX,
        nextY,
        stage,
        currentSize,
        widgetRectsRef.current,
      );
      setDraggedIcon({
        page: drag.page,
        x: Math.round(nextX),
        y: Math.round(nextY),
        targetCell,
      });
      document.body.style.cursor = "grabbing";
      document.body.style.userSelect = "none";
    };

    const handlePointerUp = () => {
      const drag = iconDragRef.current;
      if (!drag) return;
      iconDragRef.current = null;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      if (drag.moved) {
        setDraggedIcon((current) => {
          if (current) {
            const nextLayout = moveIconInGrid(
              shortcutPagesRef.current,
              iconLayoutRef.current,
              current.page,
              current.targetCell,
              stageSizeRef.current,
              iconSizeRef.current,
              widgetRectsRef.current,
            );
            setIconLayout(nextLayout);
            saveDesktopIconLayout(nextLayout);
            setAutoArrangeIcons(false);
            saveDesktopIconAutoArrange(false);
          }
          return null;
        });
      }
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, []);

  const resetIconLayout = () => {
    setIconLayout({});
    saveDesktopIconLayout({});
    setAutoArrangeIcons(true);
    saveDesktopIconAutoArrange(true);
  };

  const updateIconSize = (nextSize: DesktopDisplaySize) => {
    setIconSize(nextSize);
    saveDesktopIconSize(nextSize);
  };

  const toggleWidget = (id: DesktopWidgetId) => {
    setWidgets((current) => {
      const next = current.map((w) =>
        w.id === id ? { ...w, enabled: !w.enabled } : w,
      );
      saveDesktopWidgets(next);
      return next;
    });
  };

  const removeWidget = (id: DesktopWidgetId) => {
    setWidgets((current) => {
      const next = current.map((w) =>
        w.id === id ? { ...w, enabled: false } : w,
      );
      saveDesktopWidgets(next);
      return next;
    });
  };

  const moveWidgets = (next: DesktopWidgetPlacement[]) => {
    setWidgets(next);
    saveDesktopWidgets(next);
  };

  const resetWidgets = () => {
    const next = createDefaultDesktopWidgets();
    setWidgets(next);
    saveDesktopWidgets(next);
  };

  const handleWallpaperFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCustomWallpaper(reader.result);
        saveDesktopWallpaper(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const resetWallpaper = () => {
    setCustomWallpaper(null);
    saveDesktopWallpaper(null);
  };

  const activeWallpaper =
    customWallpaper ?? (resolvedTheme === "dark" ? wallpaperDark : wallpaperLight);

  const permittedPagesSet = useMemo(
    () => new Set(permittedNav.map((n) => n.id)),
    [permittedNav],
  );

  const timeString = clock.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  const dateString = clock.toLocaleDateString([], {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  const remote = connection.mode === "remote";
  const allMinimized = windows.length > 0 && windows.every((w) => w.minimized);
  const anyMinimized = windows.some((w) => w.minimized);
  const anyVisible = windows.some((w) => !w.minimized);
  const canSettings = permittedNav.some((entry) => entry.id === "settings");

  const snapPreviewBounds = useMemo(() => {
    if (!snapPreview) return null;
    return computeSnapBounds(snapPreview, stageSize);
  }, [snapPreview, stageSize]);

  const resolvedContextMenu = useMemo<{
    point: ContextMenuPoint;
    label: string;
    headerIcon: Mdl2GlyphName;
    subtitle?: string;
    actions: ContextMenuAction[];
  } | null>(() => {
    if (!contextMenu) return null;
    if (contextMenu.kind === "desktop") {
      return {
        point: contextMenu.point,
        label: "Desktop",
        headerIcon: "desktop",
        subtitle: `${windows.length} open ${windows.length === 1 ? "window" : "windows"}`,
        actions: [
          {
            id: "desktop-start",
            label: "Open Start menu",
            icon: "dashboard",
            shortcut: "Ctrl+P",
            onSelect: () => onStartMenuOpenChange?.(true),
          },
          {
            id: "desktop-display-size",
            label: "Display size",
            icon: "grid",
            separatorBefore: true,
            children: [
              {
                id: "desktop-display-small",
                label: "Small",
                checked: iconSize === "small",
                onSelect: () => updateIconSize("small"),
              },
              {
                id: "desktop-display-medium",
                label: "Medium",
                checked: iconSize === "medium",
                onSelect: () => updateIconSize("medium"),
              },
              {
                id: "desktop-display-large",
                label: "Large",
                checked: iconSize === "large",
                onSelect: () => updateIconSize("large"),
              },
            ],
          },
          {
            id: "desktop-auto-arrange",
            label: "Auto-arrange icons",
            icon: "grid",
            checked: autoArrangeIcons,
            onSelect: resetIconLayout,
          },
          {
            id: "desktop-widgets",
            label: "Widgets…",
            icon: "dashboard",
            separatorBefore: true,
            onSelect: () => setWidgetLibraryOpen(true),
          },
          {
            id: "desktop-wallpaper",
            label: "Change wallpaper…",
            icon: "view",
            onSelect: () => wallpaperInputRef.current?.click(),
          },
          ...(customWallpaper
            ? [
                {
                  id: "desktop-wallpaper-reset",
                  label: "Reset default wallpaper",
                  icon: "refresh" as Mdl2GlyphName,
                  onSelect: resetWallpaper,
                },
              ]
            : []),
          {
            id: "desktop-tile",
            label: "Tile windows",
            icon: "grid",
            disabled: windows.length === 0,
            separatorBefore: true,
            onSelect: () => onTileWindows(stageSize),
          },
          {
            id: "desktop-cascade",
            label: "Cascade windows",
            icon: "copy",
            disabled: windows.length === 0,
            onSelect: () => onCascadeWindows(stageSize),
          },
          {
            id: "desktop-minimize-all",
            label: "Show desktop (minimize all)",
            icon: "remove",
            disabled: !anyVisible,
            onSelect: onMinimizeAll,
          },
          ...(anyMinimized
            ? [
                {
                  id: "desktop-restore-all",
                  label: "Restore minimized windows",
                  icon: "paneDockLeft" as Mdl2GlyphName,
                  onSelect: onRestoreAll,
                },
              ]
            : []),
          {
            id: "desktop-close-all",
            label: "Close all windows",
            icon: "cancel",
            variant: "destructive" as const,
            disabled: windows.length === 0,
            onSelect: onCloseAllWindows,
          },
          {
            id: "desktop-refresh",
            label: "Refresh office data",
            icon: "refresh",
            shortcut: "F5",
            separatorBefore: true,
            onSelect: onRefresh,
          },
          ...(canSettings
            ? [
                {
                  id: "desktop-settings",
                  label: "Personalize & settings",
                  icon: "settings" as Mdl2GlyphName,
                  onSelect: () => onOpenPage("settings"),
                },
              ]
            : []),
          ...(onToggleFullscreen
            ? [
                {
                  id: "desktop-fullscreen",
                  label: isFullscreen ? "Exit fullscreen" : "Enter fullscreen",
                  icon: (isFullscreen ? "paneClose" : "paneOpen") as Mdl2GlyphName,
                  shortcut: "F11",
                  separatorBefore: true,
                  onSelect: onToggleFullscreen,
                },
              ]
            : []),
          {
            id: "desktop-exit",
            label: "Switch to standard mode",
            icon: "paneDockLeft",
            separatorBefore: !onToggleFullscreen,
            onSelect: onExitDesktopMode,
          },
        ],
      };
    }
    if (contextMenu.kind === "shortcut") {
      const { entry } = contextMenu;
      const existing = windows.find((w) => w.page === entry.id);
      const isPinned = pinnedTaskbarPages.includes(entry.id);
      return {
        point: contextMenu.point,
        label: entry.label,
        headerIcon: entry.icon,
        subtitle: existing
          ? existing.minimized
            ? "Minimized"
            : "Open"
          : "Desktop shortcut",
        actions: [
          {
            id: "shortcut-open",
            label: existing ? "Focus window" : "Open",
            icon: entry.icon,
            onSelect: () => onOpenPage(entry.id),
          },
          {
            id: "shortcut-open-max",
            label: "Open maximized",
            icon: "paneOpen",
            onSelect: () => onOpenPage(entry.id, { maximize: true }),
          },
          {
            id: "shortcut-pin-taskbar",
            label: isPinned ? "Unpin from taskbar" : "Pin to taskbar",
            icon: "paneDockLeft",
            separatorBefore: true,
            onSelect: () => togglePinToTaskbar(entry.id),
          },
          {
            id: "shortcut-remove-desktop",
            label: "Remove from desktop",
            icon: "delete",
            variant: "destructive",
            onSelect: () => toggleDesktopShortcut(entry.id),
          },
          ...(existing
            ? [
                {
                  id: "shortcut-min",
                  label: existing.minimized ? "Restore" : "Minimize",
                  icon: "remove" as Mdl2GlyphName,
                  separatorBefore: true,
                  onSelect: () =>
                    existing.minimized
                      ? onFocusWindow(existing.id)
                      : onMinimizeWindow(existing.id),
                },
                {
                  id: "shortcut-close",
                  label: "Close window",
                  icon: "cancel" as Mdl2GlyphName,
                  variant: "destructive" as const,
                  onSelect: () => onCloseWindow(existing.id),
                },
              ]
            : []),
          {
            id: "shortcut-auto-arrange",
            label: "Auto-arrange icons",
            icon: "grid",
            checked: autoArrangeIcons,
            separatorBefore: true,
            onSelect: resetIconLayout,
          },
        ],
      };
    }
    if (contextMenu.kind === "start-app" || contextMenu.kind === "pinned-app") {
      const { entry } = contextMenu;
      const existing = windows.find((w) => w.page === entry.id);
      const isPinned = pinnedTaskbarPages.includes(entry.id);
      const onDesktop = desktopShortcutPages.includes(entry.id);
      return {
        point: contextMenu.point,
        label: entry.label,
        headerIcon: entry.icon,
        subtitle: contextMenu.kind === "pinned-app" ? "Pinned to taskbar" : "Start menu",
        actions: [
          {
            id: "app-open",
            label: existing ? "Focus window" : "Open",
            icon: entry.icon,
            onSelect: () => {
              onStartMenuOpenChange?.(false);
              onOpenPage(entry.id);
            },
          },
          {
            id: "app-open-max",
            label: "Open maximized",
            icon: "paneOpen",
            onSelect: () => {
              onStartMenuOpenChange?.(false);
              onOpenPage(entry.id, { maximize: true });
            },
          },
          {
            id: "app-pin-taskbar",
            label: isPinned ? "Unpin from taskbar" : "Pin to taskbar",
            icon: "paneDockLeft",
            separatorBefore: true,
            onSelect: () => togglePinToTaskbar(entry.id),
          },
          {
            id: "app-desktop-shortcut",
            label: onDesktop ? "Remove from desktop" : "Add to desktop",
            icon: onDesktop ? "delete" : "desktop",
            variant: onDesktop ? "destructive" : "default",
            onSelect: () => toggleDesktopShortcut(entry.id),
          },
        ],
      };
    }
    const { win } = contextMenu;
    const isWinPinned = pinnedTaskbarPages.includes(win.page);
    const isWinOnDesktop = desktopShortcutPages.includes(win.page);
    const currentZoom = win.zoom ?? 1;
    return {
      point: contextMenu.point,
      label: win.title,
      headerIcon: win.icon,
      subtitle: `${win.maximized ? "Maximized" : win.minimized ? "Minimized" : "Floating"} · ${Math.round(currentZoom * 100)}%`,
      actions: [
        {
          id: "win-restore",
          label: win.minimized ? "Restore" : win.maximized ? "Restore" : "Maximize",
          icon: win.minimized || win.maximized ? "paneDockLeft" : "paneOpen",
          onSelect: () => {
            if (win.minimized) onFocusWindow(win.id);
            else onToggleMaximizeWindow(win.id);
          },
        },
        {
          id: "win-minimize",
          label: "Minimize",
          icon: "remove",
          disabled: win.minimized,
          onSelect: () => onMinimizeWindow(win.id),
        },
        {
          id: "win-zoom-in",
          label: "Zoom in",
          icon: "add",
          separatorBefore: true,
          disabled: currentZoom >= DESKTOP_WINDOW_ZOOM_MAX,
          onSelect: () =>
            onZoomWindow(win.id, clampWindowZoom(currentZoom + DESKTOP_WINDOW_ZOOM_STEP)),
        },
        {
          id: "win-zoom-out",
          label: "Zoom out",
          icon: "remove",
          disabled: currentZoom <= DESKTOP_WINDOW_ZOOM_MIN,
          onSelect: () =>
            onZoomWindow(win.id, clampWindowZoom(currentZoom - DESKTOP_WINDOW_ZOOM_STEP)),
        },
        ...(currentZoom !== 1
          ? [
              {
                id: "win-zoom-reset",
                label: "Reset zoom (100%)",
                icon: "refresh" as Mdl2GlyphName,
                onSelect: () => onZoomWindow(win.id, 1),
              },
            ]
          : []),
        {
          id: "win-snap-left",
          label: "Snap left",
          icon: "arrowLeft",
          separatorBefore: true,
          onSelect: () => onSnapWindow(win.id, "left", stageSize),
        },
        {
          id: "win-snap-right",
          label: "Snap right",
          icon: "arrowRight",
          onSelect: () => onSnapWindow(win.id, "right", stageSize),
        },
        {
          id: "win-pin-taskbar",
          label: isWinPinned ? "Unpin from taskbar" : "Pin to taskbar",
          icon: "paneDockLeft",
          separatorBefore: true,
          onSelect: () => togglePinToTaskbar(win.page),
        },
        {
          id: "win-desktop-shortcut",
          label: isWinOnDesktop ? "Remove from desktop" : "Add to desktop",
          icon: isWinOnDesktop ? "delete" : "desktop",
          onSelect: () => toggleDesktopShortcut(win.page),
        },
        {
          id: "win-close",
          label: "Close",
          icon: "cancel",
          variant: "destructive",
          separatorBefore: true,
          onSelect: () => onCloseWindow(win.id),
        },
        ...(windows.length > 1
          ? [
              {
                id: "win-close-others",
                label: "Close other windows",
                icon: "cancel" as Mdl2GlyphName,
                onSelect: () => onCloseOtherWindows(win.id),
              },
            ]
          : []),
      ],
    };
  }, [
    anyMinimized,
    anyVisible,
    autoArrangeIcons,
    canSettings,
    contextMenu,
    customWallpaper,
    desktopShortcutPages,
    iconSize,
    isFullscreen,
    onCascadeWindows,
    onCloseAllWindows,
    onCloseOtherWindows,
    onCloseWindow,
    onExitDesktopMode,
    onFocusWindow,
    onMinimizeAll,
    onMinimizeWindow,
    onOpenPage,
    onRefresh,
    onRestoreAll,
    onSnapWindow,
    onStartMenuOpenChange,
    onTileWindows,
    onToggleFullscreen,
    onToggleMaximizeWindow,
    onZoomWindow,
    pinnedTaskbarPages,
    stageSize,
    windows,
  ]);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden select-none">
      {/* Desktop Stage */}
      <div
        ref={stageRef}
        data-desktop-stage
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) {
            setSelectedShortcut(null);
          }
        }}
        onContextMenu={(event) => {
          if (event.target !== event.currentTarget) return;
          event.preventDefault();
          event.stopPropagation();
          setContextMenu({
            kind: "desktop",
            point: { x: event.clientX, y: event.clientY },
          });
        }}
        style={{
          backgroundImage: `url(${activeWallpaper})`,
          backgroundSize: "cover",
          backgroundPosition: "center",
        }}
        className="desktop-wallpaper relative min-h-0 flex-1 overflow-hidden"
      >
        <input
          ref={wallpaperInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleWallpaperFile}
        />
        {/* Icon Drop Target Preview */}
        {draggedIcon && (
          <div
            aria-hidden="true"
            style={{
              left: iconGridToPixel(draggedIcon.targetCell, iconSize, stageSize).x,
              top: iconGridToPixel(draggedIcon.targetCell, iconSize, stageSize).y,
              width: iconMetrics.cellW,
              height: iconMetrics.cellH,
              zIndex: 1,
            }}
            className="pointer-events-none absolute rounded-lg border-2 border-dashed border-primary/60 bg-primary/10 transition-all duration-75"
          />
        )}

        {/* Desktop Shortcut Icons (Clear Grid + Draggable) */}
        {desktopShortcuts.map((shortcut) => {
          const selected = selectedShortcut === shortcut.id;
          const openWin = windows.find((w) => w.page === shortcut.id);
          const isActive = openWin && openWin.id === activeWindowId && !openWin.minimized;
          const isDragging = draggedIcon?.page === shortcut.id;
          const gridPos = resolvedIconPositions[shortcut.id] ?? { col: 0, row: 0 };
          const px = isDragging
            ? { x: draggedIcon.x, y: draggedIcon.y }
            : iconGridToPixel(gridPos, iconSize, stageSize);

          return (
            <button
              key={shortcut.id}
              type="button"
              data-desktop-shortcut={shortcut.id}
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.stopPropagation();
                setSelectedShortcut(shortcut.id);
                const base = iconGridToPixel(gridPos, iconSize, stageSize);
                iconDragRef.current = {
                  page: shortcut.id,
                  startX: event.clientX,
                  startY: event.clientY,
                  originX: base.x,
                  originY: base.y,
                  moved: false,
                };
              }}
              onDoubleClick={(event) => {
                event.stopPropagation();
                onOpenPage(shortcut.id);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setSelectedShortcut(shortcut.id);
                setContextMenu({
                  kind: "shortcut",
                  point: { x: event.clientX, y: event.clientY },
                  entry: shortcut,
                });
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  onOpenPage(shortcut.id);
                }
              }}
              style={{
                left: px.x,
                top: px.y,
                width: iconMetrics.cellW,
                height: iconMetrics.cellH,
                zIndex: isDragging ? 5 : 1,
              }}
              title={`${shortcut.label} (Double-click to open, drag to move)`}
              className={cn(
                "group absolute flex flex-col items-center justify-start gap-1 overflow-hidden rounded-lg border px-1.5 pt-1.5 pb-1 text-center outline-none focus-visible:border-ring",
                isDragging
                  ? "border-primary/70 bg-card/85 shadow-xl backdrop-blur-md scale-105 opacity-95"
                  : selected
                    ? "border-primary/60 bg-primary/15 text-foreground shadow-xs backdrop-blur-xs transition-colors"
                    : "border-transparent bg-transparent text-foreground transition-colors hover:border-border/50 hover:bg-background/45 hover:backdrop-blur-xs",
              )}
            >
              <span
                className={cn(
                  "relative grid shrink-0 place-items-center rounded-lg border border-border/60 bg-card/85 text-primary shadow-xs backdrop-blur-xs transition-transform group-hover:scale-105",
                  iconSize === "small"
                    ? "size-8"
                    : iconSize === "large"
                      ? "size-12"
                      : "size-10",
                )}
              >
                <Mdl2Icon
                  name={shortcut.icon}
                  className={
                    iconSize === "small"
                      ? "size-4"
                      : iconSize === "large"
                        ? "size-6"
                        : "size-5"
                  }
                />
                {openWin && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute -right-0.5 -bottom-0.5 size-2 rounded-full border border-background",
                      isActive
                        ? "bg-primary"
                        : openWin.minimized
                          ? "bg-muted-foreground/70"
                          : "bg-primary/70",
                    )}
                  />
                )}
              </span>
              <span
                className={cn(
                  "line-clamp-2 w-full shrink-0 font-medium drop-shadow-[0_1px_1px_rgba(0,0,0,0.08)]",
                  iconSize === "small"
                    ? "text-[0.625rem] leading-[1.2]"
                    : iconSize === "large"
                      ? "text-xs leading-[1.25]"
                      : "text-[0.625rem] leading-[1.25]",
                )}
              >
                {shortcut.label}
              </span>
            </button>
          );
        })}

        {/* Desktop Widgets */}
        <DesktopWidgetLayer
          widgets={widgets}
          stageSize={stageSize}
          displaySize={iconSize}
          data={{
            dashboard,
            cheques,
            pendingGoods,
            connection,
            clock,
            permittedPages: permittedPagesSet,
          }}
          onOpenPage={(targetPage) => onOpenPage(targetPage)}
          onMoveWidgets={moveWidgets}
          onRemoveWidget={removeWidget}
        />

        {/* Subtle Desktop Tip (when no windows are open) */}
        {windows.length === 0 && !desktopTipDismissed && (
          <div
            role="status"
            className="pointer-events-auto absolute bottom-2.5 left-1/2 z-[2] hidden -translate-x-1/2 items-center gap-2 rounded-full border border-border/50 bg-background/75 px-3.5 py-1.5 text-[11px] text-muted-foreground shadow-xs backdrop-blur-md sm:flex"
          >
            <Mdl2Icon name="info" className="size-3.5 shrink-0 translate-y-0 text-primary" />
            <span>
              Double-click an icon · <kbd className="font-sans font-semibold text-foreground/85">Ctrl+P</kbd> Start · <kbd className="font-sans font-semibold text-foreground/85">Ctrl+Shift+P</kbd> Search
            </span>
            <button
              type="button"
              onClick={() => setDesktopTipDismissed(true)}
              aria-label="Dismiss tip"
              className="ml-0.5 grid size-4 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Mdl2Icon name="cancel" className="size-2.5 translate-y-0" />
            </button>
          </div>
        )}

        {/* Aero Snap Preview */}
        {snapPreviewBounds && (
          <div
            aria-hidden="true"
            style={{
              left: snapPreviewBounds.x + 6,
              top: snapPreviewBounds.y + 6,
              width: Math.max(0, snapPreviewBounds.width - 12),
              height: Math.max(0, snapPreviewBounds.height - 12),
              zIndex: 9999,
            }}
            className="pointer-events-none absolute rounded-lg border-2 border-primary/65 bg-primary/12 backdrop-blur-[2px] transition-all duration-100"
          />
        )}

        {/* Open Windows */}
        {windows.map((win) => (
          <DesktopWindowFrame
            key={win.id}
            win={win}
            active={win.id === activeWindowId && !win.minimized}
            displaySize={iconSize}
            stageRef={stageRef}
            onFocus={() => onFocusWindow(win.id)}
            onClose={() => onCloseWindow(win.id)}
            onMinimize={() => onMinimizeWindow(win.id)}
            onToggleMaximize={() => onToggleMaximizeWindow(win.id)}
            onZoomChange={(zoom) => onZoomWindow(win.id, zoom)}
            onRestoreAndMove={(bounds) => onRestoreAndMoveWindow(win.id, bounds)}
            onUpdateBounds={(bounds) => onUpdateWindowBounds(win.id, bounds)}
            onSnap={(zone) => onSnapWindow(win.id, zone, stageSize)}
            onSnapPreview={setSnapPreview}
            onTitleBarContextMenu={(point) =>
              setContextMenu({ kind: "window", point, win })
            }
          >
            {renderWindowContent(win.page)}
          </DesktopWindowFrame>
        ))}

        {/* Custom Start Menu (Ctrl+P in Desktop Mode) */}
        {startMenuOpen && (
          <div
            role="dialog"
            aria-label="Start menu"
            data-start-menu
            className="absolute bottom-2 left-2 z-50 flex max-h-[min(34rem,calc(100%-1rem))] w-[min(27rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-xl border border-border bg-card/95 text-card-foreground shadow-xl backdrop-blur-md"
          >
            <div className="border-b border-border/70 p-3">
              <div className="relative">
                <Mdl2Icon
                  name="search"
                  className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  autoFocus
                  value={startSearch}
                  onChange={(e) => setStartSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && filteredStartApps?.length) {
                      onOpenPage(filteredStartApps[0].id);
                      onStartMenuOpenChange?.(false);
                      setStartSearch("");
                    }
                  }}
                  placeholder="Search apps and workspaces… (right-click to pin)"
                  aria-label="Search apps and workspaces"
                  className="h-9 pl-9"
                />
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
              {filteredStartApps ? (
                filteredStartApps.length ? (
                  <div className="grid grid-cols-2 gap-1">
                    {filteredStartApps.map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => {
                          onOpenPage(entry.id);
                          onStartMenuOpenChange?.(false);
                          setStartSearch("");
                        }}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          setContextMenu({
                            kind: "start-app",
                            point: { x: event.clientX, y: event.clientY },
                            entry,
                          });
                        }}
                        className="flex h-9 items-center gap-2.5 rounded-md px-2.5 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted"
                      >
                        <Mdl2Icon name={entry.icon} className="size-4 shrink-0 text-primary" />
                        <span className="truncate">{entry.label}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    No matching workspaces.
                  </p>
                )
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-1.5">
                    {permittedNav
                      .filter((entry) => entry.id === "home" || entry.id === "settings")
                      .map((entry) => (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() => {
                            onOpenPage(entry.id);
                            onStartMenuOpenChange?.(false);
                          }}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            setContextMenu({
                              kind: "start-app",
                              point: { x: event.clientX, y: event.clientY },
                              entry,
                            });
                          }}
                          className="flex h-9 items-center gap-2.5 rounded-md border border-border/50 bg-muted/40 px-2.5 text-left text-xs font-semibold text-foreground transition-colors hover:bg-muted"
                        >
                          <Mdl2Icon name={entry.icon} className="size-4 shrink-0 text-primary" />
                          <span className="truncate">{entry.label}</span>
                        </button>
                      ))}
                  </div>
                  {navigationGroups.map((group) => {
                    const entries = permittedNav.filter((entry) =>
                      group.pages.includes(entry.id),
                    );
                    if (!entries.length) return null;
                    return (
                      <div key={group.title} className="space-y-1">
                        <p className="px-1 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                          {group.title}
                        </p>
                        <div className="grid grid-cols-2 gap-1">
                          {entries.map((entry) => (
                            <button
                              key={entry.id}
                              type="button"
                              onClick={() => {
                                onOpenPage(entry.id);
                                onStartMenuOpenChange?.(false);
                              }}
                              onContextMenu={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                setContextMenu({
                                  kind: "start-app",
                                  point: { x: event.clientX, y: event.clientY },
                                  entry,
                                });
                              }}
                              className="flex h-8.5 items-center gap-2 rounded-md px-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted"
                            >
                              <Mdl2Icon
                                name={entry.icon}
                                className="size-4 shrink-0 text-muted-foreground"
                              />
                              <span className="truncate">{entry.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-border bg-muted/45 px-3 py-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/15 text-xs font-semibold text-primary uppercase">
                  {(username || companyName).slice(0, 2)}
                </span>
                <span className="truncate text-xs font-medium">
                  {username || companyName}
                </span>
              </div>
              {onSignOut && (
                <button
                  type="button"
                  onClick={() => {
                    onStartMenuOpenChange?.(false);
                    onSignOut();
                  }}
                  className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-destructive hover:text-destructive-foreground"
                >
                  <Mdl2Icon name="signOut" className="size-3.5 translate-y-0" />
                  Log out
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Taskbar */}
      <footer
        data-desktop-taskbar
        aria-label="Desktop taskbar"
        className={cn(
          "flex shrink-0 items-center gap-1.5 border-t border-border/80 bg-canvas/95 px-2 text-foreground backdrop-blur-md",
          iconSize === "small"
            ? "h-10 text-[11px]"
            : iconSize === "large"
              ? "h-12 text-sm"
              : "h-11 text-xs",
        )}
      >
        <button
          type="button"
          data-start-button
          aria-expanded={startMenuOpen}
          aria-label="Start menu (Ctrl+P)"
          title="Start menu (Ctrl+P)"
          onClick={() => onStartMenuOpenChange?.(!startMenuOpen)}
          className={cn(
            "grid shrink-0 place-items-center rounded-lg border transition-colors",
            iconSize === "large" ? "size-9" : "size-8",
            startMenuOpen
              ? "border-primary/40 bg-primary/20 text-primary"
              : "border-primary/25 bg-primary/12 text-primary hover:bg-primary/18 active:bg-primary/22",
          )}
        >
          <Mdl2Icon
            name="dashboard"
            className="size-4 shrink-0 translate-y-0"
          />
        </button>

        {onOpenCommandPalette && (
          <button
            type="button"
            onClick={onOpenCommandPalette}
            aria-label="Command palette (Ctrl+Shift+P)"
            title="Command palette, records, =calc (Ctrl+Shift+P)"
            className={cn(
              "grid shrink-0 place-items-center rounded-lg border border-border/60 bg-background/60 text-muted-foreground transition-colors hover:border-border hover:bg-background/90 hover:text-foreground",
              iconSize === "large" ? "size-9" : "size-8",
            )}
          >
            <Mdl2Icon name="search" className="size-4 shrink-0 translate-y-0" />
          </button>
        )}

        <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-border" />

        {/* Taskbar App & Window Buttons (Pinned + Open) */}
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-1">
          {pinnedEntries.map((entry) => {
            const openWin = windows.find((w) => w.page === entry.id);
            const isActive = Boolean(
              openWin && openWin.id === activeWindowId && !openWin.minimized,
            );
            return (
              <button
                key={`pin-${entry.id}`}
                type="button"
                onClick={() => {
                  onStartMenuOpenChange?.(false);
                  if (isActive && openWin) {
                    onMinimizeWindow(openWin.id);
                  } else if (openWin) {
                    onFocusWindow(openWin.id);
                  } else {
                    onOpenPage(entry.id);
                  }
                }}
                onAuxClick={(event) => {
                  if (event.button === 1 && openWin) {
                    event.preventDefault();
                    onCloseWindow(openWin.id);
                  }
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setContextMenu(
                    openWin
                      ? {
                          kind: "window",
                          point: { x: event.clientX, y: event.clientY },
                          win: openWin,
                        }
                      : {
                          kind: "pinned-app",
                          point: { x: event.clientX, y: event.clientY },
                          entry,
                        },
                  );
                }}
                title={
                  openWin
                    ? `${entry.label}${openWin.minimized ? " (Minimized)" : ""} · Middle-click to close`
                    : `${entry.label} (Pinned)`
                }
                aria-label={entry.label}
                className={cn(
                  "relative grid shrink-0 place-items-center rounded-lg border transition-colors",
                  iconSize === "large" ? "size-9" : "size-8",
                  isActive
                    ? "border-border bg-card text-primary shadow-2xs"
                    : openWin
                      ? "border-border/50 bg-muted/40 text-foreground/85 hover:bg-muted"
                      : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Mdl2Icon name={entry.icon} className="size-4 translate-y-0" />
                {openWin && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute bottom-0.5 h-0.5 rounded-full transition-all",
                      isActive
                        ? "right-1.5 left-1.5 bg-primary opacity-100"
                        : openWin.minimized
                          ? "right-2.5 left-2.5 bg-muted-foreground/45 opacity-60"
                          : "right-2 left-2 bg-muted-foreground/65 opacity-80",
                    )}
                  />
                )}
              </button>
            );
          })}

          {windows
            .filter((win) => !pinnedTaskbarPages.includes(win.page))
            .map((win) => {
              const isCurrent = win.id === activeWindowId && !win.minimized;
              return (
                <button
                  key={win.id}
                  type="button"
                  onClick={() => {
                    onStartMenuOpenChange?.(false);
                    if (isCurrent) {
                      onMinimizeWindow(win.id);
                    } else {
                      onFocusWindow(win.id);
                    }
                  }}
                  onAuxClick={(event) => {
                    if (event.button === 1) {
                      event.preventDefault();
                      onCloseWindow(win.id);
                    }
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setContextMenu({
                      kind: "window",
                      point: { x: event.clientX, y: event.clientY },
                      win,
                    });
                  }}
                  title={`${win.title}${win.minimized ? " (Minimized)" : ""} · Middle-click to close`}
                  aria-label={win.title}
                  className={cn(
                    "relative grid shrink-0 place-items-center rounded-lg border transition-colors",
                    iconSize === "large" ? "size-9" : "size-8",
                    isCurrent
                      ? "border-border bg-card text-primary shadow-2xs"
                      : win.minimized
                        ? "border-transparent bg-transparent text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                        : "border-border/50 bg-muted/40 text-foreground/85 hover:bg-muted",
                  )}
                >
                  <Mdl2Icon name={win.icon} className="size-4 translate-y-0" />
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute bottom-0.5 h-0.5 rounded-full transition-all",
                      isCurrent
                        ? "right-1.5 left-1.5 bg-primary opacity-100"
                        : win.minimized
                          ? "right-2.5 left-2.5 bg-muted-foreground/45 opacity-60"
                          : "right-2 left-2 bg-muted-foreground/65 opacity-80",
                    )}
                  />
                </button>
              );
            })}
        </div>

        {/* System Tray & Quick Desktop Controls */}
        <div className="flex shrink-0 items-center gap-1.5 pl-1 text-muted-foreground">
          <div className="flex items-center gap-0.5 rounded-lg border border-border/60 bg-background/55 p-0.5">
            <button
              type="button"
              aria-label="Desktop widgets"
              title="Widget library"
              onClick={() => setWidgetLibraryOpen(true)}
              className={cn(
                "relative grid size-7 place-items-center rounded-md transition-colors",
                widgets.some((w) => w.enabled)
                  ? "text-foreground hover:bg-muted"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Mdl2Icon name="grid" className="size-3.5 translate-y-0" />
              {widgets.some((w) => w.enabled) && (
                <span
                  aria-hidden="true"
                  className="absolute right-1 bottom-1 size-1 rounded-full bg-primary"
                />
              )}
            </button>
            {onOpenCommandPalette && (
              <button
                type="button"
                onClick={onOpenCommandPalette}
                aria-label="Command palette (Ctrl+Shift+P)"
                title="Command palette (Ctrl+Shift+P)"
                className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:hidden"
              >
                <Mdl2Icon name="search" className="size-3.5 translate-y-0" />
              </button>
            )}
            {onOpenGlobalSearch && (
              <button
                type="button"
                onClick={onOpenGlobalSearch}
                aria-label="Global search (Ctrl+Shift+F)"
                title="Global search (Ctrl+Shift+F)"
                className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Mdl2Icon name="filter" className="size-3.5 translate-y-0" />
              </button>
            )}
            <button
              type="button"
              onClick={onRefresh}
              aria-label="Refresh office data (F5)"
              title="Refresh office data (F5)"
              className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Mdl2Icon name="refresh" className="size-3.5 translate-y-0" />
            </button>
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={
                  resolvedTheme === "dark"
                    ? "Switch to light mode"
                    : "Switch to dark mode"
                }
                title={
                  resolvedTheme === "dark"
                    ? "Switch to light mode"
                    : "Switch to dark mode"
                }
                className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Mdl2Icon
                  name={resolvedTheme === "dark" ? "sun" : "moon"}
                  className="size-3.5 translate-y-0"
                />
              </button>
            )}
            {onToggleFullscreen && (
              <button
                type="button"
                onClick={onToggleFullscreen}
                aria-pressed={isFullscreen}
                aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                title={isFullscreen ? "Exit fullscreen (F11)" : "Fullscreen (F11)"}
                className={cn(
                  "grid size-7 place-items-center rounded-md transition-colors",
                  isFullscreen
                    ? "bg-primary/15 text-primary hover:bg-primary/20"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {isFullscreen ? (
                  <svg
                    aria-hidden="true"
                    width="12"
                    height="12"
                    viewBox="0 0 12 12"
                    fill="none"
                  >
                    <path
                      d="M4 1v3H1M8 1v3h3M4 11V8H1M8 11V8h3"
                      stroke="currentColor"
                      strokeWidth="1.2"
                      strokeLinecap="square"
                    />
                  </svg>
                ) : (
                  <svg
                    aria-hidden="true"
                    width="12"
                    height="12"
                    viewBox="0 0 12 12"
                    fill="none"
                  >
                    <path
                      d="M1 4V1h3M11 4V1H8M1 8v3h3M11 8v3H8"
                      stroke="currentColor"
                      strokeWidth="1.2"
                      strokeLinecap="square"
                    />
                  </svg>
                )}
              </button>
            )}
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Desktop tray menu"
              title="Office & session menu"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border/60 bg-background/55 px-2 text-xs font-medium text-foreground transition-colors hover:border-border hover:bg-background/90 outline-none focus-visible:border-ring"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  busy ? "bg-chart-4/85" : "bg-emerald-500/80",
                )}
              />
              <Mdl2Icon
                name={remote ? "wifi" : "desktop"}
                className="size-3.5 shrink-0 translate-y-0 text-muted-foreground"
              />
              {username && (
                <span className="hidden max-w-20 truncate text-[11px] font-medium md:inline">
                  {username}
                </span>
              )}
              <Mdl2Icon
                name="chevronUp"
                className="size-3 shrink-0 translate-y-0 text-muted-foreground"
              />
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="end" sideOffset={8} className="w-56">
              <DropdownMenuGroup>
                <DropdownMenuLabel className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-foreground">
                    {username || companyName}
                  </span>
                  <span className="shrink-0 text-[10px] font-normal text-muted-foreground">
                    {remote ? "Shared" : "Local"}
                  </span>
                </DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onExitDesktopMode}>
                <Mdl2Icon name="paneDockLeft" />
                Switch to standard mode
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setWidgetLibraryOpen(true)}>
                <Mdl2Icon name="dashboard" />
                Desktop widgets
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onOpenPage("manual")}>
                <Mdl2Icon name="bookOpen" />
                User manual
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onOpenPage("keybindings")}>
                <Mdl2Icon name="keyboard" />
                Keybindings
                <DropdownMenuShortcut>F1</DropdownMenuShortcut>
              </DropdownMenuItem>
              {onReloadApp && (
                <DropdownMenuItem onClick={onReloadApp}>
                  <Mdl2Icon name="refresh" />
                  Reload app
                  <DropdownMenuShortcut>Ctrl+R</DropdownMenuShortcut>
                </DropdownMenuItem>
              )}
              {onOpenAbout && (
                <DropdownMenuItem onClick={onOpenAbout}>
                  <Mdl2Icon name="info" />
                  About TradeLedger Office
                </DropdownMenuItem>
              )}
              {onSignOut && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={onSignOut}>
                    <Mdl2Icon name="signOut" />
                    Sign out
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          <Popover
            open={calendarOpen}
            onOpenChange={(open) => {
              setCalendarOpen(open);
              if (open) setCalendarMonth(clock);
            }}
          >
            <PopoverTrigger
              aria-label="Open calendar"
              title="Open calendar"
              className="flex h-8 flex-col items-end justify-center gap-0.5 rounded-md px-2 leading-none tabular-nums transition-colors hover:bg-muted/80 outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <span
                className={cn(
                  "font-semibold text-foreground",
                  iconSize === "large" ? "text-xs" : "text-[11px]",
                )}
              >
                {timeString}
              </span>
              <span
                className={cn(
                  "text-muted-foreground",
                  iconSize === "large" ? "text-[11px]" : "text-[10px]",
                )}
              >
                {dateString}
              </span>
            </PopoverTrigger>
            <PopoverContent
              side="top"
              align="end"
              sideOffset={8}
              className="w-auto overflow-hidden p-0"
            >
              <div className="flex items-center justify-between gap-4 border-b border-border bg-muted/40 px-3.5 py-2.5">
                <div className="leading-tight">
                  <p className="text-xs font-semibold text-foreground">
                    {clock.toLocaleDateString([], {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })}
                  </p>
                  <p className="text-[11px] tabular-nums text-muted-foreground">
                    {timeString}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCalendarMonth(new Date())}
                  className="rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-muted"
                >
                  Today
                </button>
              </div>
              <Calendar
                mode="single"
                selected={clock}
                month={calendarMonth}
                onMonthChange={setCalendarMonth}
              />
            </PopoverContent>
          </Popover>

          <button
            type="button"
            onClick={allMinimized ? onRestoreAll : onMinimizeAll}
            disabled={windows.length === 0}
            aria-label={
              allMinimized
                ? "Restore minimized windows"
                : "Show desktop (minimize all windows)"
            }
            title={allMinimized ? "Restore windows" : "Show desktop"}
            className="grid h-8 w-4 shrink-0 place-items-center rounded-r-md border-l border-border/80 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
          >
            <span
              aria-hidden="true"
              className="h-4 w-0.5 rounded-full bg-current opacity-60"
            />
          </button>
        </div>
      </footer>

      <DesktopWidgetLibraryDialog
        open={widgetLibraryOpen}
        onOpenChange={setWidgetLibraryOpen}
        widgets={widgets}
        onToggleWidget={toggleWidget}
        onResetWidgets={resetWidgets}
      />

      <CursorContextMenu
        point={resolvedContextMenu?.point ?? null}
        label={resolvedContextMenu?.label}
        headerIcon={resolvedContextMenu?.headerIcon}
        subtitle={resolvedContextMenu?.subtitle}
        actions={resolvedContextMenu?.actions ?? []}
        onClose={() => setContextMenu(null)}
      />
    </div>
  );
}
