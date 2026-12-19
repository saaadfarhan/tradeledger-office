export type AppZoomAction = "zoomIn" | "zoomOut" | "resetZoom";

const APP_ZOOM_STORAGE_KEY = "purchase-sale-app-zoom-factor";
const APP_ZOOM_EVENT = "purchase-sale-app-zoom-change";
const ELECTRON_ZOOM_STEP = Math.pow(1.2, 0.5);

function clampZoomFactor(value: number) {
  if (!Number.isFinite(value) || value <= 0) return 1;
  return Math.min(3, Math.max(0.25, value));
}

function readStoredZoomFactor() {
  try {
    const stored = Number(window.sessionStorage.getItem(APP_ZOOM_STORAGE_KEY));
    return Number.isFinite(stored) && stored > 0 ? clampZoomFactor(stored) : 1;
  } catch {
    return 1;
  }
}

let appZoomFactor = typeof window === "undefined" ? 1 : readStoredZoomFactor();
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

export function getAppZoomFactor() {
  return appZoomFactor;
}

export function setAppZoomFactor(value: number) {
  const next = clampZoomFactor(value);
  if (next === appZoomFactor) return;
  appZoomFactor = next;
  try {
    window.sessionStorage.setItem(APP_ZOOM_STORAGE_KEY, String(next));
  } catch {
    // Session storage may be unavailable; the in-memory factor still applies.
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(APP_ZOOM_EVENT));
  }
  notify();
}

/**
 * Mirrors the native webview zoom applied by `app.menuAction`. Tauri uses
 * absolute 10% steps (25%–300%); Electron uses half-level `1.2` steps.
 */
export function recordAppZoomAction(action: unknown) {
  if (action !== "zoomIn" && action !== "zoomOut" && action !== "resetZoom") {
    return;
  }
  if (action === "resetZoom") {
    setAppZoomFactor(1);
    return;
  }
  const tauri =
    typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  if (tauri) {
    const currentPercent = Math.round(appZoomFactor * 100);
    const nextPercent = Math.min(
      300,
      Math.max(25, currentPercent + (action === "zoomIn" ? 10 : -10)),
    );
    setAppZoomFactor(nextPercent / 100);
    return;
  }
  setAppZoomFactor(
    action === "zoomIn"
      ? appZoomFactor * ELECTRON_ZOOM_STEP
      : appZoomFactor / ELECTRON_ZOOM_STEP,
  );
}

export function subscribeAppZoom(listener: () => void) {
  listeners.add(listener);
  if (typeof window === "undefined") return () => listeners.delete(listener);
  const onEvent = () => listener();
  window.addEventListener(APP_ZOOM_EVENT, onEvent);
  return () => {
    listeners.delete(listener);
    window.removeEventListener(APP_ZOOM_EVENT, onEvent);
  };
}
