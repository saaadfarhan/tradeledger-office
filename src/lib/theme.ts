export type ThemeMode = "light" | "dark" | "system";
export type ResolvedThemeMode = "light" | "dark";
export type ContrastMode = "normal" | "high" | "system";
export type ResolvedContrastMode = "normal" | "high";
export type Direction = "ltr" | "rtl";

export const THEME_MODE_KEY = "purchase-sale-theme-mode";
export const CONTRAST_MODE_KEY = "purchase-sale-contrast-mode";
export const ACCENT_COLOR_KEY = "purchase-sale-accent-color";
export const WALLPAPER_ACCENT = "wallpaper";
export const TEXT_SCALE_KEY = "purchase-sale-text-scale";
export const DIRECTION_KEY = "purchase-sale-direction";
export const SIMPLE_MODE_KEY = "purchase-sale-simple-mode";

/** Windows 11 Fluent accent palette plus the default system blue. */
export const ACCENT_PRESETS = [
  { id: "default", label: "Windows blue", value: "#0067c0" },
  { id: "teal", label: "Teal", value: "#008575" },
  { id: "green", label: "Green", value: "#107c10" },
  { id: "orange", label: "Orange", value: "#ca5010" },
  { id: "red", label: "Red", value: "#d13438" },
  { id: "purple", label: "Purple", value: "#8764b8" },
] as const;

/**
 * Interface scale as a percentage of the browser base size. Everything on
 * screen — type, icons, row heights, padding — is derived from the root font
 * size, so one number moves them all together.
 *
 * The default 106% is the 17px Windows body size. The range stops at 125% so
 * dense report tables stay usable; 100% is the browser's own base size.
 */
export const TEXT_SCALE_MIN = 100;
export const TEXT_SCALE_MAX = 125;
export const TEXT_SCALE_DEFAULT = 112;
export type TextScale = number;

export function clampTextScale(value: number): TextScale {
  if (!Number.isFinite(value)) return TEXT_SCALE_DEFAULT;
  return Math.min(TEXT_SCALE_MAX, Math.max(TEXT_SCALE_MIN, Math.round(value)));
}

/** Approximate body-text size in px, for the Settings label only. */
export function textScalePixels(scale: TextScale) {
  return Math.round((16 * scale) / 100);
}

function readStorage(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable in private windows; preferences still apply
    // for this session.
  }
}

function mediaQuery(query: string) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function")
    return null;
  return window.matchMedia(query);
}

export function systemPrefersDark() {
  return mediaQuery("(prefers-color-scheme: dark)")?.matches ?? false;
}

export function systemPrefersHighContrast() {
  return Boolean(
    mediaQuery("(prefers-contrast: more)")?.matches ||
      mediaQuery("(forced-colors: active)")?.matches,
  );
}

export function readThemeMode(): ThemeMode {
  const saved = readStorage(THEME_MODE_KEY);
  return saved === "light" || saved === "dark" || saved === "system"
    ? saved
    : "system";
}

export function readContrastMode(): ContrastMode {
  const saved = readStorage(CONTRAST_MODE_KEY);
  return saved === "normal" || saved === "high" || saved === "system"
    ? saved
    : "system";
}

export function readAccentColor(): string {
  const saved = readStorage(ACCENT_COLOR_KEY);
  if (saved === WALLPAPER_ACCENT) return saved;
  return saved && /^#[0-9a-f]{6}$/i.test(saved) ? saved : "default";
}

export function readTextScale(): TextScale {
  const saved = readStorage(TEXT_SCALE_KEY);
  const scale = Number(saved);
  return saved !== null && Number.isFinite(scale)
    ? clampTextScale(scale)
    : TEXT_SCALE_DEFAULT;
}

export function readDirection(): Direction {
  const saved = readStorage(DIRECTION_KEY);
  return saved === "rtl" ? "rtl" : "ltr";
}

export function readSimpleMode(): boolean {
  return readStorage(SIMPLE_MODE_KEY) === "true";
}

export function resolveThemeMode(mode: ThemeMode): ResolvedThemeMode {
  if (mode === "system") return systemPrefersDark() ? "dark" : "light";
  return mode;
}

export function resolveContrastMode(
  contrast: ContrastMode,
): ResolvedContrastMode {
  if (contrast === "system")
    return systemPrefersHighContrast() ? "high" : "normal";
  return contrast;
}

function parseHex(value: string) {
  const hex = value.replace("#", "").trim();
  if (!/^[0-9a-f]{6}$/i.test(hex)) return null;
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  };
}

function toHex({ r, g, b }: { r: number; g: number; b: number }) {
  const channel = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value)))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

/** Mixes `from` into `to`; amount is 0–1. */
function mix(from: string, to: string, amount: number) {
  const a = parseHex(from);
  const b = parseHex(to);
  if (!a || !b) return from;
  return toHex({
    r: a.r + (b.r - a.r) * amount,
    g: a.g + (b.g - a.g) * amount,
    b: a.b + (b.b - a.b) * amount,
  });
}

function relativeLuminance(hex: string) {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  const channel = (value: number) => {
    const normalized = value / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel(rgb.r) +
    0.7152 * channel(rgb.g) +
    0.0722 * channel(rgb.b)
  );
}

export function readableTextColor(background: string) {
  return relativeLuminance(background) > 0.3 ? "#000000" : "#ffffff";
}

const ACCENT_VARIABLES = [
  "--primary",
  "--primary-foreground",
  "--ring",
  "--sidebar-primary",
  "--sidebar-ring",
  "--chart-1",
  "--accent",
  "--accent-foreground",
  "--table-selected",
  "--sidebar-accent",
  "--sidebar-accent-foreground",
] as const;

function clearAccentOverrides(root: HTMLElement) {
  for (const variable of ACCENT_VARIABLES) root.style.removeProperty(variable);
  delete root.dataset.accent;
}

function applyAccentColor(
  root: HTMLElement,
  accent: string,
  theme: ResolvedThemeMode,
) {
  const color = accent === "default" ? null : parseHex(accent);
  if (!color) {
    clearAccentOverrides(root);
    return;
  }

  const value = toHex(color);
  const background = theme === "dark" ? "#202020" : "#f3f3f3";
  const surface = theme === "dark" ? "#2b2b2b" : "#ffffff";
  const foreground = theme === "dark" ? "#ffffff" : "#1a1a1a";
  const isDark = theme === "dark";
  const tint = (amount: number) => mix(value, background, amount);
  const onAccent = readableTextColor(value);

  root.dataset.accent = "custom";
  root.style.setProperty("--primary", value);
  root.style.setProperty("--primary-foreground", onAccent);
  root.style.setProperty(
    "--ring",
    isDark ? mix(value, "#ffffff", 0.35) : value,
  );
  root.style.setProperty("--sidebar-primary", value);
  root.style.setProperty(
    "--sidebar-ring",
    isDark ? mix(value, "#ffffff", 0.35) : value,
  );
  root.style.setProperty("--chart-1", isDark ? mix(value, "#ffffff", 0.3) : value);
  root.style.setProperty("--accent", tint(isDark ? 0.72 : 0.9));
  root.style.setProperty(
    "--accent-foreground",
    isDark ? mix(value, "#ffffff", 0.55) : mix(value, "#000000", 0.35),
  );
  root.style.setProperty(
    "--table-selected",
    mix(value, surface, isDark ? 0.75 : 0.78),
  );
  root.style.setProperty(
    "--sidebar-accent",
    mix(value, background, isDark ? 0.72 : 0.88),
  );
  root.style.setProperty(
    "--sidebar-accent-foreground",
    isDark ? mix(value, foreground, 0.6) : mix(value, "#000000", 0.35),
  );
}

export function applyTheme(
  mode: ThemeMode,
  contrast: ContrastMode,
  accent: string = readAccentColor(),
  textScale: TextScale = readTextScale(),
  direction: Direction = readDirection(),
  simpleMode: boolean = readSimpleMode(),
) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const theme = resolveThemeMode(mode);
  const resolvedContrast = resolveContrastMode(contrast);

  root.classList.toggle("dark", theme === "dark");
  root.classList.toggle("hc", resolvedContrast === "high");
  root.style.colorScheme = theme;
  root.dataset.theme = theme;
  root.dataset.themeMode = mode;
  root.dataset.contrast = resolvedContrast;
  root.dataset.contrastMode = contrast;
  root.dataset.direction = direction;
  root.dataset.simpleMode = String(simpleMode);
  root.dir = direction;
  // One root percentage drives every rem/em size in the app. Setting font-size
  // inline (as this used to) fought the stylesheet's 106.25% base and made the
  // stored preference and the rendered size disagree.
  root.style.setProperty("--ui-text-scale", String(textScale / 100));

  applyAccentColor(root, accent, theme);
}

export function subscribeSystemPreferences(onChange: () => void) {
  const queries = [
    mediaQuery("(prefers-color-scheme: dark)"),
    mediaQuery("(prefers-contrast: more)"),
    mediaQuery("(forced-colors: active)"),
  ].filter((query): query is MediaQueryList => Boolean(query));
  for (const query of queries) query.addEventListener("change", onChange);
  return () => {
    for (const query of queries) query.removeEventListener("change", onChange);
  };
}

export function saveThemeMode(mode: ThemeMode) {
  writeStorage(THEME_MODE_KEY, mode);
}

export function saveContrastMode(contrast: ContrastMode) {
  writeStorage(CONTRAST_MODE_KEY, contrast);
}

export function saveAccentColor(accent: string) {
  writeStorage(ACCENT_COLOR_KEY, accent);
}

export function saveTextScale(scale: TextScale) {
  writeStorage(TEXT_SCALE_KEY, String(scale));
}

export function saveDirection(direction: Direction) {
  writeStorage(DIRECTION_KEY, direction);
}

export function saveSimpleMode(enabled: boolean) {
  writeStorage(SIMPLE_MODE_KEY, String(enabled));
}
