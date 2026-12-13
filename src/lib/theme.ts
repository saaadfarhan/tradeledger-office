export type ThemeMode = "light" | "dark" | "system";
export type ResolvedThemeMode = "light" | "dark";
export type ContrastMode = "normal" | "high" | "system";
export type ResolvedContrastMode = "normal" | "high";
export type Direction = "ltr" | "rtl";

export const THEME_MODE_KEY = "purchase-sale-theme-mode";
export const CONTRAST_MODE_KEY = "purchase-sale-contrast-mode";
export const ACCENT_COLOR_KEY = "purchase-sale-accent-color";
export const TEXT_SCALE_KEY = "purchase-sale-text-scale";
export const DIRECTION_KEY = "purchase-sale-direction";

/** Windows 10 accent palette plus the default system blue. */
export const ACCENT_PRESETS = [
  { id: "default", label: "Windows blue", value: "#0078d7" },
  { id: "teal", label: "Teal", value: "#00b7c3" },
  { id: "green", label: "Green", value: "#107c10" },
  { id: "orange", label: "Orange", value: "#ff8c00" },
  { id: "red", label: "Red", value: "#e81123" },
  { id: "purple", label: "Purple", value: "#b4009e" },
] as const;

export const TEXT_SCALE_OPTIONS = [100, 106, 118] as const;
export type TextScale = (typeof TEXT_SCALE_OPTIONS)[number];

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
  return saved && /^#[0-9a-f]{6}$/i.test(saved) ? saved : "default";
}

export function readTextScale(): TextScale {
  const saved = Number(readStorage(TEXT_SCALE_KEY));
  return (TEXT_SCALE_OPTIONS as readonly number[]).includes(saved)
    ? (saved as TextScale)
    : 106;
}

export function readDirection(): Direction {
  const saved = readStorage(DIRECTION_KEY);
  return saved === "rtl" ? "rtl" : "ltr";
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
  contrast: ResolvedContrastMode,
) {
  const color = accent === "default" ? null : parseHex(accent);
  if (!color || contrast === "high") {
    clearAccentOverrides(root);
    return;
  }

  const value = toHex(color);
  const background = theme === "dark" ? "#1f1f1f" : "#ffffff";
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
  root.dir = direction;
  root.style.fontSize = `${textScale}%`;

  applyAccentColor(root, accent, theme, resolvedContrast);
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
