import { officeBridge } from "@/api/officeBridge";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { CommandBar } from "@/components/ui/command-bar";
import { HighlightedText } from "@/components/ui/highlighted-text";
import { Mdl2Icon, type Mdl2GlyphName } from "@/components/ui/mdl2-icon";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Input } from "@/components/ui/input";
import { AppStatusBar } from "@/components/layout/AppStatusBar";
import {
  DesktopWorkspace,
  type DesktopWindow,
} from "@/components/desktop/DesktopWorkspace";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  TitleBar,
  toggleAppFullscreen,
  useTauriWindowState,
} from "@/components/layout/TitleBar";
import {
  DESKTOP_MODE_KEY,
  DESKTOP_WINDOWS_KEY,
  DESKTOP_WINDOW_MEMORY_KEY,
  readDesktopMode,
  readDesktopWindowMemory,
  readDesktopWorkspaceSnapshot,
  saveDesktopMode,
  saveDesktopWindowMemory,
  saveDesktopWorkspaceSnapshot,
  saveRememberedUsername,
  type DesktopWindowMemory,
} from "@/lib/preferences";
import {
  clampWindowBounds,
  clampWindowZoom,
  computeCascadeBounds,
  computeSnapBounds,
  computeTileLayout,
  type DesktopWindowBounds,
  type SnapZone,
  type StageSize,
} from "@/lib/desktop-windows";
import { Field } from "@/components/forms/Fields";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DesktopDialogProvider,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { Toaster } from "@/components/ui/sonner";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import type {
  Account,
  AuditEvent,
  Challan,
  Cheque,
  CompanyProfile,
  Dashboard,
  Item,
  OfficeConnection,
  OfficeSession,
  OfficeUser,
  PendingGood,
  StockMovement,
  Voucher,
} from "@/types";
import { REPORT_NAMES } from "@/lib/report-names";
import { matchAppKeybinding } from "@/lib/app-keybindings";
import {
  evaluatePaletteMath,
  fuzzyScoreText,
  parsePaletteInput,
} from "@/lib/command-palette";
import {
  applyTheme,
  WALLPAPER_ACCENT,
  readAccentColor,
  readContrastMode,
  readDirection,
  readSimpleMode,
  readTextScale,
  readThemeMode,
  resolveThemeMode,
  saveAccentColor,
  saveContrastMode,
  saveDirection,
  saveSimpleMode,
  saveTextScale,
  saveThemeMode,
  subscribeSystemPreferences,
  type ContrastMode,
  type Direction,
  type TextScale,
  type ThemeMode,
} from "@/lib/theme";
import { extractAccentFromImageDataUrl } from "@/lib/wallpaper-color";
import { SignInPage } from "@/features/auth/SignInPage";
import { PageLoading } from "@/app/PageLoading";
import { CompanyProfilePage } from "@/features/company/CompanyProfilePage";
import { AuditLogPage, UserRightsPage } from "@/features/access/AdminPages";
import {
  LocationsPage,
  TransferPage,
} from "@/features/inventory/StockPages";
import {
  KeybindingsPage,
  ManualPage,
  SettingsPage,
} from "@/features/settings/SettingsPages";
import {
  CompanyBusinessCard,
  DashboardPage,
} from "@/features/dashboard/DashboardPage";
import {
  RecordInspectorDialog,
  type InspectRecordTarget,
} from "@/components/RecordInspectorDialog";
import {
  AccountsTable,
  ItemsTable,
  MasterPage,
  PendingGoodsTable,
} from "@/features/masters/MasterPages";
import { RateListPage } from "@/features/masters/RateListPage";
import { ChallanPage } from "@/features/challans/ChallanPage";
import { ChequePage } from "@/features/cheques/ChequePage";
import type { Page } from "@/app/navigation";
import { formatDate } from "@/lib/formatters";
import { hasPagePermission, pageNames } from "@/app/navigation";
import {
  CursorContextMenu,
  type ContextMenuAction,
  type ContextMenuDefinition,
  type ContextMenuPoint,
} from "@/components/context/CursorContextMenu";
import {
  buildBadgeMenu,
  buildCardMenu,
  buildChromeMenu,
  buildDialogMenu,
  buildLinkMenu,
  buildPageHeaderMenu,
  buildRecordRowMenu,
  buildSelectionMenu,
  buildTableContainerMenu,
  buildTableHeadMenu,
  buildTableSummaryMenu,
  buildTextMenu,
} from "@/lib/context-menu-targets";
import { copyText } from "@/lib/clipboard";

const DatabaseToolsPage = lazy(() =>
  import("@/features/database/DatabaseToolsPage").then(
    ({ DatabaseToolsPage: Page }) => ({ default: Page }),
  ),
);

const FullReportsPage = lazy(() =>
  import("@/features/reports/ReportsPage").then(({ ReportsPage: Page }) => ({
    default: Page,
  })),
);

const VoucherEntryPage = lazy(() =>
  import("@/features/vouchers/VoucherEntryPage").then(
    ({ VoucherEntryPage: Page }) => ({ default: Page }),
  ),
);

type SearchRecord = {
  page: Page;
  title: string;
  detail: string;
  kind: string;
  fields: Record<string, string>;
};

type AppContextMenuState =
  | { kind: "app"; point: ContextMenuPoint }
  | { kind: "chrome"; point: ContextMenuPoint }
  | {
      kind: "nav";
      point: ContextMenuPoint;
      page: Page;
      label: string;
      report?: string;
      inPane?: boolean;
    }
  | { kind: "table-head"; point: ContextMenuPoint; th: HTMLTableCellElement }
  | {
      kind: "table-summary";
      point: ContextMenuPoint;
      row: HTMLTableRowElement;
      cell: HTMLElement | null;
    }
  | {
      kind: "row";
      point: ContextMenuPoint;
      row: HTMLTableRowElement;
      cell: HTMLElement | null;
    }
  | { kind: "table-container"; point: ContextMenuPoint; container: HTMLElement }
  | { kind: "text"; point: ContextMenuPoint; target: HTMLElement }
  | { kind: "selection"; point: ContextMenuPoint; text: string }
  | { kind: "link"; point: ContextMenuPoint; link: HTMLAnchorElement }
  | { kind: "badge"; point: ContextMenuPoint; badge: HTMLElement }
  | { kind: "card"; point: ContextMenuPoint; card: HTMLElement }
  | { kind: "page-header"; point: ContextMenuPoint; header: HTMLElement }
  | { kind: "dialog"; point: ContextMenuPoint; dialog: HTMLElement };

const navigationGroups: Array<{
  title: string;
  icon: Mdl2GlyphName;
  pages: Page[];
}> = [
  {
    title: "Masters",
    icon: "dashboard",
    pages: ["accounts", "items", "rateList"],
  },
  {
    title: "Daily Work",
    icon: "calendarDay",
    pages: ["cheques", "payment", "purchase", "sale"],
  },
  {
    title: "Stockroom",
    icon: "package",
    pages: ["locations", "pendingGoods", "transfer"],
  },
  { title: "Reports", icon: "report", pages: ["reports"] },
  {
    title: "Office Admin",
    icon: "admin",
    pages: ["company", "database", "users"],
  },
  {
    title: "Office Tools",
    icon: "repair",
    pages: ["audit", "keybindings", "manual"],
  },
];
const reportNavigationItems: Array<{
  name: "Party Ledger" | "Parchi Statement" | "Trial Balance" | "Stock Ledger" | "Stock Ledger Item Wise" | "Purchase Challan Profitability" | "Yearly Report" | "Party Wise Item Detail" | "Sales Profitability Report" | "Stock Valuation Summary" | "Aging Report" | "Account Activity Summary";
  label: string;
  icon: Mdl2GlyphName;
}> = [
  { name: "Aging Report", label: "Aging Report", icon: "history" },
  { name: "Account Activity Summary", label: "Account Activity Summary", icon: "history" },
  { name: "Party Ledger", label: "Party Ledger", icon: "bookOpen" },
  { name: "Party Wise Item Detail", label: "Party Wise Item Detail", icon: "document" },
  { name: "Parchi Statement", label: "Parchi Statement", icon: "bookOpen" },
  { name: "Purchase Challan Profitability", label: "Purchase Challan Profitability", icon: "document" },
  { name: "Sales Profitability Report", label: "Sales Profitability Report", icon: "document" },
  { name: "Stock Ledger Item Wise", label: "Item-wise Stock Balance", icon: "package" },
  { name: "Stock Ledger", label: "Stock Movement Ledger", icon: "package" },
  { name: "Stock Valuation Summary", label: "Stock Valuation Summary", icon: "walletCards" },
  { name: "Trial Balance", label: "Trial Balance", icon: "calculator" },
  { name: "Yearly Report", label: "Yearly Report", icon: "calendar" },
];

const sidebarHeadingClassName =
  "h-10 rounded-md border border-transparent px-3 py-2 text-sm font-semibold tracking-normal text-foreground transition-colors hover:bg-muted hover:no-underline";
const SIDEBAR_PINNED_KEY = "purchase-sale-sidebar-pinned";
const SIDEBAR_WIDTH_KEY = "purchase-sale-sidebar-width";
const DEFAULT_SIDEBAR_WIDTH = 320;
const MIN_SIDEBAR_WIDTH = 200;
const MAX_SIDEBAR_WIDTH = 440;

function normalizeSearchText(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/(\d),(?=\d)/g, "$1")
    .replace(/\.00\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function searchParts(query: string) {
  const tokens =
    query.match(/"[^"]+"|\S+/g)?.map((token) => token.replace(/^"|"$/g, "")) ??
    [];
  const kinds: string[] = [];
  const fields: string[] = [];
  const terms: string[] = [];
  for (const token of tokens) {
    const qualifier = token.match(/^(type|in):(.+)$/i);
    if (!qualifier) {
      terms.push(normalizeSearchText(token));
      continue;
    }
    if (qualifier[1].toLowerCase() === "type")
      kinds.push(qualifier[2].toLowerCase());
    else fields.push(qualifier[2].toLowerCase());
  }
  return { kinds, fields, terms };
}

function recordSearchScore(record: SearchRecord, query: string) {
  const parsed = searchParts(query);
  const kindAliases: Record<string, string[]> = {
    account: ["account"],
    item: ["item"],
    challan: ["purchase-challan", "sale-challan"],
    purchase: ["purchase-challan"],
    sale: ["sale-challan"],
    cheque: ["cheque"],
    payment: ["payment-voucher"],
    receipt: ["payment-voucher"],
    transfer: ["transfer"],
    "purchase-challan": ["purchase-challan"],
    "sale-challan": ["sale-challan"],
  };
  if (
    parsed.kinds.length &&
    !parsed.kinds.some((kind) =>
      (kindAliases[kind] ?? [kind]).includes(record.kind),
    )
  )
    return null;
  const fieldAliases: Record<string, string[]> = {
    party: ["party"],
    date: ["date"],
    number: ["number", "checknumber", "reference"],
    account: ["account", "accountcode", "parent"],
    item: ["item", "itemcode", "description", "code"],
    status: ["status"],
    location: ["location"],
    amount: ["amount", "total", "quantity"],
  };
  const fieldEntries = Object.entries(record.fields);
  const scopedEntries = parsed.fields.length
    ? fieldEntries.filter(([field]) =>
        parsed.fields.some((requested) =>
          (fieldAliases[requested] ?? [requested]).includes(
            field.toLowerCase().replaceAll(/[^a-z0-9]/g, ""),
          ),
        ),
      )
    : fieldEntries;
  if (parsed.fields.length && !scopedEntries.length) return null;
  const haystack = [
    ...scopedEntries.map(([, value]) => value),
    ...(!parsed.fields.length ? [record.title, record.detail] : []),
  ]
    .map(normalizeSearchText)
    .join(" ");
  if (!parsed.terms.every((term) => haystack.includes(term))) return null;

  const title = normalizeSearchText(record.title);
  const detail = normalizeSearchText(record.detail);
  if (!parsed.terms.length) return 3;
  if (parsed.terms.every((term) => title === term)) return 0;
  if (parsed.terms.every((term) => title.startsWith(term))) return 1;
  if (parsed.terms.every((term) => title.includes(term))) return 2;
  if (parsed.terms.every((term) => detail.includes(term))) return 3;
  return 4;
}

export function App() {
  const [page, setPage] = useState<Page>("home");
  const [session, setSession] = useState<OfficeSession | null>(null);
  const [hasUsers, setHasUsers] = useState(true);
  const [companySetupNeeded, setCompanySetupNeeded] = useState(false);
  const [adminToolsPasswordConfigured, setAdminToolsPasswordConfigured] =
    useState(false);
  const [adminToolsUnlockedUntil, setAdminToolsUnlockedUntil] = useState<
    number | null
  >(null);
  const [adminToolsPromptOpen, setAdminToolsPromptOpen] = useState(false);
  const [adminToolsPasswordInput, setAdminToolsPasswordInput] = useState("");
  const [adminToolsVerifying, setAdminToolsVerifying] = useState(false);
  const [pendingAdminPage, setPendingAdminPage] = useState<Page | null>(null);
  const [pendingHistoryIndex, setPendingHistoryIndex] = useState<number | null>(
    null,
  );
  const [authLoading, setAuthLoading] = useState(true);
  const [officeConnection, setOfficeConnection] = useState<OfficeConnection>({
    mode: "local",
  });
  const [history, setHistory] = useState<Page[]>(["home"]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [openNavGroup, setOpenNavGroup] = useState("");
  const [sidebarPinned, setSidebarPinned] = useState(
    () => window.localStorage.getItem(SIDEBAR_PINNED_KEY) !== "false",
  );
  const [sidebarHovered, setSidebarHovered] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const savedWidth = Number(window.localStorage.getItem(SIDEBAR_WIDTH_KEY));
    return Number.isFinite(savedWidth) && savedWidth > 0
      ? Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, savedWidth))
      : DEFAULT_SIDEBAR_WIDTH;
  });
  const sidebarResizeStart = useRef<{ pointerX: number; width: number } | null>(null);
  const sidebarExpanded = sidebarPinned || sidebarHovered;
  const [themeMode, setThemeMode] = useState<ThemeMode>(readThemeMode);
  const [contrastMode, setContrastMode] =
    useState<ContrastMode>(readContrastMode);
  const [accentColor, setAccentColor] = useState(readAccentColor);
  const [wallpaperAccent, setWallpaperAccent] = useState<string | null>(null);
  const [textScale, setTextScale] = useState<TextScale>(readTextScale);
  const [direction] = useState<Direction>(readDirection);
  const [simpleMode, setSimpleMode] = useState(readSimpleMode);
  const [desktopMode, setDesktopModeState] = useState<boolean>(readDesktopMode);
  const [desktopStartMenuOpen, setDesktopStartMenuOpen] = useState(false);
  const { fullscreen: appFullscreen } = useTauriWindowState();
  const appFullscreenRef = useRef(appFullscreen);
  appFullscreenRef.current = appFullscreen;
  const desktopModeRef = useRef(desktopMode);
  desktopModeRef.current = desktopMode;
  const [desktopWindows, setDesktopWindows] = useState<DesktopWindow[]>([]);
  const [activeDesktopWindowId, setActiveDesktopWindowId] = useState<string | null>(null);
  const desktopZRef = useRef(10);
  const desktopStageRef = useRef<StageSize>({ width: 1160, height: 680 });
  const desktopWindowMemoryRef = useRef<DesktopWindowMemory>(readDesktopWindowMemory());
  const resolvedTheme = resolveThemeMode(themeMode);
  const effectiveAccentColor =
    accentColor === WALLPAPER_ACCENT
      ? (wallpaperAccent ?? "default")
      : accentColor;
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [pageSwitcherOpen, setPageSwitcherOpen] = useState(false);
  const [pageSwitcherQuery, setPageSwitcherQuery] = useState("");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const paletteInputRef = useRef<HTMLInputElement>(null);
  const [reopenPaletteAfterInspect, setReopenPaletteAfterInspect] =
    useState(false);
  const [recentPaletteIds, setRecentPaletteIds] = useState<string[]>(() => {
    try {
      const saved = window.localStorage.getItem("tradeledger-recent-commands");
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === "string").slice(0, 6)
        : [];
    } catch {
      return [];
    }
  });
  const [searchResultsQuery, setSearchResultsQuery] = useState("");
  const [inspectHistory, setInspectHistory] = useState<InspectRecordTarget[]>([]);
  const inspectTarget = inspectHistory.length
    ? inspectHistory[inspectHistory.length - 1]
    : null;
  const openInspectRecord = (
    target: InspectRecordTarget,
    { returnToPalette = false }: { returnToPalette?: boolean } = {},
  ) => {
    setReopenPaletteAfterInspect(returnToPalette);
    setInspectHistory([target]);
  };
  const pushInspectRecord = (target: InspectRecordTarget) =>
    setInspectHistory((current) => [...current, target]);
  const popInspectRecord = () =>
    setInspectHistory((current) => current.slice(0, -1));
  const [searchResultKind, setSearchResultKind] = useState("all");
  const [confirmAction, setConfirmAction] = useState<"logout" | "quit" | null>(
    null,
  );
  const [rememberOnLogout, setRememberOnLogout] = useState(true);
  const lastConfirmAction = useRef<"logout" | "quit" | null>(null);
  if (confirmAction) lastConfirmAction.current = confirmAction;
  const displayedConfirmAction = confirmAction ?? lastConfirmAction.current;
  const [aboutOpen, setAboutOpen] = useState(false);
  const [users, setUsers] = useState<OfficeUser[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile | null>(
    null,
  );
  const [companyLogo, setCompanyLogo] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [pendingGoods, setPendingGoods] = useState<PendingGood[]>([]);
  const [challans, setChallans] = useState<Challan[]>([]);
  const [cheques, setCheques] = useState<Cheque[]>([]);
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [selectedReport, setSelectedReport] = useState("Party Ledger");
  const [locations, setLocations] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [itemFocusCode, setItemFocusCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [contextMenu, setContextMenu] = useState<AppContextMenuState | null>(
    null,
  );
  /**
   * Route every right click to the menu that belongs to the surface under the
   * pointer: editable text, navigation items, record rows, or the application
   * shell. One capture listener keeps all surfaces consistent without wrapping
   * every row and input in its own trigger.
   */
  useEffect(() => {
    if (!session) {
      setContextMenu(null);
      return;
    }
    const handleContextMenu = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (
        target.closest(
          '[data-slot="context-menu-content"], [role="menu"], [data-slot="select-content"], [data-slot="dropdown-menu-content"]',
        )
      )
        return;

      if (
        target.matches("[data-desktop-stage]") ||
        target.closest(
          "[data-desktop-shortcut], [data-desktop-window-titlebar], [data-desktop-taskbar], [data-start-menu]",
        )
      ) {
        setContextMenu((prev) => (prev ? null : prev));
        return;
      }

      const point =
        event.clientX === 0 && event.clientY === 0
          ? (() => {
              const rect = target.getBoundingClientRect();
              return { x: rect.left, y: rect.bottom };
            })()
          : { x: event.clientX, y: event.clientY };
      event.preventDefault();
      event.stopPropagation();

      const editable = target.closest<HTMLElement>(
        'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="file"]):not([type="range"]):not([type="color"]), textarea, [contenteditable="true"]',
      );
      if (editable) {
        editable.focus({ preventScroll: true });
        setContextMenu({ kind: "text", point, target: editable });
        return;
      }

      const navItem = target.closest<HTMLElement>("[data-nav-page]");
      if (navItem) {
        const pageId = navItem.dataset.navPage as Page | undefined;
        if (pageId) {
          setContextMenu({
            kind: "nav",
            point,
            page: pageId,
            report: navItem.dataset.navReport,
            inPane: Boolean(
              navItem.closest(
                'aside[aria-label="Main navigation"], [data-slot="sheet-content"]',
              ),
            ),
            label:
              navItem.dataset.navLabel?.trim() ||
              navItem.textContent?.trim() ||
              pageNames[pageId],
          });
          return;
        }
      }

      const link = target.closest<HTMLAnchorElement>("a[href]");
      if (link) {
        setContextMenu({ kind: "link", point, link });
        return;
      }

      const tableHead = target.closest<HTMLTableCellElement>(
        'th[data-slot="table-head"]',
      );
      if (tableHead) {
        setContextMenu({ kind: "table-head", point, th: tableHead });
        return;
      }

      const row = target.closest<HTMLTableRowElement>(
        'tr[data-slot="table-row"]',
      );
      if (row) {
        if (
          row.dataset.summaryRow === "true" ||
          row.closest("tfoot")
        ) {
          setContextMenu({
            kind: "table-summary",
            point,
            row,
            cell: target.closest("td"),
          });
          return;
        }
        if (row.closest("tbody")) {
          setContextMenu({
            kind: "row",
            point,
            row,
            cell: target.closest("td"),
          });
          return;
        }
      }

      const tableContainer = target.closest<HTMLElement>(
        '[data-slot="table-container"]',
      );
      if (tableContainer) {
        setContextMenu({
          kind: "table-container",
          point,
          container: tableContainer,
        });
        return;
      }

      const selected = window.getSelection()?.toString() ?? "";
      if (selected.trim().length > 0) {
        setContextMenu({ kind: "selection", point, text: selected });
        return;
      }

      const badge = target.closest<HTMLElement>('[data-slot="badge"]');
      if (badge) {
        setContextMenu({ kind: "badge", point, badge });
        return;
      }

      const pageHeader = target.closest<HTMLElement>("main header");
      if (pageHeader) {
        setContextMenu({ kind: "page-header", point, header: pageHeader });
        return;
      }

      const card = target.closest<HTMLElement>('[data-slot="card"]');
      if (card) {
        setContextMenu({ kind: "card", point, card });
        return;
      }

      const chrome = target.closest<HTMLElement>(
        'aside[aria-label="Main navigation"], footer[aria-label="Application status"], [data-tauri-drag-region]',
      );
      if (chrome) {
        setContextMenu({ kind: "chrome", point });
        return;
      }

      const dialog = target.closest<HTMLElement>(
        '[data-slot="dialog-content"], [data-slot="sheet-content"], [data-slot="alert-dialog-content"]',
      );
      if (dialog) {
        setContextMenu({ kind: "dialog", point, dialog });
        return;
      }

      setContextMenu({ kind: "app", point });
    };

    document.addEventListener("contextmenu", handleContextMenu, true);
    return () =>
      document.removeEventListener("contextmenu", handleContextMenu, true);
  }, [session]);
  useEffect(
    () =>
      officeBridge.app.onScreenshotDownloadComplete(({ state, path }) => {
        if (state === "completed") toast.success(`Screenshot saved: ${path}`);
        else toast.error(`Screenshot save ${state}: ${path}`);
      }),
    [],
  );

  useEffect(() => {
    const subscribe = officeBridge.auth.onSessionExpired;
    if (typeof subscribe !== "function") return;
    return subscribe(() => {
      setSession(null);
    });
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const connection = await officeBridge.connection.get();
        setOfficeConnection(connection);
        const status = await officeBridge.auth.status();
        setHasUsers(status.hasUsers);
        setCompanySetupNeeded(!status.hasCompanyProfile);
        setAdminToolsPasswordConfigured(status.hasAdminToolsPassword);
        setAdminToolsUnlockedUntil(status.adminToolsUnlockedUntil);
        setSession(status.session);
        if (status.session) {
          const isAdministrator = status.session.isAdministrator;
          setPage(
            isAdministrator &&
              (!status.hasCompanyProfile || !status.hasAdminToolsPassword)
              ? "company"
              : "home",
          );
        }
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Could not check office connection",
        );
      } finally {
        setAuthLoading(false);
      }
    })();
  }, []);

  const [systemRevision, setSystemRevision] = useState(0);

  useEffect(() => subscribeSystemPreferences(() => {
    setSystemRevision((revision) => revision + 1);
  }), []);

  useEffect(() => {
    applyTheme(
      themeMode,
      contrastMode,
      effectiveAccentColor,
      textScale,
      direction,
      simpleMode,
    );
    saveThemeMode(themeMode);
    saveContrastMode(contrastMode);
    saveAccentColor(accentColor);
    saveTextScale(textScale);
    saveDirection(direction);
    saveSimpleMode(simpleMode);
  }, [
    themeMode,
    contrastMode,
    accentColor,
    effectiveAccentColor,
    textScale,
    direction,
    simpleMode,
    systemRevision,
  ]);

  useEffect(() => {
    if (accentColor !== WALLPAPER_ACCENT) return;
    if (!("__TAURI_INTERNALS__" in window)) return;
    let cancelled = false;
    let signature: string | null = null;
    let inFlight = false;
    const refresh = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const result = await officeBridge.app.wallpaperTheme(signature);
        if (cancelled) return;
        signature = result.signature;
        if (result.unchanged) return;
        const color =
          result.solidColor ??
          (result.dataUrl
            ? await extractAccentFromImageDataUrl(result.dataUrl)
            : null);
        if (!cancelled) setWallpaperAccent(color);
      } catch {
        // Wallpaper theming is best-effort in browser and non-Windows hosts.
      } finally {
        inFlight = false;
      }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 5000);
    const handleFocus = () => void refresh();
    window.addEventListener("focus", handleFocus);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
    };
  }, [accentColor]);

  // Keep the native Tauri title bar in step with the resolved app theme.
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let cancelled = false;
    void import("@tauri-apps/api/window")
      .then(({ getCurrentWindow }) => {
        if (!cancelled) return getCurrentWindow().setTheme(resolvedTheme);
      })
      .catch(() => {
        // Window theming is best-effort on platforms that do not support it.
      });
    return () => {
      cancelled = true;
    };
  }, [resolvedTheme]);

  useEffect(() => {
    window.localStorage.setItem(SIDEBAR_PINNED_KEY, String(sidebarPinned));
  }, [sidebarPinned]);

  useEffect(() => {
    window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth));
  }, [sidebarWidth]);

  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      if (!sidebarResizeStart.current) return;
      const directionMultiplier = direction === "rtl" ? -1 : 1;
      const delta = (event.clientX - sidebarResizeStart.current.pointerX) * directionMultiplier;
      setSidebarWidth(Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, sidebarResizeStart.current.width + delta)));
    };
    const handlePointerUp = () => {
      sidebarResizeStart.current = null;
      document.body.style.removeProperty("cursor");
      document.body.style.removeProperty("user-select");
    };
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, [direction]);

  // Win10 adaptive behaviour: below the 1008px wide breakpoint the nav pane
  // collapses to its compact rail; the phone layout (≤640px) uses the sheet.
  useEffect(() => {
    const narrow = window.matchMedia("(max-width: 1007px)");
    const collapse = () => {
      if (narrow.matches && window.innerWidth > 640) setSidebarPinned(false);
    };
    collapse();
    narrow.addEventListener("change", collapse);
    return () => narrow.removeEventListener("change", collapse);
  }, []);

  useEffect(() => {
    if (page === "reports") {
      setOpenNavGroup("Reports");
      return;
    }
    const currentGroup = navigationGroups.find(
      (group) => group.title !== "Reports" && group.pages.includes(page),
    );
    if (currentGroup) setOpenNavGroup(currentGroup.title);
  }, [page]);

  const refresh = useCallback(
    async (currentSession = session) => {
      setBusy(true);
      try {
        const can = (name: Page) =>
          Boolean(
            currentSession &&
            hasPagePermission(currentSession.permissions, name),
          );
        const canPrint = [
          "company",
          "purchase",
          "sale",
          "payment",
          "reports",
        ].some((name) => can(name as Page));
        const [
          summary,
          profile,
          logo,
          accountRows,
          itemRows,
          pendingRows,
          challanRows,
          chequeRows,
          places,
          movements,
          voucherRows,
        ] = await Promise.all([
          can("home") ? officeBridge.dashboard() : null,
          canPrint ? officeBridge.company.get() : null,
          canPrint ? officeBridge.company.logo() : null,
          can("accounts") ||
          can("purchase") ||
          can("sale") ||
          can("payment") ||
          can("reports")
            ? officeBridge.accounts.list()
            : [],
          can("items") || can("rateList") || can("purchase") || can("sale") || can("reports")
            ? officeBridge.items.list()
            : [],
          can("pendingGoods") || can("items")
            ? officeBridge.pendingGoods.list()
            : [],
          can("reports") || can("payment") || (can("purchase") && can("sale"))
            ? officeBridge.challans.list()
            : Promise.all([
                can("purchase")
                  ? officeBridge.challans.list("PURCHASE")
                  : Promise.resolve([]),
                can("sale")
                  ? officeBridge.challans.list("SALE")
                  : Promise.resolve([]),
              ]).then((groups) => groups.flat()),
          can("cheques") || can("payment") || can("reports")
            ? officeBridge.cheques.list()
            : [],
          can("items") ||
          can("purchase") ||
          can("sale") ||
          can("transfer") ||
          can("reports") ||
          can("locations")
            ? officeBridge.stock.locations()
            : [],
          can("reports") ||
          can("purchase") ||
          can("sale") ||
          can("transfer") ||
          can("locations")
            ? officeBridge.stock.movements()
            : [],
          can("reports") || can("payment")
            ? officeBridge.vouchers.list()
            : [],
        ]);
        setDashboard(summary);
        if (profile) setCompanyProfile(profile);
        setCompanyLogo(logo);
        setAccounts(accountRows);
        setItems(itemRows);
        setPendingGoods(pendingRows);
        setChallans(challanRows);
        setCheques(chequeRows);
        setLocations(places);
        setStockMovements(movements);
        setVouchers(voucherRows);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Could not load office data",
        );
      } finally {
        setBusy(false);
      }
    },
    [session],
  );
  const canManageLocations = Boolean(
    session ? hasPagePermission(session.permissions, "locations") : false,
  );
  const createLocationFromEntry = useCallback(
    async (name: string) => {
      if (!canManageLocations)
        throw new Error("Your account cannot create locations.");
      await officeBridge.locations.save(name);
      await refresh();
    },
    [canManageLocations, refresh],
  );
  const deleteLocationFromEntry = useCallback(
    async (name: string) => {
      if (!canManageLocations)
        throw new Error("Your account cannot delete locations.");
      if (!window.confirm(`Delete location “${name}”? Locations with recorded stock or challan activity cannot be deleted.`)) return;
      await officeBridge.locations.remove(name);
      await refresh();
      toast.success(`Location “${name}” deleted`);
    },
    [canManageLocations, refresh],
  );
  const renameLocationFromEntry = useCallback(
    async (oldName: string, newName: string) => {
      if (!canManageLocations)
        throw new Error("Your account cannot rename locations.");
      await officeBridge.locations.save({ name: newName, originalName: oldName });
      await refresh();
    },
    [canManageLocations, refresh],
  );

  useEffect(() => {
    if (session) void refresh();
  }, [refresh, session]);

  useEffect(() => {
    if (!session) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = officeBridge.sync.onDataChanged(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void (async () => {
          try {
            const status = await officeBridge.auth.status();
            setSession(status.session);
            if (status.session) {
              await refresh(status.session);
              setAdminToolsPasswordConfigured(status.hasAdminToolsPassword);
              setAdminToolsUnlockedUntil(status.adminToolsUnlockedUntil);
              if (
                page === "users" &&
                status.adminToolsUnlockedUntil &&
                status.adminToolsUnlockedUntil > Date.now()
              )
                setUsers(await officeBridge.users.list());
              if (page === "audit")
                setAuditEvents(await officeBridge.audit.list());
            }
          } catch (error) {
            toast.error(
              error instanceof Error
                ? error.message
                : "Could not refresh shared office data",
            );
          }
        })();
      }, 150);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [page, refresh, session]);

  useEffect(() => {
    if (!session) return;
    if (
      page === "users" &&
      adminToolsUnlockedUntil &&
      adminToolsUnlockedUntil > Date.now()
    )
      void officeBridge.users
        .list()
        .then(setUsers)
        .catch((error) =>
          toast.error(
            error instanceof Error
              ? error.message
              : "Could not load user rights",
          ),
        );
    if (page === "audit")
      void officeBridge.audit
        .list()
        .then(setAuditEvents)
        .catch((error) =>
          toast.error(
            error instanceof Error ? error.message : "Could not load audit log",
          ),
        );
  }, [page, session, adminToolsUnlockedUntil]);

  useEffect(() => {
    const overlaySelector =
      '[aria-modal="true"], [data-slot="dialog-content"], [data-slot="sheet-content"]';
    const openOverlays = () =>
      [...document.querySelectorAll<HTMLElement>(overlaySelector)].filter(
        (element) => element.getClientRects().length > 0,
      );
    const onKeyDown = (event: KeyboardEvent) => {
      const action = matchAppKeybinding(event);
      if (!action) return;
      if (action === "closeDialog") return;
      if (action === "focusSearch") {
        if (openOverlays().length) return;
        const searchInput = [
          ...document.querySelectorAll<HTMLInputElement>(
            "input[data-operator-search]",
          ),
        ].find((input) => input.getClientRects().length > 0 && !input.disabled);
        if (!searchInput) return;
        event.preventDefault();
        searchInput.focus();
        searchInput.select();
        return;
      }
      event.preventDefault();
      switch (action) {
        case "switchPage":
          setPaletteOpen(false);
          if (desktopModeRef.current) {
            setPageSwitcherOpen(false);
            setDesktopStartMenuOpen((open) => !open);
          } else {
            setPageSwitcherQuery("");
            setPageSwitcherOpen(true);
          }
          break;
        case "commandPalette":
          setPageSwitcherOpen(false);
          setPaletteQuery("");
          setPaletteOpen(true);
          break;
        case "globalSearch":
          openGlobalSearch();
          break;
        case "newRecord": {
          if (openOverlays().length) break;
          const createButton = [
            ...document.querySelectorAll<HTMLButtonElement>(
              "button[data-operator-new]",
            ),
          ].find(
            (button) => button.getClientRects().length > 0 && !button.disabled,
          );
          createButton?.click();
          break;
        }
        case "saveRecord": {
          const dialog =
            document.activeElement?.closest<HTMLElement>(overlaySelector) ??
            openOverlays().at(-1);
          const saveButton = [
            ...document.querySelectorAll<HTMLButtonElement>(
              "button[data-operator-save]",
            ),
          ].find(
            (button) =>
              button.getClientRects().length > 0 &&
              !button.disabled &&
              (!dialog || dialog.contains(button)),
          );
          saveButton?.click();
          break;
        }
        case "back":
          goBack();
          break;
        case "forward":
          goForward();
          break;
        case "home":
          navigate("home");
          break;
        case "rateList":
          navigate("rateList");
          break;
        case "keybindings":
          navigate("keybindings");
          break;
        case "refresh":
          if (session && !openOverlays().length) void refresh();
          break;
        case "fullscreen":
          void toggleAppFullscreen(appFullscreenRef.current);
          break;
        case "quit":
          setConfirmAction("quit");
          break;
        default:
          void officeBridge.app
            .menuAction(action)
            .catch((error) =>
              toast.error(
                error instanceof Error
                  ? error.message
                  : "Keyboard action failed",
              ),
            );
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  });

  const canOpenAdminTools = () =>
    adminToolsUnlockedUntil !== null && adminToolsUnlockedUntil > Date.now();

  const resolveDesktopMeta = (targetPage: Page): { label: string; icon: Mdl2GlyphName } => {
    const entry = [
      { id: "home" as const, label: "Home", icon: "home" as Mdl2GlyphName },
      { id: "company" as const, label: "Company Profile", icon: "building" as Mdl2GlyphName },
      { id: "accounts" as const, label: "Chart of Accounts", icon: "bank" as Mdl2GlyphName },
      { id: "items" as const, label: "Chart of Items", icon: "package" as Mdl2GlyphName },
      { id: "rateList" as const, label: "Rate List", icon: "calculator" as Mdl2GlyphName },
      { id: "locations" as const, label: "Locations", icon: "mapPin" as Mdl2GlyphName },
      { id: "transfer" as const, label: "Transfer", icon: "arrowLeftRight" as Mdl2GlyphName },
      { id: "pendingGoods" as const, label: "Pending Goods", icon: "archive" as Mdl2GlyphName },
      { id: "cheques" as const, label: "Cheque Receipt", icon: "walletCards" as Mdl2GlyphName },
      { id: "payment" as const, label: "Payment / Receipt", icon: "paymentCards" as Mdl2GlyphName },
      { id: "purchase" as const, label: "Purchase Challans", icon: "download" as Mdl2GlyphName },
      { id: "sale" as const, label: "Sale Challans", icon: "upload" as Mdl2GlyphName },
      { id: "reports" as const, label: "Reports", icon: "report" as Mdl2GlyphName },
      { id: "users" as const, label: "User Rights", icon: "permissions" as Mdl2GlyphName },
      { id: "audit" as const, label: "Audit Log", icon: "history" as Mdl2GlyphName },
      { id: "database" as const, label: "Database Tools", icon: "database" as Mdl2GlyphName },
      { id: "settings" as const, label: "Settings", icon: "settings" as Mdl2GlyphName },
      { id: "manual" as const, label: "Manual", icon: "bookOpen" as Mdl2GlyphName },
      { id: "keybindings" as const, label: "Keybindings", icon: "keyboard" as Mdl2GlyphName },
      { id: "search" as const, label: "Global Search", icon: "search" as Mdl2GlyphName },
    ].find((item) => item.id === targetPage);
    return entry
      ? { label: entry.label, icon: entry.icon }
      : { label: pageNames[targetPage], icon: "page" };
  };

  const openDesktopWindow = (
    targetPage: Page,
    options?: { maximize?: boolean },
  ) => {
    const meta = resolveDesktopMeta(targetPage);
    setDesktopWindows((current) => {
      const maxZ = current.reduce((max, w) => Math.max(max, w.zIndex), desktopZRef.current);
      const nextZ = maxZ + 1;
      desktopZRef.current = nextZ;
      const existing = current.find((w) => w.page === targetPage);
      if (existing) {
        setActiveDesktopWindowId(existing.id);
        return current.map((w) =>
          w.id === existing.id
            ? {
                ...w,
                minimized: false,
                maximized: options?.maximize ? true : w.maximized,
                zIndex: nextZ,
              }
            : w,
        );
      }
      const stage = desktopStageRef.current;
      const remembered = desktopWindowMemoryRef.current[targetPage];
      const bounds = remembered
        ? clampWindowBounds(remembered, stage)
        : computeCascadeBounds(current.length, stage);
      const id = `${targetPage}-${Date.now()}`;
      setActiveDesktopWindowId(id);
      return [
        ...current,
        {
          id,
          page: targetPage,
          title: meta.label,
          icon: meta.icon,
          ...bounds,
          minimized: false,
          maximized: options?.maximize ? true : Boolean(remembered?.maximized),
          zIndex: nextZ,
          zoom: remembered?.zoom ?? 1,
        },
      ];
    });
  };

  const focusDesktopWindow = (id: string) => {
    setActiveDesktopWindowId(id);
    setDesktopWindows((current) => {
      const maxZ = current.reduce((max, w) => Math.max(max, w.zIndex), desktopZRef.current);
      const target = current.find((w) => w.id === id);
      if (!target) return current;
      if (!target.minimized && target.zIndex >= maxZ && maxZ > 0) {
        return current;
      }
      const nextZ = maxZ + 1;
      desktopZRef.current = nextZ;
      return current.map((w) =>
        w.id === id ? { ...w, minimized: false, zIndex: nextZ } : w,
      );
    });
  };

  useEffect(() => {
    if (!desktopMode || !activeDesktopWindowId) return;
    const activeWin = desktopWindows.find((w) => w.id === activeDesktopWindowId);
    if (activeWin && activeWin.page !== page) {
      setPage(activeWin.page);
    }
  }, [desktopMode, activeDesktopWindowId, desktopWindows, page]);

  const pickTopVisibleWindowId = (list: DesktopWindow[]) => {
    const visible = list.filter((w) => !w.minimized);
    if (!visible.length) return null;
    return visible.reduce((best, cur) => (cur.zIndex > best.zIndex ? cur : best)).id;
  };

  const closeDesktopWindow = (id: string) => {
    setDesktopWindows((current) => {
      const next = current.filter((w) => w.id !== id);
      setActiveDesktopWindowId((prev) =>
        prev === id ? pickTopVisibleWindowId(next) : prev,
      );
      return next;
    });
  };

  const closeOtherDesktopWindows = (id: string) => {
    setDesktopWindows((current) => {
      const keep = current.find((w) => w.id === id);
      if (!keep) return current;
      setActiveDesktopWindowId(keep.minimized ? null : keep.id);
      return [keep];
    });
  };

  const closeAllDesktopWindows = () => {
    setDesktopWindows([]);
    setActiveDesktopWindowId(null);
  };

  const minimizeDesktopWindow = (id: string) => {
    setDesktopWindows((current) => {
      const next = current.map((w) =>
        w.id === id ? { ...w, minimized: true } : w,
      );
      setActiveDesktopWindowId((prev) =>
        prev === id ? pickTopVisibleWindowId(next) : prev,
      );
      return next;
    });
  };

  const toggleMaximizeDesktopWindow = (id: string) => {
    setActiveDesktopWindowId(id);
    setDesktopWindows((current) => {
      const maxZ = current.reduce((max, w) => Math.max(max, w.zIndex), desktopZRef.current);
      const nextZ = maxZ + 1;
      desktopZRef.current = nextZ;
      return current.map((w) =>
        w.id === id
          ? { ...w, maximized: !w.maximized, minimized: false, zIndex: nextZ }
          : w,
      );
    });
  };

  const zoomDesktopWindow = (id: string, zoom: number) => {
    const nextZoom = clampWindowZoom(zoom);
    setDesktopWindows((current) =>
      current.map((w) => (w.id === id ? { ...w, zoom: nextZoom } : w)),
    );
  };

  const updateDesktopWindowBounds = (
    id: string,
    bounds: DesktopWindowBounds,
  ) => {
    setDesktopWindows((current) =>
      current.map((w) => (w.id === id ? { ...w, ...bounds } : w)),
    );
  };

  const restoreAndMoveDesktopWindow = (
    id: string,
    bounds: DesktopWindowBounds,
  ) => {
    setActiveDesktopWindowId(id);
    setDesktopWindows((current) => {
      const maxZ = current.reduce((max, w) => Math.max(max, w.zIndex), desktopZRef.current);
      const nextZ = maxZ + 1;
      desktopZRef.current = nextZ;
      return current.map((w) =>
        w.id === id
          ? { ...w, ...bounds, maximized: false, minimized: false, zIndex: nextZ }
          : w,
      );
    });
  };

  const snapDesktopWindow = (
    id: string,
    zone: Exclude<SnapZone, null>,
    stage: StageSize,
  ) => {
    setActiveDesktopWindowId(id);
    setDesktopWindows((current) => {
      const maxZ = current.reduce((max, w) => Math.max(max, w.zIndex), desktopZRef.current);
      const nextZ = maxZ + 1;
      desktopZRef.current = nextZ;
      if (zone === "maximize") {
        return current.map((w) =>
          w.id === id
            ? { ...w, maximized: true, minimized: false, zIndex: nextZ }
            : w,
        );
      }
      const bounds = computeSnapBounds(zone, stage);
      return current.map((w) =>
        w.id === id
          ? { ...w, ...bounds, maximized: false, minimized: false, zIndex: nextZ }
          : w,
      );
    });
  };

  const minimizeAllDesktopWindows = () => {
    setDesktopWindows((current) => current.map((w) => ({ ...w, minimized: true })));
    setActiveDesktopWindowId(null);
  };

  const restoreAllDesktopWindows = () => {
    setDesktopWindows((current) => {
      const next = current.map((w) => ({ ...w, minimized: false }));
      const topId = pickTopVisibleWindowId(next);
      setActiveDesktopWindowId(topId);
      const topWin = next.find((w) => w.id === topId);
      if (topWin) setPage(topWin.page);
      return next;
    });
  };

  const cascadeDesktopWindows = (stage: StageSize = desktopStageRef.current) => {
    setDesktopWindows((current) =>
      current.map((w, index) => {
        desktopZRef.current += 1;
        const bounds = computeCascadeBounds(index, stage);
        return {
          ...w,
          minimized: false,
          maximized: false,
          ...bounds,
          zIndex: desktopZRef.current,
        };
      }),
    );
  };

  const tileDesktopWindows = (stage: StageSize = desktopStageRef.current) => {
    setDesktopWindows((current) => {
      if (!current.length) return current;
      const layout = computeTileLayout(current.length, stage);
      return current.map((w, index) => ({
        ...w,
        minimized: false,
        maximized: false,
        ...layout[index],
      }));
    });
  };

  const handleDesktopStageResize = (stage: StageSize) => {
    desktopStageRef.current = stage;
    setDesktopWindows((current) =>
      current.map((w) => {
        if (w.maximized) return w;
        const clamped = clampWindowBounds(w, stage);
        if (
          clamped.x === w.x &&
          clamped.y === w.y &&
          clamped.width === w.width &&
          clamped.height === w.height
        ) {
          return w;
        }
        return { ...w, ...clamped };
      }),
    );
  };

  const setDesktopMode = (enabled: boolean) => {
    setDesktopModeState(enabled);
    saveDesktopMode(enabled);
    if (enabled && desktopInitializedRef.current && desktopWindows.length === 0) {
      openDesktopWindow(page);
    }
  };

  const commitNavigation = (
    nextPage: Page,
    options?: { maximize?: boolean },
  ) => {
    setPage(nextPage);
    setQuery("");
    setPageSwitcherOpen(false);
    setPaletteOpen(false);
    setHistory((current) => [...current.slice(0, historyIndex + 1), nextPage]);
    setHistoryIndex((current) => current + 1);
    if (desktopMode) {
      openDesktopWindow(nextPage, options);
    }
  };
  const desktopInitializedRef = useRef(false);
  useEffect(() => {
    if (session && desktopMode && !desktopInitializedRef.current) {
      desktopInitializedRef.current = true;
      if (desktopWindows.length === 0) {
        const snapshot = readDesktopWorkspaceSnapshot(desktopStageRef.current);
        const isAdministrator = session.isAdministrator === true;
        const permitted = snapshot.windows.filter((w) => {
          if (companySetupNeeded && w.page !== "company") return false;
          if (!adminToolsPasswordConfigured && isAdministrator && w.page !== "company") {
            return false;
          }
          if (["settings", "keybindings", "search"].includes(w.page)) return true;
          if (w.page === "company" || w.page === "users" || w.page === "database") {
            return isAdministrator;
          }
          return hasPagePermission(session.permissions, w.page);
        });
        if (permitted.length > 0) {
          let maxZ = desktopZRef.current;
          const restored: DesktopWindow[] = permitted.map((w, index) => {
            const meta = resolveDesktopMeta(w.page);
            maxZ = Math.max(maxZ, w.zIndex);
            return {
              id: `${w.page}-${Date.now()}-${index}`,
              page: w.page,
              title: meta.label,
              icon: meta.icon,
              x: w.x,
              y: w.y,
              width: w.width,
              height: w.height,
              minimized: w.minimized,
              maximized: w.maximized,
              zIndex: w.zIndex,
              zoom: w.zoom ?? 1,
            };
          });
          desktopZRef.current = maxZ + 1;
          setDesktopWindows(restored);
          const preferredActive = restored.find(
            (w) => w.page === snapshot.activePage && !w.minimized,
          );
          const fallbackActive = pickTopVisibleWindowId(restored);
          const nextActiveId = preferredActive?.id ?? fallbackActive;
          setActiveDesktopWindowId(nextActiveId);
          const activeWin = restored.find((w) => w.id === nextActiveId);
          if (activeWin) setPage(activeWin.page);
        } else {
          openDesktopWindow(page);
        }
      }
    }
    if (!session) {
      desktopInitializedRef.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, desktopMode]);

  useEffect(() => {
    if (!session || !desktopInitializedRef.current) return;
    const nextMemory: DesktopWindowMemory = { ...desktopWindowMemoryRef.current };
    for (const w of desktopWindows) {
      nextMemory[w.page] = {
        x: w.x,
        y: w.y,
        width: w.width,
        height: w.height,
        maximized: w.maximized,
        zoom: w.zoom ?? 1,
      };
    }
    desktopWindowMemoryRef.current = nextMemory;
    saveDesktopWindowMemory(nextMemory);

    const activeWin = desktopWindows.find((w) => w.id === activeDesktopWindowId);
    saveDesktopWorkspaceSnapshot({
      windows: desktopWindows.map((w) => ({
        page: w.page,
        x: w.x,
        y: w.y,
        width: w.width,
        height: w.height,
        minimized: w.minimized,
        maximized: w.maximized,
        zIndex: w.zIndex,
        zoom: w.zoom ?? 1,
      })),
      activePage: activeWin?.page ?? null,
    });
  }, [session, desktopWindows, activeDesktopWindowId]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === DESKTOP_MODE_KEY) {
        setDesktopModeState(readDesktopMode());
      } else if (event.key === DESKTOP_WINDOW_MEMORY_KEY) {
        desktopWindowMemoryRef.current = readDesktopWindowMemory(desktopStageRef.current);
      } else if (event.key === DESKTOP_WINDOWS_KEY && session) {
        const snapshot = readDesktopWorkspaceSnapshot(desktopStageRef.current);
        let maxZ = desktopZRef.current;
        setDesktopWindows(
          snapshot.windows.map((w, index) => {
            const meta = resolveDesktopMeta(w.page);
            maxZ = Math.max(maxZ, w.zIndex);
            return {
              id: `${w.page}-sync-${index}`,
              page: w.page,
              title: meta.label,
              icon: meta.icon,
              x: w.x,
              y: w.y,
              width: w.width,
              height: w.height,
              minimized: w.minimized,
              maximized: w.maximized,
              zIndex: w.zIndex,
              zoom: w.zoom ?? 1,
            };
          }),
        );
        desktopZRef.current = maxZ + 1;
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  const navigate = (nextPage: Page, options?: { maximize?: boolean }) => {
    const isAdministrator = session?.isAdministrator === true;
    if (nextPage === "company" && !isAdministrator) {
      toast.error("Only an administrator can open Company Profile");
      return;
    }
    if (companySetupNeeded && nextPage !== "company") {
      toast.info(
        isAdministrator
          ? "Finish company profile setup before using the office workspace"
          : "Company setup is incomplete. Ask an administrator to finish setup.",
      );
      if (isAdministrator) setPage("company");
      return;
    }
    if (
      nextPage !== "company" &&
      !adminToolsPasswordConfigured &&
      session?.isAdministrator
    ) {
      setPage("company");
      toast.info("Set an administrator password in Company Profile first");
      return;
    }
    if (
      (nextPage === "users" || nextPage === "database") &&
      !session?.isAdministrator
    ) {
      toast.error("Only an administrator can open this page");
      return;
    }
    if (
      !["settings", "keybindings"].includes(nextPage) &&
      nextPage !== "search" &&
      !(nextPage === "users" ||
      nextPage === "database" ||
      nextPage === "company"
        ? isAdministrator
        : session && hasPagePermission(session.permissions, nextPage))
    ) {
      toast.error("Your account does not have access to that page");
      return;
    }
    if (
      (nextPage === "users" || nextPage === "database") &&
      !canOpenAdminTools()
    ) {
      setPendingAdminPage(nextPage);
      setPendingHistoryIndex(null);
      setAdminToolsPasswordInput("");
      setAdminToolsPromptOpen(true);
      return;
    }
    commitNavigation(nextPage, options);
  };
  const openGlobalSearch = () => {
    navigate("search");
    requestAnimationFrame(() => {
      const input = document.querySelector<HTMLInputElement>(
        "input[data-global-search]",
      );
      if (!input || !input.getClientRects().length || input.disabled) return;
      input.focus();
      input.select();
    });
  };
  const visitHistory = (next: number) => {
    const target = history[next];
    if (target === "company" && !session?.isAdministrator) {
      setPage("home");
      toast.error("Only an administrator can open Company Profile");
      return;
    }
    if ((target === "users" || target === "database") && !canOpenAdminTools()) {
      setPendingAdminPage(target);
      setPendingHistoryIndex(next);
      setAdminToolsPasswordInput("");
      setAdminToolsPromptOpen(true);
      return;
    }
    setHistoryIndex(next);
    setPage(target);
    setQuery("");
    if (desktopMode) {
      openDesktopWindow(target);
    }
  };
  const goBack = () => {
    if (historyIndex > 0) visitHistory(historyIndex - 1);
  };
  const goForward = () => {
    if (historyIndex < history.length - 1) visitHistory(historyIndex + 1);
  };

  async function unlockAdminTools(event: React.FormEvent) {
    event.preventDefault();
    setAdminToolsVerifying(true);
    try {
      const result = await officeBridge.security.unlockAdminTools(
        adminToolsPasswordInput,
      );
      setAdminToolsUnlockedUntil(result.expiresAt);
      setAdminToolsPromptOpen(false);
      setAdminToolsPasswordInput("");
      const target = pendingAdminPage;
      if (target) {
        if (pendingHistoryIndex !== null) {
          setHistoryIndex(pendingHistoryIndex);
          setPage(target);
          setQuery("");
        } else commitNavigation(target);
      }
      setPendingAdminPage(null);
      setPendingHistoryIndex(null);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not unlock admin-only pages",
      );
    } finally {
      setAdminToolsVerifying(false);
    }
  }

  function cancelAdminToolsPrompt() {
    if ((page === "users" || page === "database") && !canOpenAdminTools())
      setPage("home");
    setAdminToolsPromptOpen(false);
    setAdminToolsPasswordInput("");
    setPendingAdminPage(null);
    setPendingHistoryIndex(null);
  }

  useEffect(() => {
    if (!adminToolsUnlockedUntil) return;
    const timer = setTimeout(
      () => {
        setAdminToolsUnlockedUntil(null);
        setPage((current) =>
          current === "users" || current === "database" ? "home" : current,
        );
        toast.info("Admin-only page access has locked again");
      },
      Math.max(0, adminToolsUnlockedUntil - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [adminToolsUnlockedUntil]);

  useEffect(() => {
    if (!session || (page !== "users" && page !== "database")) return;
    if (!session.isAdministrator) {
      setPage("home");
      return;
    }
    if (!adminToolsPasswordConfigured) {
      setPage("company");
      return;
    }
    if (adminToolsUnlockedUntil && adminToolsUnlockedUntil > Date.now()) return;
    setPendingAdminPage(page);
    setPendingHistoryIndex(null);
    setAdminToolsPasswordInput("");
    setAdminToolsPromptOpen(true);
  }, [page, session, adminToolsPasswordConfigured, adminToolsUnlockedUntil]);

  useEffect(() => {
    if (!session || page !== "company" || session.isAdministrator) return;
    setPage("home");
    toast.error("Only an administrator can open Company Profile");
  }, [page, session]);

  const nav = [
    { id: "home" as const, label: "Home", icon: "home" as Mdl2GlyphName },
    { id: "company" as const, label: "Company Profile", icon: "building" as Mdl2GlyphName },
    { id: "accounts" as const, label: "Chart of Accounts", icon: "bank" as Mdl2GlyphName },
    { id: "items" as const, label: "Chart of Items", icon: "package" as Mdl2GlyphName },
    { id: "rateList" as const, label: "Rate List", icon: "calculator" as Mdl2GlyphName },
    { id: "locations" as const, label: "Locations", icon: "mapPin" as Mdl2GlyphName },
    { id: "transfer" as const, label: "Transfer", icon: "arrowLeftRight" as Mdl2GlyphName },
    { id: "pendingGoods" as const, label: "Pending Goods", icon: "archive" as Mdl2GlyphName },
    { id: "cheques" as const, label: "Cheque Receipt", icon: "walletCards" as Mdl2GlyphName },
    { id: "payment" as const, label: "Payment / Receipt", icon: "paymentCards" as Mdl2GlyphName },
    {
      id: "purchase" as const,
      label: "Purchase Challans",
      icon: "download" as Mdl2GlyphName,
    },
    { id: "sale" as const, label: "Sale Challans", icon: "upload" as Mdl2GlyphName },
    { id: "reports" as const, label: "Reports", icon: "report" as Mdl2GlyphName },
    { id: "users" as const, label: "User Rights", icon: "permissions" as Mdl2GlyphName },
    { id: "audit" as const, label: "Audit Log", icon: "history" as Mdl2GlyphName },
    { id: "database" as const, label: "Database Tools", icon: "database" as Mdl2GlyphName },
    { id: "settings" as const, label: "Settings", icon: "settings" as Mdl2GlyphName },
    { id: "manual" as const, label: "Manual", icon: "bookOpen" as Mdl2GlyphName },
    { id: "keybindings" as const, label: "Keybindings", icon: "keyboard" as Mdl2GlyphName },
  ];

  if (authLoading)
    return (
      <div className="flex h-svh min-h-0 flex-col overflow-hidden bg-canvas text-canvas-foreground">
        <TitleBar tall />
        <div className="grid min-h-0 flex-1 place-items-center text-sm text-muted-foreground">
          Checking sign-in…
        </div>
      </div>
    );
  if (!session)
    return (
      <div className="flex h-svh min-h-0 flex-col overflow-hidden bg-canvas text-canvas-foreground">
        <TitleBar tall />
        <SignInPage
          setup={!hasUsers}
          connection={officeConnection}
          onInstallationAuthorized={(status) => {
            setHasUsers(status.hasUsers);
            setCompanySetupNeeded(!status.hasCompanyProfile);
            setAdminToolsPasswordConfigured(status.hasAdminToolsPassword);
            setCompanyProfile(status.companyProfile || null);
          }}
          onSuccess={(value) => {
            setSession(value);
            setHasUsers(true);
            setPage(
              value.isAdministrator &&
                (companySetupNeeded || !adminToolsPasswordConfigured)
                ? "company"
                : "home",
            );
          }}
        />
      </div>
    );

  const isAdministrator = session.isAdministrator;
  const adminToolsUnlocked =
    adminToolsUnlockedUntil !== null && adminToolsUnlockedUntil > Date.now();
  const permittedNav = nav.filter(({ id }) =>
    id === "users" || id === "database" || id === "company"
      ? isAdministrator
      : id === "settings" ||
        id === "keybindings" ||
        hasPagePermission(session.permissions, id),
  ).sort((a, b) => a.label.localeCompare(b.label));
  const searchableRecords: SearchRecord[] = [
    ...accounts.map((row) => ({
      page: "accounts" as const,
      title: `${row.code} — ${row.description}`,
      detail: "Chart of Accounts",
      kind: "account",
      fields: {
        code: row.code,
        description: row.description,
        parent: row.parentCode ?? "",
      },
    })),
    ...items.map((row) => ({
      page: "items" as const,
      title: `${row.code} — ${row.description}`,
      detail: `Item`,
      kind: "item",
      fields: {
        code: row.code,
        description: row.description,
        unit: row.unit,
      },
    })),
    ...challans.map((row) => ({
      page: row.type === "PURCHASE" ? ("purchase" as const) : ("sale" as const),
      title: `${row.number} — ${row.party}`,
      detail: `${row.type} challan · ${formatDate(row.date)}`,
      kind: `${row.type.toLowerCase()}-challan`,
      fields: {
        number: row.number,
        date: row.date,
        party: row.party,
        location: row.location,
        total: String(row.total),
        type: row.type,
      },
    })),
    ...cheques.map((row) => ({
      page: "cheques" as const,
      title: `${row.number} — ${row.party}`,
      detail: `Cheque · ${row.status} · ${formatDate(row.date)}`,
      kind: "cheque",
      fields: {
        number: row.number,
        checkNumber: row.checkNumber ?? "",
        party: row.party,
        date: row.date,
        status: row.status,
        amount: String(row.amount),
      },
    })),
    ...vouchers
      .filter((row) => ["PAYMENT", "RECEIPT"].includes(row.type))
      .map((row) => {
        return {
          page: "payment" as const,
          title: `${row.number} — ${row.narration || row.type}`,
          detail: `${row.type} · ${formatDate(row.date)}`,
          kind: "payment-voucher",
          fields: {
            number: row.number,
            type: row.type,
            date: row.date,
            reference: row.reference,
            narration: row.narration,
            account: row.lines.map((line) => line.accountCode).join(" "),
            amount: row.lines.map((line) => line.debit + line.credit).join(" "),
            chequeNumber: [
              row.chequeNumber ?? "",
              ...row.lines.map((line) => line.chequeNumber ?? ""),
            ].join(" "),
            paymentMethod: row.lines
              .map((line) => line.paymentMethod ?? "")
              .join(" "),
          },
        };
      }),
    ...stockMovements
      .filter((row) => row.type.startsWith("TRANSFER"))
      .map((row) => ({
        page: "transfer" as const,
        title: `${row.document} — ${row.itemCode}`,
        detail: `Stock transfer · ${row.location} · ${formatDate(row.date)}`,
        kind: "transfer",
        fields: {
          number: row.document,
          item: row.itemCode,
          location: row.location,
          date: row.date,
          type: row.type,
          quantity: String(row.quantity),
        },
      })),
  ].filter((row) =>
    hasPagePermission(session.permissions, row.page),
  );
  const searchPageRecords = searchResultsQuery.trim()
    ? searchableRecords
        .map((row, index) => ({
          row,
          index,
          score: recordSearchScore(row, searchResultsQuery),
        }))
        .filter(
          (
            match,
          ): match is { row: SearchRecord; index: number; score: number } =>
            match.score !== null,
        )
        .sort((a, b) => a.score - b.score || a.index - b.index)
        .map(({ row }) => row)
    : [];
  const searchResultGroups = [
    { key: "accounts", label: "Accounts", kinds: ["account"] },
    { key: "items", label: "Chart of Items", kinds: ["item"] },
    {
      key: "challans",
      label: "Challans",
      kinds: ["purchase-challan", "sale-challan"],
    },
    { key: "payments", label: "Payments / Receipts", kinds: ["payment-voucher"] },
    { key: "cheques", label: "Cheques", kinds: ["cheque"] },
    {
      key: "stock",
      label: "Stock activity",
      kinds: ["transfer"],
    },
  ].map((group) => ({
    ...group,
    records: searchPageRecords.filter((record) =>
      group.kinds.includes(record.kind),
    ),
  }));
  const visibleSearchGroups =
    searchResultKind === "all"
      ? searchResultGroups.filter((group) => group.records.length > 0)
      : searchResultGroups.filter(
          (group) => group.key === searchResultKind && group.records.length > 0,
        );
  const inspectSearchRecord = (
    record: SearchRecord,
    returnToPalette = false,
  ) => {
    if (record.kind === "account" && record.fields.code) {
      openInspectRecord(
        { kind: "account", code: record.fields.code },
        { returnToPalette },
      );
    } else if (record.kind === "item" && record.fields.code) {
      openInspectRecord(
        { kind: "item", code: record.fields.code },
        { returnToPalette },
      );
    } else if (
      (record.kind === "purchase-challan" || record.kind === "sale-challan") &&
      record.fields.number
    ) {
      openInspectRecord(
        { kind: "challan", number: record.fields.number },
        { returnToPalette },
      );
    } else if (record.kind === "payment-voucher" && record.fields.number) {
      openInspectRecord(
        { kind: "voucher", number: record.fields.number },
        { returnToPalette },
      );
    } else if (record.kind === "cheque" && record.fields.number) {
      openInspectRecord(
        { kind: "cheque", number: record.fields.number },
        { returnToPalette },
      );
    } else {
      navigate(record.page);
    }
  };
  const renderSearchResult = (record: SearchRecord) => (
    <Button
      key={`${record.page}-${record.title}`}
      data-nav-page={record.page}
      data-nav-label={record.title}
      variant="ghost"
      className="h-auto w-full justify-start rounded-none px-4 py-3 text-left hover:bg-muted/60"
      onClick={() => inspectSearchRecord(record)}
    >
      <Mdl2Icon name="search" className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-foreground">
          <HighlightedText text={record.title} query={searchResultsQuery} />
        </span>
        <span className="mt-0.5 block truncate text-sm text-muted-foreground">
          <HighlightedText text={record.detail} query={searchResultsQuery} />
        </span>
      </span>
      <Badge variant="outline" className="hidden shrink-0 sm:inline-flex">
        {record.kind.replaceAll("-", " ")}
      </Badge>
      <Mdl2Icon name="arrowRight" className="size-4 shrink-0 text-muted-foreground" />
    </Button>
  );
  const recordRecentPaletteCommand = (id: string) => {
    setRecentPaletteIds((current) => {
      const next = [id, ...current.filter((entry) => entry !== id)].slice(0, 6);
      try {
        window.localStorage.setItem(
          "tradeledger-recent-commands",
          JSON.stringify(next),
        );
      } catch {
        // Ignore storage errors in restricted environments.
      }
      return next;
    });
  };
  const jumpAndCreate = (targetPage: Page) => {
    setPaletteOpen(false);
    if (page !== targetPage) {
      navigate(targetPage);
    }
    window.setTimeout(() => {
      [
        ...document.querySelectorAll<HTMLButtonElement>(
          "button[data-operator-new]",
        ),
      ]
        .find((node) => node.getClientRects().length > 0 && !node.disabled)
        ?.click();
    }, 60);
  };
  const copyToClipboard = (value: string, label: string) => {
    setPaletteOpen(false);
    void navigator.clipboard
      ?.writeText(value)
      .then(() => toast.success(`Copied ${label}: ${value}`))
      .catch(() => toast.error("Could not copy to clipboard"));
  };

  const parsedPalette = parsePaletteInput(paletteQuery);
  const paletteMode = parsedPalette.mode;
  const effectivePaletteQuery = parsedPalette.query;
  const paletteMath =
    paletteMode === "calc" || paletteMode === "all"
      ? evaluatePaletteMath(effectivePaletteQuery)
      : null;

  const scorePaletteItem = (label: string, keywords = "") => {
    if (!effectivePaletteQuery.trim()) return 0;
    const labelScore = fuzzyScoreText(label, effectivePaletteQuery);
    const fullScore = fuzzyScoreText(`${label} ${keywords}`, effectivePaletteQuery);
    if (labelScore === null && fullScore === null) return null;
    if (labelScore !== null && fullScore !== null) {
      return Math.min(labelScore, fullScore + 5);
    }
    return labelScore ?? (fullScore !== null ? fullScore + 5 : null);
  };

  type PaletteActionEntry = {
    id: string;
    label: string;
    keywords: string;
    icon: React.ComponentProps<typeof Mdl2Icon>["name"];
    shortcut?: string;
    badge?: string;
    run: () => void;
  };

  const paletteActions: PaletteActionEntry[] = [
    {
      id: "action:global-search",
      label: "Global record search",
      keywords: "records find all parties items challans cheques vouchers",
      icon: "search",
      shortcut: "Ctrl+Shift+F",
      run: () => {
        setPaletteOpen(false);
        openGlobalSearch();
      },
    },
    {
      id: "action:switch-page",
      label: "Switch page",
      keywords: "navigate go to page quick open",
      icon: "menu",
      shortcut: "Ctrl+P",
      run: () => {
        setPaletteOpen(false);
        setPageSwitcherQuery("");
        setPageSwitcherOpen(true);
      },
    },
    {
      id: "action:new-record",
      label: "Create new record on current page",
      keywords: "add new create",
      icon: "add",
      shortcut: "Ctrl+N",
      run: () => {
        setPaletteOpen(false);
        requestAnimationFrame(() =>
          [
            ...document.querySelectorAll<HTMLButtonElement>(
              "button[data-operator-new]",
            ),
          ]
            .find((node) => node.getClientRects().length > 0 && !node.disabled)
            ?.click(),
        );
      },
    },
    {
      id: "action:save-record",
      label: "Save current record",
      keywords: "submit form save",
      icon: "check",
      shortcut: "Ctrl+S",
      run: () => {
        setPaletteOpen(false);
        requestAnimationFrame(() => {
          const dialog = document.activeElement?.closest<HTMLElement>(
            '[aria-modal="true"], [data-slot="dialog-content"], [data-slot="sheet-content"]',
          );
          [
            ...document.querySelectorAll<HTMLButtonElement>(
              "button[data-operator-save]",
            ),
          ]
            .find(
              (node) =>
                node.getClientRects().length > 0 &&
                !node.disabled &&
                (!dialog || dialog.contains(node)),
            )
            ?.click();
        });
      },
    },
    {
      id: "action:focus-search",
      label: "Focus current page filter",
      keywords: "filter search table",
      icon: "search",
      shortcut: "Ctrl+F",
      run: () => {
        setPaletteOpen(false);
        requestAnimationFrame(() => {
          const input = [
            ...document.querySelectorAll<HTMLInputElement>(
              "input[data-operator-search]",
            ),
          ].find((node) => node.getClientRects().length > 0 && !node.disabled);
          input?.focus();
          input?.select();
        });
      },
    },
    ...(hasPagePermission(session.permissions, "sale")
      ? [
          {
            id: "workflow:new-sale",
            label: "New Sale Challan",
            keywords: "create invoice bill sale challan",
            icon: "add" as const,
            badge: "Workflow",
            run: () => jumpAndCreate("sale"),
          },
        ]
      : []),
    ...(hasPagePermission(session.permissions, "purchase")
      ? [
          {
            id: "workflow:new-purchase",
            label: "New Purchase Challan",
            keywords: "create bill purchase challan",
            icon: "add" as const,
            badge: "Workflow",
            run: () => jumpAndCreate("purchase"),
          },
        ]
      : []),
    ...(hasPagePermission(session.permissions, "payment")
      ? [
          {
            id: "workflow:new-payment",
            label: "New Payment / Receipt Voucher",
            keywords: "cash bank receipt payment voucher",
            icon: "add" as const,
            badge: "Workflow",
            run: () => jumpAndCreate("payment"),
          },
        ]
      : []),
    ...(hasPagePermission(session.permissions, "cheques")
      ? [
          {
            id: "workflow:new-cheque",
            label: "New Cheque",
            keywords: "bank cheque deposit",
            icon: "add" as const,
            badge: "Workflow",
            run: () => jumpAndCreate("cheques"),
          },
        ]
      : []),
    ...(hasPagePermission(session.permissions, "accounts")
      ? [
          {
            id: "workflow:new-account",
            label: "New Account / Party",
            keywords: "customer supplier ledger account",
            icon: "add" as const,
            badge: "Workflow",
            run: () => jumpAndCreate("accounts"),
          },
        ]
      : []),
    ...(hasPagePermission(session.permissions, "items")
      ? [
          {
            id: "workflow:new-item",
            label: "New Item",
            keywords: "product stock item rate",
            icon: "add" as const,
            badge: "Workflow",
            run: () => jumpAndCreate("items"),
          },
        ]
      : []),
    ...(hasPagePermission(session.permissions, "transfer")
      ? [
          {
            id: "workflow:new-transfer",
            label: "New Stock Transfer",
            keywords: "godown warehouse transfer stock",
            icon: "add" as const,
            badge: "Workflow",
            run: () => jumpAndCreate("transfer"),
          },
        ]
      : []),
    {
      id: "action:refresh",
      label: "Refresh office data",
      keywords: "reload records sync",
      icon: "refresh",
      shortcut: "F5",
      run: () => {
        setPaletteOpen(false);
        void refresh();
      },
    },
    {
      id: "action:back",
      label: "Go back",
      keywords: "previous page history",
      icon: "arrowLeft",
      shortcut: "Alt+←",
      run: () => {
        setPaletteOpen(false);
        goBack();
      },
    },
    {
      id: "action:forward",
      label: "Go forward",
      keywords: "next page history",
      icon: "arrowRight",
      shortcut: "Alt+→",
      run: () => {
        setPaletteOpen(false);
        goForward();
      },
    },
    {
      id: "action:toggle-theme",
      label:
        resolvedTheme === "dark"
          ? "Switch to light theme"
          : "Switch to dark theme",
      keywords: "appearance colors dark light mode",
      icon: resolvedTheme === "dark" ? "sun" : "moon",
      run: () => {
        setThemeMode(resolvedTheme === "dark" ? "light" : "dark");
        setPaletteOpen(false);
      },
    },
    {
      id: "action:toggle-contrast",
      label:
        contrastMode === "high"
          ? "Disable high contrast"
          : "Enable high contrast",
      keywords: "accessibility contrast visibility",
      icon: "info",
      run: () => {
        setContrastMode(contrastMode === "high" ? "normal" : "high");
        setPaletteOpen(false);
      },
    },
    {
      id: "action:toggle-sidebar",
      label: sidebarPinned ? "Unpin navigation sidebar" : "Pin navigation sidebar",
      keywords: "sidebar layout collapse expand",
      icon: "menu",
      run: () => {
        setSidebarPinned((current) => !current);
        setPaletteOpen(false);
      },
    },
    {
      id: "action:text-scale-default",
      label: "Text size: Default",
      keywords: "font zoom scale",
      icon: "info",
      run: () => {
        setTextScale(106);
        setPaletteOpen(false);
      },
    },
    {
      id: "action:text-scale-large",
      label: "Text size: Large",
      keywords: "font zoom scale bigger",
      icon: "info",
      run: () => {
        setTextScale(120);
        setPaletteOpen(false);
      },
    },
    {
      id: "action:rate-list",
      label: "Open Rate List & Calculator",
      keywords: "rates price calculator",
      icon: "calculator",
      shortcut: "Alt+R",
      run: () => {
        setPaletteOpen(false);
        navigate("rateList");
      },
    },
    {
      id: "action:keybindings",
      label: "View keyboard shortcuts",
      keywords: "help hotkeys keybindings",
      icon: "keyboard",
      shortcut: "F1",
      run: () => {
        setPaletteOpen(false);
        navigate("keybindings");
      },
    },
    {
      id: "action:toggle-desktop-mode",
      label: desktopMode ? "Switch to standard mode" : "Switch to desktop mode",
      keywords: "desktop mode window taskbar start menu workspace",
      icon: desktopMode ? "paneDockLeft" : "desktop",
      run: () => {
        setPaletteOpen(false);
        setDesktopMode(!desktopMode);
      },
    },
    {
      id: "action:about",
      label: "About TradeLedger Office",
      keywords: "version info app",
      icon: "info",
      run: () => {
        setPaletteOpen(false);
        setAboutOpen(true);
      },
    },
    {
      id: "action:reload-app",
      label: "Reload application",
      keywords: "restart window",
      icon: "refresh",
      shortcut: "Ctrl+R",
      run: () => {
        setPaletteOpen(false);
        runMenuAction("reload");
      },
    },
    {
      id: "action:logout",
      label: "Log out",
      keywords: "logout log out sign out switch user",
      icon: "lock",
      run: () => {
        setPaletteOpen(false);
        setConfirmAction("logout");
      },
    },
  ];

  const filteredPaletteActions =
    paletteMode === "all" || paletteMode === "actions"
      ? paletteActions
          .map((action, index) => ({
            action,
            index,
            score: scorePaletteItem(action.label, action.keywords),
          }))
          .filter(
            (
              entry,
            ): entry is {
              action: PaletteActionEntry;
              index: number;
              score: number;
            } => entry.score !== null,
          )
          .sort((a, b) => a.score - b.score || a.index - b.index)
          .map(({ action }) => action)
      : [];

  const filteredPalettePages =
    paletteMode === "all" || paletteMode === "pages"
      ? permittedNav
          .map((item, index) => ({
            item,
            index,
            score: scorePaletteItem(item.label, "page navigation"),
          }))
          .filter(
            (
              entry,
            ): entry is {
              item: (typeof permittedNav)[number];
              index: number;
              score: number;
            } => entry.score !== null,
          )
          .sort((a, b) => a.score - b.score || a.index - b.index)
          .map(({ item }) => item)
      : [];

  const filteredPaletteReports =
    permittedNav.some(({ id }) => id === "reports") &&
    (paletteMode === "all" || paletteMode === "pages")
      ? REPORT_NAMES.map((name, index) => ({
          name,
          label:
            reportNavigationItems.find((report) => report.name === name)
              ?.label ?? name,
          index,
        }))
          .map((report) => ({
            ...report,
            score: scorePaletteItem(report.label, `${report.name} report`),
          }))
          .filter(
            (
              entry,
            ): entry is {
              name: string;
              label: string;
              index: number;
              score: number;
            } => entry.score !== null,
          )
          .sort((a, b) => a.score - b.score || a.index - b.index)
      : [];

  const paletteRecords = (() => {
    if (paletteMode === "actions" || paletteMode === "pages" || paletteMode === "calc") {
      return [];
    }
    const pool =
      paletteMode === "accounts"
        ? searchableRecords.filter((record) => record.kind === "account")
        : paletteMode === "items"
          ? searchableRecords.filter((record) => record.kind === "item")
          : effectivePaletteQuery.trim().length >= 2
            ? searchableRecords
            : [];
    if (!effectivePaletteQuery.trim()) {
      return pool.slice(0, 12);
    }
    return pool
      .map((row, index) => ({
        row,
        index,
        score: recordSearchScore(row, effectivePaletteQuery),
      }))
      .filter(
        (
          match,
        ): match is { row: SearchRecord; index: number; score: number } =>
          match.score !== null,
      )
      .sort((a, b) => a.score - b.score || a.index - b.index)
      .slice(0, paletteMode === "all" ? 8 : 15)
      .map(({ row }) => row);
  })();

  const recentPaletteActions =
    paletteMode === "all" && !effectivePaletteQuery.trim()
      ? recentPaletteIds
          .map((id) => paletteActions.find((action) => action.id === id))
          .filter((action): action is PaletteActionEntry => Boolean(action))
          .slice(0, 4)
      : [];

  const switcherPages = (() => {
    const q = pageSwitcherQuery.trim();
    if (!q) {
      const recentOrder = new Map<Page, number>();
      for (let i = history.length - 1; i >= 0; i--) {
        const p = history[i];
        if (!recentOrder.has(p)) recentOrder.set(p, history.length - 1 - i);
      }
      return [...permittedNav].sort((a, b) => {
        const aRank = recentOrder.get(a.id) ?? Number.MAX_SAFE_INTEGER;
        const bRank = recentOrder.get(b.id) ?? Number.MAX_SAFE_INTEGER;
        if (aRank !== bRank) return aRank - bRank;
        return 0;
      });
    }
    return permittedNav
      .map((item, index) => ({
        item,
        index,
        score: fuzzyScoreText(item.label, q),
      }))
      .filter(
        (
          entry,
        ): entry is {
          item: (typeof permittedNav)[number];
          index: number;
          score: number;
        } => entry.score !== null,
      )
      .sort((a, b) => a.score - b.score || a.index - b.index)
      .map(({ item }) => item);
  })();

  const filteredItems = items.filter((row) =>
    `${row.code} ${row.description}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const filteredPendingGoods = pendingGoods.filter((row) =>
    `${row.partyName} ${row.brand} ${row.category} ${row.itemCode} ${row.itemName} ${row.quantity}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );

  const runMenuAction = (
    action: Parameters<typeof officeBridge.app.menuAction>[0],
  ) => {
    void officeBridge.app
      .menuAction(action)
      .catch((error) =>
        toast.error(
          error instanceof Error ? error.message : "Menu action failed",
        ),
      );
  };
  const isAllowed = (target: Page) =>
    permittedNav.some(({ id }) => id === target);

  const appContextMenu: ContextMenuDefinition = {
    actions: [
      {
        id: "home",
        label: "Home",
        icon: "home",
        shortcut: "Alt+Home",
        onSelect: () => navigate("home"),
      },
      {
        id: "search",
        label: "Global search",
        icon: "search",
        shortcut: "Ctrl+Shift+F",
        onSelect: openGlobalSearch,
      },
      {
        id: "switch-page",
        label: "Switch page",
        icon: "menu",
        shortcut: "Ctrl+P",
        onSelect: () => {
          setPageSwitcherQuery("");
          setPageSwitcherOpen(true);
        },
      },
      {
        id: "command-palette",
        label: "Command palette",
        icon: "command",
        shortcut: "Ctrl+Shift+P",
        onSelect: () => {
          setPaletteQuery("");
          setPaletteOpen(true);
        },
      },
      {
        id: "keybindings",
        label: "Keybindings",
        icon: "keyboard",
        shortcut: "F1",
        onSelect: () => navigate("keybindings"),
      },
      {
        id: "refresh",
        label: "Refresh data",
        icon: "refresh",
        shortcut: "F5",
        separatorBefore: true,
        disabled: busy,
        onSelect: () => void refresh(),
      },
      {
        id: "reload",
        label: "Reload application",
        icon: "refresh",
        shortcut: "Ctrl+R",
        onSelect: () => runMenuAction("reload"),
      },
      {
        id: "back",
        label: "Back",
        icon: "arrowLeft",
        shortcut: "Alt+←",
        separatorBefore: true,
        disabled: historyIndex === 0,
        onSelect: goBack,
      },
      {
        id: "forward",
        label: "Forward",
        icon: "arrowRight",
        shortcut: "Alt+→",
        disabled: historyIndex >= history.length - 1,
        onSelect: goForward,
      },
    ],
  };

  const searchInGlobal = (term: string) => {
    setSearchResultsQuery(term);
    setSearchResultKind("all");
    openGlobalSearch();
  };

  const contextMenuView: ContextMenuDefinition | null = (() => {
    if (!contextMenu) return null;
    if (contextMenu.kind === "nav") {
      const { page: targetPage, label, report, inPane } = contextMenu;
      const actions: ContextMenuAction[] = [
        {
          id: "open",
          label: "Open",
          icon: "arrowRight",
          onSelect: () => {
            if (report) setSelectedReport(report);
            setMobileNavOpen(false);
            navigate(targetPage);
          },
        },
      ];
      if (inPane) {
        actions.push({
          id: "pin",
          label: sidebarPinned
            ? "Unpin navigation pane"
            : "Pin navigation pane",
          icon: sidebarPinned ? "paneClose" : "paneDockLeft",
          separatorBefore: true,
          onSelect: () => setSidebarPinned((pinned) => !pinned),
        });
      }
      actions.push({
        id: "copy-name",
        label: "Copy name",
        icon: "copy",
        separatorBefore: !inPane,
        onSelect: () => void copyText(label),
      });
      return { label, headerIcon: "menu", actions };
    }
    if (contextMenu.kind === "table-head") {
      return buildTableHeadMenu(contextMenu.th);
    }
    if (contextMenu.kind === "table-summary") {
      return (
        buildTableSummaryMenu(contextMenu.row, contextMenu.cell) ??
        appContextMenu
      );
    }
    if (contextMenu.kind === "row") {
      return (
        buildRecordRowMenu(contextMenu.row, contextMenu.cell) ??
        appContextMenu
      );
    }
    if (contextMenu.kind === "table-container") {
      return (
        buildTableContainerMenu(contextMenu.container) ?? appContextMenu
      );
    }
    if (contextMenu.kind === "text") {
      return buildTextMenu(contextMenu.target, (command) =>
        runMenuAction(command),
      );
    }
    if (contextMenu.kind === "selection") {
      return buildSelectionMenu(contextMenu.text, {
        onSearch: searchInGlobal,
        onSelectAll: () => runMenuAction("selectAll"),
      });
    }
    if (contextMenu.kind === "link") {
      return buildLinkMenu(contextMenu.link);
    }
    if (contextMenu.kind === "badge") {
      return (
        buildBadgeMenu(contextMenu.badge, searchInGlobal) ?? appContextMenu
      );
    }
    if (contextMenu.kind === "page-header") {
      return buildPageHeaderMenu(contextMenu.header, {
        pageTitle: pageNames[page],
        busy,
        canGoBack: historyIndex > 0,
        canGoForward: historyIndex < history.length - 1,
        onRefresh: () => void refresh(),
        onBack: goBack,
        onForward: goForward,
      });
    }
    if (contextMenu.kind === "card") {
      return buildCardMenu(contextMenu.card, {
        busy,
        onRefresh: () => void refresh(),
        onHome: () => navigate("home"),
        isHome: page === "home",
      });
    }
    if (contextMenu.kind === "chrome") {
      return buildChromeMenu({
        sidebarPinned,
        onToggleSidebar: () => setSidebarPinned((pinned) => !pinned),
        themeMode,
        onThemeChange: setThemeMode,
        busy,
        onRefresh: () => void refresh(),
        onReload: () => runMenuAction("reload"),
        onKeybindings: () => navigate("keybindings"),
        onSettings: isAllowed("settings")
          ? () => navigate("settings")
          : undefined,
      });
    }
    if (contextMenu.kind === "dialog") {
      return buildDialogMenu(contextMenu.dialog);
    }
    return appContextMenu;
  })();

  const renderPageContent = (targetPage: Page) => (
    <>
              {targetPage === "home" && (
                <DashboardPage
                  dashboard={dashboard}
                  onNavigate={navigate}
                  allowedPages={permittedNav.map(({ id }) => id)}
                  username={session.username}
                  accounts={accounts}
                  items={items}
                  challans={challans}
                  cheques={cheques}
                  pendingGoods={pendingGoods}
                  onSelectReport={setSelectedReport}
                  onInspectRecord={openInspectRecord}
                />
              )}
              {targetPage === "search" && (
                <section className="win10-page flex flex-col gap-4">
                  <PageHeader
                    title="Global search"
                    description={
                      searchResultsQuery
                        ? `Matches for “${searchResultsQuery}”. Select a result to open its section.`
                        : "Search across the records your account can access."
                    }
                    actions={
                      <div className="relative w-full sm:w-80">
                        <Mdl2Icon name="search" className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          data-operator-search
                          data-global-search
                          title="Focus search (Ctrl+F)"
                          className="pl-9"
                          aria-label="Search all records"
                          placeholder="Name, number, party, or filter"
                          value={searchResultsQuery}
                          onChange={(event) => {
                            setSearchResultsQuery(event.target.value);
                            setSearchResultKind("all");
                          }}
                        />
                      </div>
                    }
                  />
                  {searchResultsQuery.trim() ? (
                    <>
                      <p className="text-sm text-muted-foreground">
                        {searchPageRecords.length}{" "}
                        {searchPageRecords.length === 1 ? "result" : "results"}
                      </p>
                      {searchPageRecords.length ? (
                        <>
                          <div
                            className="flex flex-wrap gap-2 border-b border-border/70 pb-3"
                            role="toolbar"
                            aria-label="Filter results by type"
                          >
                            <Button
                              size="sm"
                              variant={
                                searchResultKind === "all"
                                  ? "secondary"
                                  : "outline"
                              }
                              aria-pressed={searchResultKind === "all"}
                              onClick={() => setSearchResultKind("all")}
                            >
                              All{" "}
                              <span className="ml-1 tabular-nums text-muted-foreground">
                                {searchPageRecords.length}
                              </span>
                            </Button>
                            {searchResultGroups.map((group) => (
                              <Button
                                key={group.key}
                                size="sm"
                                variant={
                                  searchResultKind === group.key
                                    ? "secondary"
                                    : "outline"
                                }
                                aria-pressed={searchResultKind === group.key}
                                disabled={!group.records.length}
                                onClick={() => setSearchResultKind(group.key)}
                              >
                                {group.label}
                                <span className="ml-1 tabular-nums text-muted-foreground">
                                  {group.records.length}
                                </span>
                              </Button>
                            ))}
                          </div>
                          <div className="flex flex-col gap-4">
                            {visibleSearchGroups.map((group) => (
                              <section
                                key={group.key}
                                aria-labelledby={`search-group-${group.key}`}
                                className="search-result-surface overflow-hidden rounded-md border bg-card"
                              >
                                <header className="flex items-center justify-between gap-3 border-b bg-muted/35 px-4 py-3">
                                  <h2
                                    id={`search-group-${group.key}`}
                                    className="text-sm font-semibold"
                                  >
                                    {group.label}
                                  </h2>
                                  <Badge variant="secondary">
                                    {group.records.length}
                                  </Badge>
                                </header>
                                <div className="divide-y">
                                  {group.records.map(renderSearchResult)}
                                </div>
                              </section>
                            ))}
                          </div>
                        </>
                      ) : (
                        <div className="search-result-surface rounded-md border bg-card px-5 py-10 text-center">
                          <p className="font-medium">No matching records</p>
                          <p className="mt-1 text-sm text-muted-foreground">
                            Try a shorter phrase, record number, or a field such
                            as <code>in:party</code>.
                          </p>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="search-result-surface rounded-md border bg-card px-5 py-10 text-center text-sm text-muted-foreground">
                      Enter a term above to search permitted records.
                    </div>
                  )}
                </section>
              )}
              {targetPage === "database" && isAdministrator && adminToolsUnlocked && (
                <Suspense fallback={<PageLoading />}>
                  <DatabaseToolsPage
                    connection={officeConnection}
                    isAdministrator={isAdministrator}
                  />
                </Suspense>
              )}
              {targetPage === "company" && isAdministrator && (
                <CompanyProfilePage
                  profile={companyProfile}
                  onboarding={companySetupNeeded}
                  isAdministrator={isAdministrator}
                  adminToolsPasswordConfigured={adminToolsPasswordConfigured}
                  onSave={async (value, password) => {
                    const saved = await officeBridge.company.save(value);
                    if (password) {
                      await officeBridge.security.configureAdminToolsPassword(
                        password,
                      );
                      setAdminToolsPasswordConfigured(true);
                      setAdminToolsUnlockedUntil(null);
                    }
                    setCompanyProfile(saved);
                    setCompanySetupNeeded(false);
                    await refresh();
                    toast.success(
                      password
                        ? "Company profile and administrator password saved"
                        : "Company profile saved",
                    );
                    if (
                      companySetupNeeded ||
                      (password && !adminToolsPasswordConfigured)
                    ) {
                      setPage("home");
                      setHistory(["home"]);
                      setHistoryIndex(0);
                    }
                  }}
                />
              )}
              {targetPage === "accounts" && (
                <MasterPage
                  title="Chart of Accounts"
                  description="Organize parties and ledger accounts in a parent-child chart."
                >
                  <AccountsTable
                    accounts={accounts}
                    query={query}
                    onSearch={setQuery}
                    onSave={async (value) => {
                      await officeBridge.accounts.save(value);
                      await refresh();
                    }}
                    onDelete={async (code) => {
                      await officeBridge.accounts.remove(code);
                      await refresh();
                    }}
                  />
                </MasterPage>
              )}
              {targetPage === "items" && (
                <MasterPage
                  title="Chart of Items"
                  description="Manage products, rates, and inventory quantities by location."
                >
                  <ItemsTable
                    rows={filteredItems}
                    catalogItems={items}
                    query={query}
                    onSearch={setQuery}
                    itemNames={items.map((item) => item.description)}
                    locations={locations}
                    onCreateLocation={
                      canManageLocations ? createLocationFromEntry : undefined
                    }
                    onDeleteLocation={
                      canManageLocations ? deleteLocationFromEntry : undefined
                    }
                    onRenameLocation={
                      canManageLocations ? renameLocationFromEntry : undefined
                    }
                    focusCode={itemFocusCode}
                    onFocusHandled={() => setItemFocusCode("")}
                    onSave={async (value) => {
                      await officeBridge.items.save(value);
                      await refresh();
                    }}
                    onDelete={async (code) => {
                      await officeBridge.items.remove(code);
                      await refresh();
                    }}
                  />
                </MasterPage>
              )}
              {targetPage === "pendingGoods" && (
                <MasterPage
                  title="Pending Goods"
                  description="Record pending goods by party, brand, category, and item. Saving deducts the quantity from stock."
                >
                  <PendingGoodsTable
                    rows={filteredPendingGoods}
                    catalogItems={items}
                    accounts={accounts}
                    company={companyProfile}
                    logo={companyLogo}
                    query={query}
                    onSearch={setQuery}
                    onSave={async (value) => {
                      await officeBridge.pendingGoods.save(value);
                      await refresh();
                    }}
                    onDelete={async (id) => {
                      await officeBridge.pendingGoods.remove(id);
                      await refresh();
                    }}
                  />
                </MasterPage>
              )}
              {targetPage === "rateList" && <RateListPage items={items} company={companyProfile} logo={companyLogo} />}
              {targetPage === "locations" && (
                <LocationsPage
                  locations={locations}
                  movements={stockMovements}
                  items={items}
                  onSave={async (name, originalName) => {
                    await officeBridge.locations.save(
                      originalName ? { name, originalName } : name,
                    );
                    await refresh();
                  }}
                  onDelete={async (name) => {
                    await officeBridge.locations.remove(name);
                    await refresh();
                  }}
                />
              )}
              {targetPage === "transfer" && (
                <TransferPage
                  items={items}
                  locations={locations}
                  onCreateLocation={
                    canManageLocations ? createLocationFromEntry : undefined
                  }
                  onDeleteLocation={
                    canManageLocations ? deleteLocationFromEntry : undefined
                  }
                  onRenameLocation={
                    canManageLocations ? renameLocationFromEntry : undefined
                  }
                  movements={stockMovements}
                  onTransfer={async (value) => {
                    const result = await officeBridge.stock.transfer(value);
                    await refresh();
                    toast.success(`Transfer ${result.transferId} saved`);
                  }}
                  onUpdateTransfer={async (value) => {
                    await officeBridge.stock.updateTransfer(value);
                    await refresh();
                    toast.success(`Transfer ${value.transferId} updated`);
                  }}
                  onDeleteTransfer={async (transferId) => {
                    await officeBridge.stock.removeTransfer(transferId);
                    await refresh();
                    toast.success(`Transfer ${transferId} deleted`);
                  }}
                />
              )}
              {(targetPage === "purchase" || page === "sale") && (
                <ChallanPage
                  type={targetPage === "purchase" ? "PURCHASE" : "SALE"}
                  isAdministrator={session?.isAdministrator === true}
                  adminToolsUnlockedUntil={adminToolsUnlockedUntil}
                  onAdminToolsUnlocked={setAdminToolsUnlockedUntil}
                  rows={challans.filter(
                    (row) =>
                      row.type === (targetPage === "purchase" ? "PURCHASE" : "SALE"),
                  )}
                  purchaseRows={challans.filter(
                    (row) => row.type === "PURCHASE",
                  )}
                  items={items}
                  accounts={accounts}
                  locations={locations}
                  onCreateLocation={
                    canManageLocations ? createLocationFromEntry : undefined
                  }
                  onDeleteLocation={
                    canManageLocations ? deleteLocationFromEntry : undefined
                  }
                  onRenameLocation={
                    canManageLocations ? renameLocationFromEntry : undefined
                  }
                  company={companyProfile}
                  logo={companyLogo}
                  onPost={async (value) => {
                    await officeBridge.challans.post(value);
                    await refresh();
                  }}
                  onUpdate={async (value) => {
                    await officeBridge.challans.update(value);
                    await refresh();
                  }}
                  onDelete={async (number) => {
                    await officeBridge.challans.remove(number);
                    await refresh();
                  }}
                />
              )}
              {targetPage === "cheques" && (
                <ChequePage
                  rows={cheques}
                  accounts={accounts}
                  company={companyProfile}
                  logo={companyLogo}
                  onSave={async (value) => {
                    await officeBridge.cheques.save(value);
                    await refresh();
                  }}
                  onDelete={async (number) => {
                    await officeBridge.cheques.remove(number);
                    await refresh();
                  }}
                />
              )}
              {targetPage === "payment" && (
                <Suspense fallback={<PageLoading />}>
                  <VoucherEntryPage
                    type="PAYMENT"
                    accounts={accounts}
                    cheques={cheques}
                    vouchers={vouchers.filter(
                      (row) => row.type === "PAYMENT" || row.type === "RECEIPT",
                    )}
                    company={companyProfile}
                    logo={companyLogo}
                    onSave={async (value) => {
                      await officeBridge.vouchers.save(value);
                      await refresh();
                      toast.success(`${value.type} saved`);
                    }}
                    onCreateCheque={async (value) => {
                      const saved = await officeBridge.cheques.save(value);
                      await refresh();
                      return saved;
                    }}
                    onDelete={async (number) => {
                      await officeBridge.vouchers.remove(number);
                      await refresh();
                      toast.success("Voucher deleted");
                    }}
                  />
                </Suspense>
              )}
              {targetPage === "reports" && (
                <Suspense fallback={<PageLoading />}>
                  <FullReportsPage
                    key={selectedReport}
                    reportName={selectedReport}
                    onSelectReport={setSelectedReport}
                    challans={challans}
                    items={items}
                    accounts={accounts}
                    movements={stockMovements}
                    locations={locations}
                    pendingGoods={pendingGoods}
                    cheques={cheques}
                    vouchers={vouchers}
                    company={companyProfile}
                    logo={companyLogo}
                    onOpenRecord={(target, code) => {
                      setQuery(code);
                      if (target === "items") setItemFocusCode(code);
                      navigate(target);
                    }}
                    canOpenItems={isAllowed("items")}
                    canOpenAccounts={isAllowed("accounts")}
                    onInspectRecord={openInspectRecord}
                    onExit={() => {
                      if (desktopMode) {
                        const reportWin = desktopWindows.find(
                          (w) => w.page === "reports",
                        );
                        if (reportWin) closeDesktopWindow(reportWin.id);
                      } else {
                        navigate("home");
                      }
                    }}
                  />
                </Suspense>
              )}
              {targetPage === "users" && isAdministrator && adminToolsUnlocked && (
                <UserRightsPage
                  currentUsername={session.username}
                  isAdministrator={isAdministrator}
                  users={users}
                  onRefresh={() => {
                    void officeBridge.users
                      .list()
                      .then(setUsers)
                      .catch((error) =>
                        toast.error(
                          error instanceof Error
                            ? error.message
                            : "Could not refresh users",
                        ),
                      );
                  }}
                  onSave={async (value) => {
                    const updated = await officeBridge.users.save(value);
                    setUsers((current) =>
                      current.some((user) => user.username === updated.username)
                        ? current.map((user) =>
                            user.username === updated.username ? updated : user,
                          )
                        : [...current, updated],
                    );
                    if (updated.username === session.username)
                      setSession((current) =>
                        current
                          ? { ...current, permissions: updated.permissions }
                          : current,
                      );
                    toast.success("User rights saved");
                  }}
                  onDelete={async (username) => {
                    await officeBridge.users.remove(username);
                    setUsers((current) =>
                      current.filter((user) => user.username !== username),
                    );
                    toast.success("User deleted");
                  }}
                />
              )}
              {targetPage === "audit" && (
                <AuditLogPage
                  events={auditEvents}
                  onRefresh={() =>
                    void officeBridge.audit.list().then(setAuditEvents)
                  }
                />
              )}
              {targetPage === "settings" && (
                <SettingsPage
                  themeMode={themeMode}
                  onThemeModeChange={setThemeMode}
                  contrastMode={contrastMode}
                  onContrastModeChange={setContrastMode}
                  accentColor={accentColor}
                  onAccentColorChange={setAccentColor}
                  wallpaperAccent={wallpaperAccent}
                  textScale={textScale}
                  onTextScaleChange={setTextScale}
                  desktopMode={desktopMode}
                  onDesktopModeChange={setDesktopMode}
                  simpleMode={simpleMode}
                  onSimpleModeChange={setSimpleMode}
                />
              )}
              {targetPage === "manual" && <ManualPage />}
              {targetPage === "keybindings" && <KeybindingsPage />}
    </>
  );

  return (
    <DesktopDialogProvider desktopMode={desktopMode}>
      <div className="block min-h-svh select-text">
        <div className="flex h-svh min-h-0 flex-col overflow-hidden bg-canvas text-canvas-foreground">
          {!(desktopMode && appFullscreen) && (
            <TitleBar
              tall={!desktopMode}
              iconSrc={companyLogo}
              title={companyProfile?.name || "TradeLedger Office"}
              subtitle={desktopMode ? "Desktop" : pageNames[page]}
              showFullscreenToggle={desktopMode}
            left={
              desktopMode ? undefined : (
              <>
                <Button
                  className="min-[641px]:hidden"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Toggle navigation pane"
                  aria-expanded={mobileNavOpen}
                  onClick={() => setMobileNavOpen((open) => !open)}
                >
                  <Mdl2Icon name="menu" />
                </Button>
                <Button
                  className="hidden min-[641px]:inline-flex"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={sidebarPinned ? "Collapse navigation pane" : "Expand navigation pane"}
                  aria-expanded={sidebarPinned}
                  title={sidebarPinned ? "Collapse navigation pane" : "Expand navigation pane"}
                  onClick={() => setSidebarPinned((pinned) => !pinned)}
                >
                  <Mdl2Icon name="menu" />
                </Button>
                <div className="flex shrink-0 items-center gap-0.5">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Back"
                    title="Back (Alt+Left)"
                    disabled={historyIndex === 0}
                    onClick={goBack}
                  >
                    <Mdl2Icon name="arrowLeft" />
                  </Button>
                  <Button
                    className="hidden sm:inline-flex"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Forward"
                    title="Forward (Alt+Right)"
                    disabled={historyIndex >= history.length - 1}
                    onClick={goForward}
                  >
                    <Mdl2Icon name="arrowRight" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Home"
                    title="Home"
                    onClick={() => navigate("home")}
                  >
                    <Mdl2Icon name="home" />
                  </Button>
                </div>
                <Separator
                  orientation="vertical"
                  className="mx-1 h-4 data-vertical:self-center"
                />
                </>
                )
              }
              center={
                desktopMode ? undefined : (
                  <button
                    type="button"
                    onClick={() => {
                      setPaletteQuery("");
                      setPaletteOpen(true);
                    }}
                    aria-label="Open command palette (Ctrl+Shift+P)"
                    title="Open command palette (Ctrl+Shift+P) · Switch page (Ctrl+P)"
                    className="inline-flex h-8 w-56 items-center gap-2 rounded-md border border-border/80 bg-card/85 px-2.5 text-xs text-muted-foreground shadow-2xs transition-colors hover:border-border hover:bg-card hover:text-foreground lg:w-72"
                  >
                    <Mdl2Icon name="search" className="size-3.5 shrink-0" />
                    <span className="min-w-0 flex-1 truncate text-left">Command palette, records, =calc…</span>
                    <Kbd>Ctrl+Shift+P</Kbd>
                  </button>
                )
              }
              right={
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-pressed={simpleMode}
                    aria-label="Simple mode"
                    title={
                      simpleMode
                        ? "Turn off simple mode"
                        : "Turn on simple mode to reduce motion"
                    }
                    onClick={() => setSimpleMode((enabled) => !enabled)}
                    className="h-7 gap-1.5 px-2 text-xs"
                  >
                    <Mdl2Icon name="view" className="size-3.5" />
                    <span className="hidden md:inline">Simple</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-pressed={desktopMode}
                    aria-label={desktopMode ? "Exit desktop mode" : "Enter desktop mode"}
                    title={desktopMode ? "Switch to standard mode" : "Switch to desktop mode"}
                    onClick={() => setDesktopMode(!desktopMode)}
                    className={desktopMode ? "h-6 gap-1.5 px-2 text-xs" : "h-7 gap-1.5 px-2 text-xs"}
                  >
                    <Mdl2Icon name={desktopMode ? "paneDockLeft" : "desktop"} className="size-3.5" />
                    <span className="hidden lg:inline">
                      {desktopMode ? "Standard" : "Desktop"}
                    </span>
                  </Button>
                  {!desktopMode && (
                    <CommandBar
                      compact
                      primary={[
                        {
                          id: "search",
                          label: "Global search",
                          icon: "search",
                          shortcut: "Ctrl+Shift+F",
                          onSelect: openGlobalSearch,
                        },
                        {
                          id: "commands",
                          label: "Switch page",
                          icon: "command",
                          shortcut: "Ctrl+P",
                          onSelect: () => {
                            setPageSwitcherQuery("");
                            setPageSwitcherOpen(true);
                          },
                        },
                        {
                          id: "reload",
                          label: "Reload application",
                          icon: "refresh",
                          shortcut: "Ctrl+R",
                          onSelect: () => runMenuAction("reload"),
                        },
                      ]}
                      secondary={[
                        {
                          id: "theme",
                          label:
                            resolvedTheme === "dark"
                              ? "Switch to light mode"
                              : "Switch to dark mode",
                          icon: resolvedTheme === "dark" ? "sun" : "moon",
                          onSelect: () =>
                            setThemeMode(resolvedTheme === "dark" ? "light" : "dark"),
                        },
                        {
                          id: "manual",
                          label: "User manual",
                          icon: "bookOpen",
                          onSelect: () => navigate("manual"),
                        },
                        {
                          id: "keybindings",
                          label: "Keybindings",
                          icon: "keyboard",
                          shortcut: "F1",
                          onSelect: () => navigate("keybindings"),
                        },
                        {
                          id: "about",
                          label: "About TradeLedger Office",
                          icon: "info",
                          separatorBefore: true,
                          onSelect: () => setAboutOpen(true),
                        },
                        {
                          id: "logout",
                          label: `Sign out (${session.username})`,
                          icon: "signOut",
                          variant: "destructive",
                          separatorBefore: true,
                          onSelect: () => setConfirmAction("logout"),
                        },
                      ]}
                    />
                  )}
                </div>
              }
            />
          )}
          {desktopMode ? (
            <DesktopWorkspace
              windows={desktopWindows}
              activeWindowId={activeDesktopWindowId}
              isFullscreen={appFullscreen}
              onToggleFullscreen={() => void toggleAppFullscreen(appFullscreen)}
              startMenuOpen={desktopStartMenuOpen}
              onStartMenuOpenChange={setDesktopStartMenuOpen}
              onOpenCommandPalette={() => {
                setPaletteQuery("");
                setPaletteOpen(true);
              }}
              onOpenGlobalSearch={openGlobalSearch}
              onReloadApp={() => runMenuAction("reload")}
              onToggleTheme={() =>
                setThemeMode(resolvedTheme === "dark" ? "light" : "dark")
              }
              resolvedTheme={resolvedTheme}
              onOpenAbout={() => setAboutOpen(true)}
              onSignOut={() => setConfirmAction("logout")}
              username={session.username}
              onFocusWindow={focusDesktopWindow}
              onCloseWindow={closeDesktopWindow}
              onCloseOtherWindows={closeOtherDesktopWindows}
              onCloseAllWindows={closeAllDesktopWindows}
              onMinimizeWindow={minimizeDesktopWindow}
              onToggleMaximizeWindow={toggleMaximizeDesktopWindow}
              onZoomWindow={zoomDesktopWindow}
              onUpdateWindowBounds={updateDesktopWindowBounds}
              onRestoreAndMoveWindow={restoreAndMoveDesktopWindow}
              onSnapWindow={snapDesktopWindow}
              onOpenPage={navigate}
              onMinimizeAll={minimizeAllDesktopWindows}
              onRestoreAll={restoreAllDesktopWindows}
              onCascadeWindows={cascadeDesktopWindows}
              onTileWindows={tileDesktopWindows}
              onStageResize={handleDesktopStageResize}
              onRefresh={() => void refresh()}
              onExitDesktopMode={() => setDesktopMode(false)}
              renderWindowContent={renderPageContent}
              permittedNav={permittedNav}
              navigationGroups={navigationGroups}
              companyName={companyProfile?.name || "TradeLedger Office"}
              connection={officeConnection}
              dashboard={dashboard}
              cheques={cheques}
              pendingGoods={pendingGoods}
              busy={busy}
            />
          ) : (
            <>
          <div className="flex min-h-0 flex-1">
            <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
              <SheetContent
                side="left"
                className="app-sidebar w-[min(21rem,90vw)] gap-0 bg-sidebar p-0 text-sidebar-foreground min-[641px]:hidden"
              >
                <SheetHeader className="border-b pr-12">
                  <SheetTitle>
                    {companyProfile?.name || "TradeLedger Office"}
                  </SheetTitle>
                  <SheetDescription>Navigate to a workspace</SheetDescription>
                </SheetHeader>
                <nav
                  aria-label="Main navigation"
                  className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3"
                >
                  <Button
                    variant={page === "home" ? "secondary" : "ghost"}
                    data-nav-page="home"
                    data-nav-label="Home"
                    aria-current={page === "home" ? "page" : undefined}
                    className="mb-2 h-12 justify-start gap-3 rounded-md px-4 text-base"
                    onClick={() => {
                      navigate("home");
                      setMobileNavOpen(false);
                    }}
                  >
                    <Mdl2Icon name="dashboard" />
                    Home
                  </Button>
                  <Accordion
                    value={openNavGroup ? [openNavGroup] : []}
                    onValueChange={(value) => setOpenNavGroup(value[0] ?? "")}
                  >
                    {navigationGroups.map((group) => {
                      const entries = permittedNav.filter(({ id }) =>
                        group.pages.includes(id),
                      );
                      if (!entries.length) return null;
                      const isReports = group.title === "Reports";
                      return (
                        <AccordionItem
                          key={group.title}
                          value={group.title}
                          className={
                            isReports && page === "reports"
                              ? "border-primary"
                              : "border-border"
                          }
                        >
                          <AccordionTrigger
                            className={`${sidebarHeadingClassName} flex items-center gap-3 ${isReports && page === "reports" ? "border-primary bg-secondary text-secondary-foreground" : ""}`}
                          >
                            <Mdl2Icon name={group.icon} data-icon="inline-start" />
                            {group.title}
                          </AccordionTrigger>
                          <AccordionContent className="pb-2 pt-1">
                            <div className="flex flex-col gap-1 px-1">
                              {isReports ? [...reportNavigationItems].sort((a, b) => a.label.localeCompare(b.label)).map(({ name, label, icon }) => (
                                <Button key={name} data-nav-page="reports" data-nav-report={name} data-nav-label={label} variant={page === "reports" && selectedReport === name ? "secondary" : "ghost"} aria-current={page === "reports" && selectedReport === name ? "page" : undefined} className="h-10 justify-start gap-3 rounded-md px-3 text-sm" onClick={() => { setSelectedReport(name); setOpenNavGroup(group.title); navigate("reports"); setMobileNavOpen(false); }}><Mdl2Icon name={icon} data-icon="inline-start" />{label}</Button>
                              )) : entries.map(({ id, label, icon }) => (
                                    <Button
                                      key={id}
                                      data-nav-page={id}
                                      data-nav-label={label}
                                      variant={
                                        page === id ? "secondary" : "ghost"
                                      }
                                      aria-current={
                                        page === id ? "page" : undefined
                                      }
                                      className="h-12 justify-start gap-3 rounded-md px-4 text-base"
                                      onClick={() => {
                                        setOpenNavGroup(group.title);
                                        navigate(id);
                                        setMobileNavOpen(false);
                                      }}
                                    >
                                      <Mdl2Icon name={icon} data-icon="inline-start" />
                                      {label}
                                    </Button>
                                  ))}
                            </div>
                          </AccordionContent>
                        </AccordionItem>
                      );
                    })}
                  </Accordion>
                </nav>
              </SheetContent>
            </Sheet>
            <aside
              aria-label="Main navigation"
              onMouseEnter={() => {
                if (!sidebarPinned) setSidebarHovered(true);
              }}
              onMouseLeave={() => setSidebarHovered(false)}
              style={{ width: sidebarPinned || sidebarHovered ? sidebarWidth : 64 }}
              className={`relative hidden shrink-0 min-[641px]:block ${sidebarPinned ? "" : "transition-[width] duration-200"}`}
            >
              <div
                style={sidebarPinned ? undefined : sidebarHovered ? { width: sidebarWidth } : undefined}
                className={`app-sidebar flex h-full flex-col bg-sidebar text-sidebar-foreground ${sidebarPinned || sidebarHovered ? "overflow-hidden p-2 pt-2" : "w-full overflow-visible p-1.5 pt-2"} ${sidebarHovered ? "relative z-30 rounded-r-xl border-r border-sidebar-border shadow-xl" : ""}`}
              >
                <div className="relative min-h-0 flex-1 overflow-visible">
                  <div
                    aria-hidden={sidebarExpanded}
                    inert={sidebarExpanded}
                    className={`absolute inset-0 overflow-x-hidden overflow-y-auto transition-opacity duration-150 ${sidebarExpanded ? "pointer-events-none opacity-0" : "opacity-100"}`}
                  >
                    <div className="flex flex-col items-center gap-2">
                      <Button
                        variant={page === "home" ? "secondary" : "ghost"}
                        size="icon"
                        data-nav-page="home"
                        data-nav-label="Home"
                        aria-label="Home"
                        title="Home"
                        onClick={() => navigate("home")}
                      >
                        <Mdl2Icon name="home" />
                      </Button>
                      {navigationGroups.map((group) => {
                        if (group.title === "Reports") {
                          return permittedNav.some(
                            ({ id }) => id === "reports",
                          ) ? (
                            <Button
                              key={group.title}
                              data-nav-page="reports"
                              data-nav-label="Reports"
                              variant={
                                page === "reports" ? "secondary" : "ghost"
                              }
                              size="icon"
                              aria-label="Reports"
                              title="Reports"
                              onClick={() => navigate("reports")}
                            >
                              <Mdl2Icon name="report" />
                            </Button>
                          ) : null;
                        }
                        const hasVisiblePages = permittedNav.some(({ id }) =>
                          group.pages.includes(id),
                        );
                        if (!hasVisiblePages) return null;
                        return (
                          <Button
                            key={group.title}
                            variant={
                              group.pages.includes(page) ? "secondary" : "ghost"
                            }
                            size="icon"
                            aria-label={group.title}
                            title={group.title}
                            onClick={() => {
                              setSidebarPinned(true);
                              setOpenNavGroup(group.title);
                            }}
                          >
                            <Mdl2Icon name={group.icon} />
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                  <div
                    data-sidebar-hover-panel
                    aria-hidden={!sidebarExpanded}
                    inert={!sidebarExpanded}
                    style={sidebarPinned ? undefined : { width: sidebarWidth - 20 }}
                    className={`absolute inset-y-0 left-0 z-10 overflow-x-hidden overflow-y-auto bg-sidebar transition-opacity duration-150 ${sidebarPinned || sidebarHovered ? "w-full" : ""} ${sidebarExpanded ? "opacity-100" : "pointer-events-none opacity-0"}`}
                  >
                    <>
                      <div className="mb-1">
                        <Button
                          variant="ghost"
                          data-nav-page="home"
                          data-nav-label="Home"
                          aria-current={page === "home" ? "page" : undefined}
                          className={`${sidebarHeadingClassName} flex w-full items-center justify-start gap-3`}
                          onClick={() => navigate("home")}
                        >
                          <Mdl2Icon name="home" />
                          Home
                        </Button>
                      </div>
                      <Accordion
                        value={openNavGroup ? [openNavGroup] : []}
                        onValueChange={(value) =>
                          setOpenNavGroup(value[0] ?? "")
                        }
                        className="space-y-0.5"
                      >
                        {navigationGroups.map((group) => {
                          const entries = permittedNav.filter(({ id }) =>
                            group.pages.includes(id),
                          );
                          if (!entries.length) return null;
                          const isReports = group.title === "Reports";
                          return (
                            <AccordionItem
                              key={group.title}
                              value={group.title}
                              className="border-b-0"
                            >
                              <AccordionTrigger
                                className={`${sidebarHeadingClassName} flex items-center gap-3 ${(isReports && page === "reports") || entries.some(({ id }) => page === id) ? "text-foreground" : "text-muted-foreground"}`}
                              >
                                <Mdl2Icon name={group.icon} data-icon="inline-start" />
                                {group.title}
                              </AccordionTrigger>
                              <AccordionContent className="pb-1.5 pt-0.5">
                                <div className="flex flex-col gap-0.5 pl-2">
                                  {isReports ? [...reportNavigationItems].sort((a, b) => a.label.localeCompare(b.label)).map(({ name, label, icon }) => (
                                    <Button key={name} data-nav-page="reports" data-nav-report={name} data-nav-label={label} variant={page === "reports" && selectedReport === name ? "secondary" : "ghost"} aria-current={page === "reports" && selectedReport === name ? "page" : undefined} className="h-9 justify-start gap-3 rounded-md px-3 text-sm" onClick={() => { setSelectedReport(name); setOpenNavGroup(group.title); navigate("reports"); }}><Mdl2Icon name={icon} data-icon="inline-start" />{label}</Button>
                                  )) : entries.map(
                                        ({ id, label, icon }) => (
                                          <Button
                                            key={id}
                                            data-nav-page={id}
                                            data-nav-label={label}
                                            variant={
                                              page === id
                                                ? "secondary"
                                                : "ghost"
                                            }
                                            aria-current={
                                              page === id ? "page" : undefined
                                            }
                                            className="h-9 justify-start gap-3 rounded-md px-3 text-sm"
                                            onClick={() => {
                                              setOpenNavGroup(group.title);
                                              navigate(id);
                                            }}
                                          >
                                            <Mdl2Icon name={icon} data-icon="inline-start" />
                                            {label}
                                          </Button>
                                        ),
                                      )}
                                </div>
                              </AccordionContent>
                            </AccordionItem>
                          );
                        })}
                      </Accordion>
                    </>
                  </div>
                </div>
                <div className="mt-auto flex shrink-0 flex-col gap-0.5 border-t border-border/60 pt-2">
                  {permittedNav.some(({ id }) => id === "settings") && (
                    <Button
                      variant={page === "settings" ? "secondary" : "ghost"}
                      size={sidebarExpanded ? "default" : "icon"}
                      aria-current={page === "settings" ? "page" : undefined}
                      aria-label="Settings"
                      title="Settings"
                      className={
                        sidebarExpanded
                          ? "h-9 w-full justify-start gap-3 rounded-md px-3 text-sm"
                          : "mx-auto"
                      }
                      onClick={() => navigate("settings")}
                    >
                      <Mdl2Icon name="settings" />
                      {sidebarExpanded && <span>Settings</span>}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size={sidebarExpanded ? "default" : "icon"}
                    aria-label={`Sign out (${session.username})`}
                    title={`Sign out (${session.username})`}
                    className={
                      sidebarExpanded
                        ? "h-10 w-full justify-start gap-3 rounded-md px-3 text-sm text-muted-foreground hover:text-foreground"
                        : "mx-auto text-muted-foreground hover:text-foreground"
                    }
                    onClick={() => setConfirmAction("logout")}
                  >
                    <Mdl2Icon name="signOut" />
                    {sidebarExpanded && (
                      <span className="truncate">{session.username} · Sign out</span>
                    )}
                  </Button>
                </div>
              </div>
              {(sidebarPinned || sidebarHovered) && (
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize navigation pane"
                  aria-valuemin={MIN_SIDEBAR_WIDTH}
                  aria-valuemax={MAX_SIDEBAR_WIDTH}
                  aria-valuenow={sidebarWidth}
                  tabIndex={0}
                  onDoubleClick={() => setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)}
                  onPointerDown={(event) => {
                    sidebarResizeStart.current = { pointerX: event.clientX, width: sidebarWidth };
                    document.body.style.cursor = "col-resize";
                    document.body.style.userSelect = "none";
                    event.preventDefault();
                  }}
                  onKeyDown={(event) => {
                    const delta = event.key === "ArrowLeft" ? -12 : event.key === "ArrowRight" ? 12 : 0;
                    if (delta) {
                      event.preventDefault();
                      setSidebarWidth((width) => Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, width + (direction === "rtl" ? -delta : delta))));
                    }
                  }}
                  style={sidebarPinned ? undefined : { left: sidebarWidth - 4, right: "auto" }}
                  className={`absolute inset-y-0 z-20 w-2 cursor-col-resize touch-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-sidebar-ring ${sidebarPinned ? "-right-1" : ""}`}
                />
              )}
            </aside>
            <main className="app-workspace mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 flex-col overflow-y-auto border-t border-border/80 bg-background shadow-xs min-[641px]:rounded-tl-xl min-[641px]:border-l">
              <div key={page} className="uwp-content-enter flex flex-1 flex-col p-4 sm:p-6 lg:p-8">
                {renderPageContent(page)}
              </div>
            </main>
          </div>
          <AppStatusBar
            connection={officeConnection}
            username={session.username}
            busy={busy}
          />
            </>
          )}
          <RecordInspectorDialog
            target={inspectTarget}
            canGoBack={inspectHistory.length > 1}
            onBack={popInspectRecord}
            onOpenChange={(open, eventDetails) => {
              if (!open) {
                setInspectHistory([]);
                if (
                  reopenPaletteAfterInspect &&
                  eventDetails?.reason === "escape-key"
                ) {
                  setReopenPaletteAfterInspect(false);
                  setPaletteOpen(true);
                } else {
                  setReopenPaletteAfterInspect(false);
                }
              }
            }}
            onInspect={pushInspectRecord}
            onNavigate={navigate}
            allowedPages={permittedNav.map(({ id }) => id)}
            accounts={accounts}
            items={items}
            challans={challans}
            cheques={cheques}
            vouchers={vouchers}
          />
          <CommandDialog
            open={pageSwitcherOpen}
            onOpenChange={setPageSwitcherOpen}
            title="Switch Page"
            description="Quickly switch to any page you have access to."
          >
            <Command value={undefined} shouldFilter={false}>
              <CommandInput
                placeholder="Switch to page…"
                value={pageSwitcherQuery}
                onValueChange={setPageSwitcherQuery}
              />
              <CommandList>
                <CommandEmpty>No matching page.</CommandEmpty>
                {switcherPages.length > 0 && (
                  <CommandGroup
                    heading={pageSwitcherQuery.trim() ? "Matching Pages" : "Pages"}
                  >
                    {switcherPages.map(({ id, label, icon }) => (
                      <CommandItem
                        key={id}
                        value={`switcher ${id} ${label}`}
                        onSelect={() => navigate(id)}
                      >
                        <Mdl2Icon name={icon} />
                        <span className="min-w-0 flex-1 truncate">{label}</span>
                        <CommandShortcut>
                          {id === page ? "Current" : "Open"}
                        </CommandShortcut>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
                {(!pageSwitcherQuery.trim() ||
                  "logout log out sign out".includes(
                    pageSwitcherQuery.trim().toLowerCase(),
                  ) ||
                  "logout".startsWith(pageSwitcherQuery.trim().toLowerCase()) ||
                  "sign out".includes(pageSwitcherQuery.trim().toLowerCase())) && (
                  <CommandGroup heading="Session">
                    <CommandItem
                      value="switcher-session-logout"
                      onSelect={() => {
                        setPageSwitcherOpen(false);
                        setConfirmAction("logout");
                      }}
                    >
                      <Mdl2Icon name="signOut" />
                      <span className="min-w-0 flex-1 truncate">
                        Log out ({session.username})
                      </span>
                      <CommandShortcut>Session</CommandShortcut>
                    </CommandItem>
                  </CommandGroup>
                )}
              </CommandList>
            </Command>
          </CommandDialog>
          <CommandDialog
            open={paletteOpen}
            onOpenChange={setPaletteOpen}
            initialFocus={paletteInputRef}
            className="sm:max-w-2xl"
            title="Command Palette"
            description="Run actions, inspect records, switch pages, open reports, or calculate."
          >
            <Command value={undefined} shouldFilter={false}>
              <div className="flex flex-wrap items-center gap-1 border-b border-border/60 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                {[
                  { prefix: "", label: "All", active: paletteMode === "all" },
                  { prefix: ">", label: "> Actions", active: paletteMode === "actions" },
                  { prefix: "@", label: "@ Accounts", active: paletteMode === "accounts" },
                  { prefix: "#", label: "# Items", active: paletteMode === "items" },
                  { prefix: "/", label: "/ Pages", active: paletteMode === "pages" },
                  { prefix: "=", label: "= Calc", active: paletteMode === "calc" },
                ].map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => {
                      setPaletteQuery(chip.prefix ? `${chip.prefix} ` : "");
                      paletteInputRef.current?.focus();
                    }}
                    className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                      chip.active
                        ? "bg-primary/15 text-primary"
                        : "hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              <CommandInput
                ref={paletteInputRef}
                placeholder="Type a command, record, page, or =1250*18…"
                value={paletteQuery}
                onValueChange={setPaletteQuery}
              />
              <CommandList className="max-h-96">
                <CommandEmpty>
                  {paletteMode === "calc"
                    ? "Type a math expression like 1,250 * 18 or 15% of 84,000."
                    : "No matching commands, records, or pages."}
                </CommandEmpty>
                {paletteMath && (
                  <CommandGroup heading="Calculator">
                    <CommandItem
                      value={`calc-formatted-${paletteMath.compact}`}
                      onSelect={() =>
                        copyToClipboard(paletteMath.formatted, "calculated result")
                      }
                    >
                      <Mdl2Icon name="calculator" />
                      <span className="font-mono text-base font-semibold">
                        = {paletteMath.formatted}
                      </span>
                      <CommandShortcut>Copy</CommandShortcut>
                    </CommandItem>
                    {paletteMath.formatted !== paletteMath.compact && (
                      <CommandItem
                        value={`calc-raw-${paletteMath.compact}`}
                        onSelect={() =>
                          copyToClipboard(paletteMath.compact, "raw number")
                        }
                      >
                        <Mdl2Icon name="copy" />
                        <span>Copy unformatted: {paletteMath.compact}</span>
                        <CommandShortcut>Raw</CommandShortcut>
                      </CommandItem>
                    )}
                  </CommandGroup>
                )}
                {recentPaletteActions.length > 0 && (
                  <CommandGroup heading="Recent">
                    {recentPaletteActions.map((action) => (
                      <CommandItem
                        key={`recent-${action.id}`}
                        value={`recent ${action.id}`}
                        onSelect={() => {
                          recordRecentPaletteCommand(action.id);
                          action.run();
                        }}
                      >
                        <Mdl2Icon name={action.icon} />
                        <span className="min-w-0 flex-1 truncate">{action.label}</span>
                        {action.shortcut ? (
                          <CommandShortcut>{action.shortcut}</CommandShortcut>
                        ) : action.badge ? (
                          <CommandShortcut>{action.badge}</CommandShortcut>
                        ) : null}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
                {paletteRecords.length > 0 && (
                  <CommandGroup
                    heading={
                      paletteMode === "accounts"
                        ? "Accounts"
                        : paletteMode === "items"
                          ? "Items"
                          : "Instant Record Inspector"
                    }
                  >
                    {paletteRecords.map((record) => (
                      <CommandItem
                        key={`record-${record.kind}-${record.title}`}
                        value={`record ${record.kind} ${record.title}`}
                        onSelect={() => {
                          setPaletteOpen(false);
                          inspectSearchRecord(record, true);
                        }}
                      >
                        <Mdl2Icon name="search" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">
                            {record.title}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {record.detail}
                          </span>
                        </span>
                        <CommandShortcut>Inspect</CommandShortcut>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
                {filteredPaletteActions.length > 0 && (
                  <CommandGroup heading="Actions & Workflows">
                    {filteredPaletteActions.map((action) => (
                      <CommandItem
                        key={action.id}
                        value={action.id}
                        onSelect={() => {
                          recordRecentPaletteCommand(action.id);
                          action.run();
                        }}
                      >
                        <Mdl2Icon name={action.icon} />
                        <span className="min-w-0 flex-1 truncate">{action.label}</span>
                        {action.shortcut ? (
                          <CommandShortcut>{action.shortcut}</CommandShortcut>
                        ) : action.badge ? (
                          <CommandShortcut>{action.badge}</CommandShortcut>
                        ) : null}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
                {filteredPalettePages.length > 0 && (
                  <CommandGroup heading="Pages">
                    {filteredPalettePages.map(({ id, label, icon }) => (
                      <CommandItem
                        key={`page-${id}`}
                        value={`page ${id} ${label}`}
                        onSelect={() => navigate(id)}
                      >
                        <Mdl2Icon name={icon} />
                        <span className="min-w-0 flex-1 truncate">{label}</span>
                        <CommandShortcut>{id === page ? "Current" : "Page"}</CommandShortcut>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
                {session?.isAdministrator &&
                  adminToolsPasswordConfigured &&
                  (paletteMode === "all" || paletteMode === "actions") && (
                    <>
                      <CommandSeparator />
                      <CommandGroup heading="Admin Tools">
                        <CommandItem
                          value="lock admin tools"
                          disabled={!adminToolsUnlocked}
                          onSelect={() => {
                            void officeBridge.security
                              .lockAdminTools()
                              .then(() => {
                                setAdminToolsUnlockedUntil(null);
                                if (page === "users" || page === "database")
                                  setPage("home");
                                setPaletteOpen(false);
                                toast.info("Admin Tools locked");
                              })
                              .catch((error) =>
                                toast.error(
                                  error instanceof Error
                                    ? error.message
                                    : "Could not lock Admin Tools",
                                ),
                              );
                          }}
                        >
                          <Mdl2Icon name="lock" />
                          Lock Admin Tools
                          <CommandShortcut>
                            {adminToolsUnlocked ? "Lock" : "Locked"}
                          </CommandShortcut>
                        </CommandItem>
                      </CommandGroup>
                    </>
                  )}
                {filteredPaletteReports.length > 0 && (
                  <>
                    <CommandSeparator />
                    <CommandGroup heading="Reports">
                      {filteredPaletteReports.map(({ name, label }) => (
                        <CommandItem
                          key={`report-${name}`}
                          value={`report ${name}`}
                          onSelect={() => {
                            setSelectedReport(name);
                            navigate("reports");
                          }}
                        >
                          <Mdl2Icon name="history" />
                          <span className="min-w-0 flex-1 truncate">{label}</span>
                          <CommandShortcut>Report</CommandShortcut>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </>
                )}
              </CommandList>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-muted/30 px-3 py-1.5 text-[11px] text-muted-foreground">
                <span className="inline-flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1">
                    <KbdGroup>
                      <Kbd>↑</Kbd>
                      <Kbd>↓</Kbd>
                    </KbdGroup>
                    <span>Navigate</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <Kbd>Enter</Kbd>
                    <span>Run</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <Kbd>Esc</Kbd>
                    <span>Close</span>
                  </span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <Kbd>Ctrl+P</Kbd>
                  <span>for Pages only</span>
                </span>
              </div>
            </Command>
          </CommandDialog>
          <Dialog
            open={adminToolsPromptOpen}
            onOpenChange={(open) => {
              if (adminToolsVerifying) return;
              if (open) setAdminToolsPromptOpen(true);
              else cancelAdminToolsPrompt();
            }}
          >
            <DialogContent className="overflow-hidden p-0 sm:max-w-sm">
              <DialogHeader>
                <DialogTitle>Administrator access</DialogTitle>
                <DialogDescription>
                  Enter your administrator password to open User Rights or
                  Database Tools. These pages lock again after 10 minutes.
                </DialogDescription>
              </DialogHeader>
              <form
                className="grid gap-0"
                onSubmit={(event) => void unlockAdminTools(event)}
              >
                <div className="grid gap-4 p-5">
                  <Field
                    label="Administrator password"
                    id="admin-tools-unlock-password"
                  >
                    <Input
                      id="admin-tools-unlock-password"
                      type="password"
                      autoComplete="current-password"
                      required
                      autoFocus
                      value={adminToolsPasswordInput}
                      onChange={(event) =>
                        setAdminToolsPasswordInput(event.target.value)
                      }
                    />
                  </Field>
                </div>
                <DialogFooter className="mx-0 mb-0 px-5 py-4">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={adminToolsVerifying}
                    onClick={cancelAdminToolsPrompt}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={adminToolsVerifying || !adminToolsPasswordInput}
                  >
                    {adminToolsVerifying ? "Checking…" : "Continue"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
          <Dialog open={aboutOpen} onOpenChange={setAboutOpen}>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader className="sr-only">
                <DialogTitle>About</DialogTitle>
              </DialogHeader>
              <CompanyBusinessCard
                company={companyProfile}
                logo={companyLogo}
                variant="card"
              />
            </DialogContent>
          </Dialog>
          <AlertDialog
            open={confirmAction !== null}
            onOpenChange={(open) => {
              if (!open) setConfirmAction(null);
            }}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {displayedConfirmAction === "logout"
                    ? "Log out of this office session?"
                    : "Quit TradeLedger Office?"}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {displayedConfirmAction === "logout"
                    ? `You will be signed out as ${session.username}. Unsaved form changes may be lost.`
                    : "The application will close. Any unsaved form changes may be lost."}
                </AlertDialogDescription>
                {displayedConfirmAction === "logout" && (
                  <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-foreground select-none">
                    <input
                      type="checkbox"
                      checked={rememberOnLogout}
                      onChange={(e) => setRememberOnLogout(e.target.checked)}
                      className="size-3.5 accent-primary"
                    />
                    <span>Remember my username on this device</span>
                  </label>
                )}
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel onClick={() => setConfirmAction(null)}>
                  Cancel
                </AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    const action = confirmAction;
                    setConfirmAction(null);
                    if (action === "logout") {
                      saveRememberedUsername(
                        rememberOnLogout ? session.username : null,
                      );
                      void officeBridge.auth
                        .logout()
                        .then(() => {
                          setSession(null);
                          setPage("home");
                          setHistory(["home"]);
                          setHistoryIndex(0);
                        })
                        .catch((error) =>
                          toast.error(
                            error instanceof Error
                              ? error.message
                              : "Could not log out",
                          ),
                        );
                    } else if (action === "quit") void officeBridge.app.quit();
                  }}
                >
                  {displayedConfirmAction === "logout" ? "Log out" : "Quit"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Toaster
            theme={resolvedTheme}
            richColors
            position="bottom-right"
          />
        </div>
      </div>
      <CursorContextMenu
        point={contextMenu?.point ?? null}
        label={contextMenuView?.label}
        headerIcon={contextMenuView?.headerIcon}
        subtitle={contextMenuView?.subtitle}
        actions={contextMenuView?.actions ?? []}
        onClose={() => setContextMenu(null)}
      />
    </DesktopDialogProvider>
  );
}
