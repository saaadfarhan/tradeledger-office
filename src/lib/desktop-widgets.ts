import type { Mdl2GlyphName } from "@/components/ui/mdl2-icon";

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

export interface DesktopWidgetPlacement {
  id: DesktopWidgetId;
  enabled: boolean;
  /** Optional free-form coordinates when dragged off the right dock. */
  x?: number;
  y?: number;
}

export const DESKTOP_WIDGET_WIDTH = 276;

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
      typeof obj.x === "number" &&
      Number.isFinite(obj.x) &&
      typeof obj.y === "number" &&
      Number.isFinite(obj.y)
    ) {
      placement.x = Math.max(0, Math.round(obj.x));
      placement.y = Math.max(0, Math.round(obj.y));
    }
    byId.set(id, placement);
  }

  return defaults.map((def) => byId.get(def.id) ?? def);
}
