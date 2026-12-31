import { useEffect, useState, type ReactNode } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import appLogo from "../../../image.png";
import { cn } from "@/lib/utils";

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const FULLSCREEN_EVENT = "office:fullscreen-changed";

export function useTauriWindowState() {
  const [maximized, setMaximized] = useState(false);
  const [fullscreen, setFullscreen] = useState(() =>
    typeof document !== "undefined" && Boolean(document.fullscreenElement),
  );
  const [focused, setFocused] = useState(() =>
    typeof document === "undefined" ? true : document.hasFocus(),
  );

  useEffect(() => {
    const handleFocus = () => setFocused(true);
    const handleBlur = () => setFocused(false);
    const handleFullscreenChange = () =>
      setFullscreen(Boolean(document.fullscreenElement));
    const handleCustomFullscreen = (event: Event) => {
      const detail = (event as CustomEvent<boolean>).detail;
      if (typeof detail === "boolean") setFullscreen(detail);
    };
    window.addEventListener("focus", handleFocus);
    window.addEventListener("blur", handleBlur);
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    window.addEventListener(FULLSCREEN_EVENT, handleCustomFullscreen);

    if (!isTauriRuntime()) {
      return () => {
        window.removeEventListener("focus", handleFocus);
        window.removeEventListener("blur", handleBlur);
        document.removeEventListener("fullscreenchange", handleFullscreenChange);
        window.removeEventListener(FULLSCREEN_EVENT, handleCustomFullscreen);
      };
    }

    const currentWindow = getCurrentWindow();
    let cancelled = false;
    let unlistenResize: (() => void) | undefined;
    let unlistenFocus: (() => void) | undefined;

    void currentWindow
      .isMaximized()
      .then((value) => {
        if (!cancelled) setMaximized(value);
      })
      .catch(() => {});

    void currentWindow
      .isFullscreen()
      .then((value) => {
        if (!cancelled) setFullscreen(value || Boolean(document.fullscreenElement));
      })
      .catch(() => {});

    void currentWindow
      .isFocused()
      .then((value) => {
        if (!cancelled) setFocused(value);
      })
      .catch(() => {});

    void currentWindow
      .onResized(() => {
        void currentWindow
          .isMaximized()
          .then((value) => {
            if (!cancelled) setMaximized(value);
          })
          .catch(() => {});
        void currentWindow
          .isFullscreen()
          .then((value) => {
            if (!cancelled) setFullscreen(value || Boolean(document.fullscreenElement));
          })
          .catch(() => {});
      })
      .then((dispose) => {
        if (cancelled) dispose();
        else unlistenResize = dispose;
      })
      .catch(() => {});

    void currentWindow
      .onFocusChanged(({ payload }) => {
        if (!cancelled) setFocused(payload);
      })
      .then((dispose) => {
        if (cancelled) dispose();
        else unlistenFocus = dispose;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      unlistenResize?.();
      unlistenFocus?.();
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      window.removeEventListener(FULLSCREEN_EVENT, handleCustomFullscreen);
    };
  }, []);

  return { maximized, fullscreen, focused };
}

export async function toggleAppFullscreen(currentFullscreen: boolean) {
  const next = !currentFullscreen;
  if (isTauriRuntime()) {
    try {
      await getCurrentWindow().setFullscreen(next);
      window.dispatchEvent(new CustomEvent(FULLSCREEN_EVENT, { detail: next }));
      return;
    } catch {
      // Fall back to DOM fullscreen if native window fullscreen is unavailable.
    }
  }
  if (document.fullscreenElement) {
    await document.exitFullscreen().catch(() => {});
    window.dispatchEvent(new CustomEvent(FULLSCREEN_EVENT, { detail: false }));
  } else {
    await document.documentElement.requestFullscreen().catch(() => {});
    window.dispatchEvent(
      new CustomEvent(FULLSCREEN_EVENT, {
        detail: Boolean(document.fullscreenElement),
      }),
    );
  }
}

export function WindowControls({
  maximized,
  focused = true,
  className,
}: {
  maximized: boolean;
  focused?: boolean;
  className?: string;
}) {
  if (!isTauriRuntime()) return null;

  const captionButtonClass = cn(
    "grid h-full w-[46px] place-items-center transition-colors duration-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
    focused ? "text-foreground/85" : "text-foreground/45",
  );

  return (
    <div
      className={cn("flex h-full shrink-0 items-stretch select-none", className)}
      aria-label="Window controls"
    >
      <button
        type="button"
        aria-label="Minimize window"
        title="Minimize"
        className={cn(
          captionButtonClass,
          "hover:bg-foreground/[0.06] hover:text-foreground active:bg-foreground/[0.04]",
        )}
        onClick={() => void getCurrentWindow().minimize()}
      >
        <svg
          aria-hidden="true"
          width="10"
          height="10"
          viewBox="0 0 10 10"
          fill="none"
        >
          <path d="M0 5h10" stroke="currentColor" strokeWidth="1" />
        </svg>
      </button>
      <button
        type="button"
        aria-label={maximized ? "Restore window" : "Maximize window"}
        title={maximized ? "Restore" : "Maximize"}
        className={cn(
          captionButtonClass,
          "hover:bg-foreground/[0.06] hover:text-foreground active:bg-foreground/[0.04]",
        )}
        onClick={() => void getCurrentWindow().toggleMaximize()}
      >
        {maximized ? (
          <svg
            aria-hidden="true"
            width="10"
            height="10"
            viewBox="0 0 10 10"
            fill="none"
          >
            <path
              d="M2.5 2.5V0.5H9.5V7.5H7.5"
              stroke="currentColor"
              strokeWidth="1"
            />
            <rect
              x="0.5"
              y="2.5"
              width="7"
              height="7"
              stroke="currentColor"
              strokeWidth="1"
            />
          </svg>
        ) : (
          <svg
            aria-hidden="true"
            width="10"
            height="10"
            viewBox="0 0 10 10"
            fill="none"
          >
            <rect
              x="0.5"
              y="0.5"
              width="9"
              height="9"
              stroke="currentColor"
              strokeWidth="1"
            />
          </svg>
        )}
      </button>
      <button
        type="button"
        aria-label="Close window"
        title="Close"
        className={cn(
          captionButtonClass,
          "hover:bg-[#c42b1c] hover:text-white active:bg-[#b22a1c] active:text-white/90",
        )}
        onClick={() => void getCurrentWindow().close()}
      >
        <svg
          aria-hidden="true"
          width="10"
          height="10"
          viewBox="0 0 10 10"
          fill="none"
        >
          <path
            d="M1 1l8 8M9 1l-8 8"
            stroke="currentColor"
            strokeWidth="1.1"
          />
        </svg>
      </button>
    </div>
  );
}

export function TitleBar({
  title = "TradeLedger Office",
  subtitle,
  iconSrc,
  left,
  center,
  right,
  tall = false,
  showFullscreenToggle = false,
}: {
  title?: string;
  subtitle?: string;
  iconSrc?: string | null;
  left?: ReactNode;
  center?: ReactNode;
  right?: ReactNode;
  tall?: boolean;
  showFullscreenToggle?: boolean;
}) {
  const { maximized, fullscreen, focused } = useTauriWindowState();
  const hasTauri = isTauriRuntime();

  if (!hasTauri && !left && !center && !right && !showFullscreenToggle) return null;

  return (
    <header
      data-tauri-drag-region
      className={cn(
        "flex shrink-0 items-center gap-1.5 bg-canvas pl-2.5 text-foreground select-none sm:gap-2 sm:pl-3",
        tall ? "h-12" : "h-8",
        hasTauri ? "pr-0" : "pr-2.5 sm:pr-3",
      )}
    >
      {left}
      <div
        data-tauri-drag-region
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 transition-opacity duration-150",
          focused ? "opacity-100" : "opacity-55",
        )}
      >
        <img
          data-tauri-drag-region
          src={iconSrc || appLogo}
          alt=""
          className="size-4 shrink-0 rounded-[3px] object-contain"
        />
        <span
          data-tauri-drag-region
          className={cn(
            "truncate text-xs font-normal tracking-tight",
            subtitle ? "hidden text-muted-foreground lg:inline" : "text-foreground",
          )}
        >
          {title}
        </span>
        {subtitle && (
          <>
            <span
              data-tauri-drag-region
              className="hidden text-xs text-muted-foreground/50 lg:inline"
            >
              /
            </span>
            <h1
              data-tauri-drag-region
              className="min-w-0 truncate text-xs font-semibold tracking-tight text-foreground sm:text-sm"
            >
              {subtitle}
            </h1>
          </>
        )}
      </div>
      {center && (
        <div
          data-tauri-drag-region
          className="hidden shrink-0 items-center md:flex"
        >
          {center}
        </div>
      )}
      {right && (
        <div className="flex shrink-0 items-center gap-1">{right}</div>
      )}
      {showFullscreenToggle && (
        <button
          type="button"
          aria-pressed={fullscreen}
          aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
          title={fullscreen ? "Exit fullscreen (F11)" : "Fullscreen (F11)"}
          onClick={() => void toggleAppFullscreen(fullscreen)}
          className={cn(
            "grid h-7 w-8 shrink-0 place-items-center rounded-sm transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
            fullscreen ? "bg-foreground/[0.08] text-foreground" : "text-foreground/80",
          )}
        >
          {fullscreen ? (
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
      <WindowControls
        maximized={maximized}
        focused={focused}
        className="ml-1"
      />
    </header>
  );
}
