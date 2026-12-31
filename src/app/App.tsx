import { officeBridge } from "@/api/officeBridge";
import { getCurrentWindow } from "@tauri-apps/api/window";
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
import { PageHeader } from "@/components/layout/PageHeader";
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
  applyTheme,
  WALLPAPER_ACCENT,
  readAccentColor,
  readContrastMode,
  readDirection,
  readTextScale,
  readThemeMode,
  resolveThemeMode,
  saveAccentColor,
  saveContrastMode,
  saveDirection,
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
  type ContextMenuPoint,
} from "@/components/context/CursorContextMenu";
import {
  buildRecordRowMenu,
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
  | {
      kind: "nav";
      point: ContextMenuPoint;
      page: Page;
      label: string;
      report?: string;
      inPane?: boolean;
    }
  | {
      kind: "row";
      point: ContextMenuPoint;
      row: HTMLTableRowElement;
      cell: HTMLElement | null;
    }
  | { kind: "text"; point: ContextMenuPoint; target: HTMLElement };

const navigationGroups: Array<{
  title: string;
  icon: Mdl2GlyphName;
  pages: Page[];
}> = [
  {
    title: "Daily Work",
    icon: "calendarDay",
    pages: ["cheques", "payment", "purchase", "sale"],
  },
  {
    title: "Masters",
    icon: "dashboard",
    pages: ["accounts", "items", "rateList"],
  },
  {
    title: "Office Admin",
    icon: "admin",
    pages: ["company", "database", "users"],
  },
  {
    title: "Office Tools",
    icon: "repair",
    pages: ["audit", "keybindings", "manual", "settings"],
  },
  { title: "Reports", icon: "report", pages: ["reports"] },
  {
    title: "Stockroom",
    icon: "package",
    pages: ["locations", "pendingGoods", "transfer"],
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
  "h-12 rounded-[2px] border border-transparent px-4 py-3 text-base font-semibold tracking-normal text-foreground transition-colors hover:bg-muted hover:no-underline";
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
  const resolvedTheme = resolveThemeMode(themeMode);
  const effectiveAccentColor =
    accentColor === WALLPAPER_ACCENT
      ? (wallpaperAccent ?? "default")
      : accentColor;
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [windowMaximized, setWindowMaximized] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [searchResultsQuery, setSearchResultsQuery] = useState("");
  const [searchResultKind, setSearchResultKind] = useState("all");
  const [confirmAction, setConfirmAction] = useState<"logout" | "quit" | null>(
    null,
  );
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

      const row = target.closest<HTMLTableRowElement>(
        'tr[data-slot="table-row"]',
      );
      if (row && row.closest("tbody")) {
        setContextMenu({
          kind: "row",
          point,
          row,
          cell: target.closest("td"),
        });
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
    );
    saveThemeMode(themeMode);
    saveContrastMode(contrastMode);
    saveAccentColor(accentColor);
    saveTextScale(textScale);
    saveDirection(direction);
  }, [
    themeMode,
    contrastMode,
    accentColor,
    effectiveAccentColor,
    textScale,
    direction,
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
    if (!("__TAURI_INTERNALS__" in window)) return;
    const currentWindow = getCurrentWindow();
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void currentWindow.isMaximized().then((maximized) => {
      if (!cancelled) setWindowMaximized(maximized);
    });
    void currentWindow.onResized(() => {
      void currentWindow.isMaximized().then((maximized) => {
        if (!cancelled) setWindowMaximized(maximized);
      });
    }).then((dispose) => {
      if (cancelled) dispose();
      else unlisten = dispose;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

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
        case "search":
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
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const canOpenAdminTools = () =>
    adminToolsUnlockedUntil !== null && adminToolsUnlockedUntil > Date.now();
  const commitNavigation = (nextPage: Page) => {
    setPage(nextPage);
    setQuery("");
    setPaletteOpen(false);
    setHistory((current) => [...current.slice(0, historyIndex + 1), nextPage]);
    setHistoryIndex((current) => current + 1);
  };
  const navigate = (nextPage: Page) => {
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
    commitNavigation(nextPage);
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
      <div className="grid min-h-screen place-items-center text-sm text-muted-foreground">
        Checking sign-in…
      </div>
    );
  if (!session)
    return (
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
  const renderSearchResult = (record: SearchRecord) => (
    <Button
      key={`${record.page}-${record.title}`}
      data-nav-page={record.page}
      data-nav-label={record.title}
      variant="ghost"
      className="h-auto w-full justify-start rounded-none px-4 py-3 text-left hover:bg-muted/60"
      onClick={() => navigate(record.page)}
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
  const paletteTerms = normalizeSearchText(paletteQuery)
    .split(/\s+/)
    .filter(Boolean);
  const matchesPaletteText = (value: string) => {
    const normalized = normalizeSearchText(value);
    return (
      paletteTerms.length > 0 &&
      paletteTerms.every((term) => normalized.includes(term))
    );
  };
  const paletteMatches = (label: string, keywords = "") =>
    !paletteQuery.trim() || matchesPaletteText(`${label} ${keywords}`);
  const paletteActions = [
    { label: "Global search", keywords: "records find", icon: "search" as const, shortcut: "Ctrl+Shift+F", run: openGlobalSearch },
    { label: "Create new record", keywords: "add new", icon: "add" as const, shortcut: "Ctrl+N", run: () => { setPaletteOpen(false); requestAnimationFrame(() => [...document.querySelectorAll<HTMLButtonElement>("button[data-operator-new]")].find((node) => node.getClientRects().length > 0 && !node.disabled)?.click()); } },
    { label: "Save current record", keywords: "submit form", icon: "check" as const, shortcut: "Ctrl+S", run: () => { setPaletteOpen(false); requestAnimationFrame(() => { const dialog = document.activeElement?.closest<HTMLElement>('[aria-modal="true"], [data-slot="dialog-content"], [data-slot="sheet-content"]'); [...document.querySelectorAll<HTMLButtonElement>("button[data-operator-save]")].find((node) => node.getClientRects().length > 0 && !node.disabled && (!dialog || dialog.contains(node)))?.click(); }); } },
    { label: "Refresh office data", keywords: "reload records sync", icon: "refresh" as const, shortcut: "F5", run: () => { setPaletteOpen(false); void refresh(); } },
    { label: "Go back", keywords: "previous page history", icon: "arrowLeft" as const, shortcut: "Alt+←", run: () => { setPaletteOpen(false); goBack(); } },
    { label: "Go forward", keywords: "next page history", icon: "arrowRight" as const, shortcut: "Alt+→", run: () => { setPaletteOpen(false); goForward(); } },
    { label: resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme", keywords: "appearance colors", icon: resolvedTheme === "dark" ? "sun" as const : "moon" as const, run: () => { setThemeMode(resolvedTheme === "dark" ? "light" : "dark"); setPaletteOpen(false); } },
    { label: "Reload application", keywords: "restart", icon: "refresh" as const, shortcut: "Ctrl+R", run: () => { setPaletteOpen(false); runMenuAction("reload"); } },
  ];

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

  const appContextMenu: { label: string; actions: ContextMenuAction[] } = {
    label: "TradeLedger Office",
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
        id: "navigation",
        label: "Navigation",
        icon: "menu",
        shortcut: "Win+K",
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

  const contextMenuView = (() => {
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
      return { label, actions };
    }
    if (contextMenu.kind === "row") {
      return (
        buildRecordRowMenu(contextMenu.row, contextMenu.cell) ??
        appContextMenu
      );
    }
    if (contextMenu.kind === "text") {
      return buildTextMenu(contextMenu.target, (command) =>
        runMenuAction(command),
      );
    }
    return appContextMenu;
  })();

  return (
    <>
      <div className="block min-h-svh select-text">
        <div className="flex h-svh min-h-0 flex-col overflow-hidden bg-canvas text-canvas-foreground">
          <header data-tauri-drag-region className="flex h-12 shrink-0 items-center gap-1.5 border-b border-border bg-card px-2.5 text-foreground sm:gap-2 sm:px-3">
            <Button
              className="min-[641px]:hidden"
              variant="ghost"
              size="icon"
              aria-label="Toggle navigation pane"
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen((open) => !open)}
            >
              <Mdl2Icon name="menu" />
            </Button>
            <Button
              className="hidden min-[641px]:inline-flex"
              variant="ghost"
              size="icon"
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
                size="icon"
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
                size="icon"
                aria-label="Forward"
                title="Forward (Alt+Right)"
                disabled={historyIndex >= history.length - 1}
                onClick={goForward}
              >
                <Mdl2Icon name="arrowRight" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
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
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {companyLogo && (
                <div className="hidden size-7 shrink-0 place-items-center overflow-hidden rounded-[2px] bg-muted sm:grid">
                  <img
                    src={companyLogo}
                    alt=""
                    className="size-6 object-contain"
                  />
                </div>
              )}
              <span className="hidden max-w-48 truncate text-sm text-muted-foreground lg:inline">
                {companyProfile?.name || "TradeLedger Office"}
              </span>
              <span className="hidden text-muted-foreground/50 lg:inline">/</span>
              <h1 className="min-w-0 truncate text-sm font-semibold tracking-tight sm:text-base">
                {pageNames[page]}
              </h1>
            </div>
            <CommandBar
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
                  label: "Navigation commands",
                  icon: "command",
                  shortcut: "Ctrl+K",
                  onSelect: () => {
                    setPaletteQuery("");
                    setPaletteOpen(true);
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
            {"__TAURI_INTERNALS__" in window && (
              <div className="ml-1 -mr-2.5 flex h-12 shrink-0 items-stretch" aria-label="Window controls">
                <button
                  type="button"
                  aria-label="Minimize window"
                  title="Minimize"
                  className="grid w-11 place-items-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                  onClick={() => void getCurrentWindow().minimize()}
                >
                  <span aria-hidden="true" className="h-px w-3.5 bg-current" />
                </button>
                <button
                  type="button"
                  aria-label={windowMaximized ? "Restore window" : "Maximize window"}
                  title={windowMaximized ? "Restore" : "Maximize"}
                  className="grid w-11 place-items-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                  onClick={() => void getCurrentWindow().toggleMaximize()}
                >
                  <span aria-hidden="true" className={windowMaximized ? "relative size-3.5 border border-current before:absolute before:-top-1 before:left-1 before:size-3 before:border before:border-current before:bg-card" : "size-3.5 border border-current"} />
                </button>
                <button
                  type="button"
                  aria-label="Close window"
                  title="Close"
                  className="grid w-11 place-items-center text-muted-foreground transition-colors hover:bg-destructive hover:text-destructive-foreground focus-visible:outline-2 focus-visible:outline-ring"
                  onClick={() => void getCurrentWindow().close()}
                >
                  <Mdl2Icon name="cancel" className="size-5" />
                </button>
              </div>
            )}
          </header>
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
                    className="mb-2 h-12 justify-start gap-3 rounded-[2px] px-4 text-base"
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
                                <Button key={name} data-nav-page="reports" data-nav-report={name} data-nav-label={label} variant={page === "reports" && selectedReport === name ? "secondary" : "ghost"} aria-current={page === "reports" && selectedReport === name ? "page" : undefined} className="h-10 justify-start gap-3 rounded-[2px] px-3 text-sm" onClick={() => { setSelectedReport(name); setOpenNavGroup(group.title); navigate("reports"); setMobileNavOpen(false); }}><Mdl2Icon name={icon} data-icon="inline-start" />{label}</Button>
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
                                      className="h-12 justify-start gap-3 rounded-[2px] px-4 text-base"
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
              style={{ width: sidebarPinned ? sidebarWidth : 64 }}
              className={`relative hidden shrink-0 min-[641px]:block ${sidebarPinned ? "" : "transition-[width] duration-200"}`}
            >
              <div
                style={sidebarPinned ? undefined : sidebarHovered ? { width: sidebarWidth } : undefined}
                className={`app-sidebar flex h-full flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground ${sidebarPinned || sidebarHovered ? "overflow-hidden p-2.5 pt-3" : "w-full overflow-visible p-1 pt-2"} ${sidebarHovered ? "relative z-30 shadow-lg" : ""}`}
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
                    className={`absolute inset-y-0 left-0 z-10 overflow-x-hidden overflow-y-auto bg-sidebar transition-opacity duration-150 ${sidebarHovered && !sidebarPinned ? "bottom-16" : ""} ${sidebarPinned || sidebarHovered ? "w-full" : ""} ${sidebarExpanded ? "opacity-100" : "pointer-events-none opacity-0"}`}
                  >
                    <>
                      <div className="border-b border-border">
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
                                className={`${sidebarHeadingClassName} flex items-center gap-3 ${(isReports && page === "reports") || entries.some(({ id }) => page === id) ? "border-primary bg-secondary text-secondary-foreground" : ""}`}
                              >
                                <Mdl2Icon name={group.icon} data-icon="inline-start" />
                                {group.title}
                              </AccordionTrigger>
                              <AccordionContent className="pb-3 pt-2">
                                <div className={isReports ? "flex flex-col gap-0.5 px-1 py-1" : "flex flex-col gap-1 px-1"}>
                                  {isReports ? [...reportNavigationItems].sort((a, b) => a.label.localeCompare(b.label)).map(({ name, label, icon }) => (
                                    <Button key={name} data-nav-page="reports" data-nav-report={name} data-nav-label={label} variant={page === "reports" && selectedReport === name ? "secondary" : "ghost"} aria-current={page === "reports" && selectedReport === name ? "page" : undefined} className="h-10 justify-start gap-3 rounded-[2px] px-3 text-sm" onClick={() => { setSelectedReport(name); setOpenNavGroup(group.title); navigate("reports"); }}><Mdl2Icon name={icon} data-icon="inline-start" />{label}</Button>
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
                                            className="h-12 justify-start gap-3 rounded-[2px] px-4 text-base"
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
                <div
                  style={sidebarHovered ? { width: sidebarWidth - 10 } : undefined}
                  className={`mt-auto flex shrink-0 flex-col gap-1 border-t border-border pt-2 ${sidebarHovered ? "absolute bottom-2 left-2.5 z-10 bg-sidebar" : ""}`}
                >
                  {permittedNav.some(({ id }) => id === "settings") && (
                    <Button
                      variant={page === "settings" ? "secondary" : "ghost"}
                      size={sidebarExpanded ? "default" : "icon"}
                      aria-label="Settings"
                      title="Settings"
                      className={
                        sidebarExpanded
                          ? "h-10 w-full justify-start gap-3 rounded-[2px] px-3 text-sm"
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
                        ? "h-10 w-full justify-start gap-3 rounded-[2px] px-3 text-sm text-muted-foreground hover:text-foreground"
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
            <main className="app-workspace mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 flex-col overflow-y-auto p-4 sm:p-6 lg:p-8">
              <div key={page} className="uwp-content-enter flex min-h-0 flex-1 flex-col">
              {page === "home" && (
                <DashboardPage
                  dashboard={dashboard}
                  onNavigate={navigate}
                  allowedPages={permittedNav.map(({ id }) => id)}
                  username={session.username}
                  items={items}
                  challans={challans}
                  onSelectReport={setSelectedReport}
                />
              )}
              {page === "search" && (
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
                                className="search-result-surface overflow-hidden rounded-[2px] border bg-card"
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
                        <div className="search-result-surface rounded-[2px] border bg-card px-5 py-10 text-center">
                          <p className="font-medium">No matching records</p>
                          <p className="mt-1 text-sm text-muted-foreground">
                            Try a shorter phrase, record number, or a field such
                            as <code>in:party</code>.
                          </p>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="search-result-surface rounded-[2px] border bg-card px-5 py-10 text-center text-sm text-muted-foreground">
                      Enter a term above to search permitted records.
                    </div>
                  )}
                </section>
              )}
              {page === "database" && isAdministrator && adminToolsUnlocked && (
                <Suspense fallback={<PageLoading />}>
                  <DatabaseToolsPage
                    connection={officeConnection}
                    isAdministrator={isAdministrator}
                  />
                </Suspense>
              )}
              {page === "company" && isAdministrator && (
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
              {page === "accounts" && (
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
              {page === "items" && (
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
              {page === "pendingGoods" && (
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
              {page === "rateList" && <RateListPage items={items} company={companyProfile} logo={companyLogo} />}
              {page === "locations" && (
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
              {page === "transfer" && (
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
              {(page === "purchase" || page === "sale") && (
                <ChallanPage
                  type={page === "purchase" ? "PURCHASE" : "SALE"}
                  isAdministrator={session?.isAdministrator === true}
                  adminToolsUnlockedUntil={adminToolsUnlockedUntil}
                  onAdminToolsUnlocked={setAdminToolsUnlockedUntil}
                  rows={challans.filter(
                    (row) =>
                      row.type === (page === "purchase" ? "PURCHASE" : "SALE"),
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
              {page === "cheques" && (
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
              {page === "payment" && (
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
              {page === "reports" && (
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
                    onExit={() => navigate("home")}
                  />
                </Suspense>
              )}
              {page === "users" && isAdministrator && adminToolsUnlocked && (
                <UserRightsPage
                  currentUsername={session.username}
                  isAdministrator={isAdministrator}
                  users={users}
                  onRefresh={() =>
                    void officeBridge.users.list().then(setUsers)
                  }
                  onSave={async (value) => {
                    const updated = await officeBridge.users.save(value);
                    setUsers(await officeBridge.users.list());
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
                    setUsers(await officeBridge.users.list());
                    toast.success("User deleted");
                  }}
                />
              )}
              {page === "audit" && (
                <AuditLogPage
                  events={auditEvents}
                  onRefresh={() =>
                    void officeBridge.audit.list().then(setAuditEvents)
                  }
                />
              )}
              {page === "settings" && (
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
                />
              )}
              {page === "manual" && <ManualPage />}
              {page === "keybindings" && <KeybindingsPage />}
              </div>
            </main>
          </div>
          <AppStatusBar
            connection={officeConnection}
            username={session.username}
            busy={busy}
          />
          <CommandDialog
            open={paletteOpen}
            onOpenChange={setPaletteOpen}
            title="Command Palette"
            description="Search pages, reports, and actions. Use arrow keys and Enter to run a command."
          >
            <Command value={undefined} shouldFilter={false}>
              <CommandInput
                placeholder="Type a page, report, or action..."
                value={paletteQuery}
                onValueChange={setPaletteQuery}
              />
              <CommandList>
                <CommandEmpty>No matching commands. Try a page, report, or action name.</CommandEmpty>
                {paletteActions.filter(({ label, keywords }) => paletteMatches(label, keywords)).length > 0 && (
                  <CommandGroup heading="Actions">
                    {paletteActions.filter(({ label, keywords }) => paletteMatches(label, keywords)).map(({ label, icon, shortcut, run }) => (
                      <CommandItem key={label} value={`action ${label}`} onSelect={run}>
                        <Mdl2Icon name={icon} />{label}{shortcut && <CommandShortcut>{shortcut}</CommandShortcut>}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
                {permittedNav.filter(
                  ({ label }) => paletteMatches(label, "page navigation"),
                ).length > 0 && (
                  <CommandGroup heading="Pages">
                    {permittedNav
                      .filter(
                        ({ label }) =>
                          paletteMatches(label, "page navigation"),
                      )
                      .map(({ id, label, icon }) => (
                        <CommandItem
                          key={id}
                          value={`page ${label}`}
                          onSelect={() => navigate(id)}
                        >
                          <Mdl2Icon name={icon} />
                          {label}
                          <CommandShortcut>Open</CommandShortcut>
                        </CommandItem>
                      ))}
                  </CommandGroup>
                )}
                {session?.isAdministrator && adminToolsPasswordConfigured && (
                  <>
                    <CommandSeparator />
                    <CommandGroup heading="Admin Tools">
                      <CommandItem
                        value="lock admin tools"
                        disabled={!adminToolsUnlocked}
                        onSelect={() => {
                          void officeBridge.security.lockAdminTools().then(() => {
                            setAdminToolsUnlockedUntil(null);
                            if (page === "users" || page === "database") setPage("home");
                            setPaletteOpen(false);
                            toast.info("Admin Tools locked");
                          }).catch((error) => toast.error(error instanceof Error ? error.message : "Could not lock Admin Tools"));
                        }}
                      >
                        <Mdl2Icon name="lock" />
                        Lock Admin Tools
                        <CommandShortcut>{adminToolsUnlocked ? "Lock" : "Locked"}</CommandShortcut>
                      </CommandItem>
                    </CommandGroup>
                  </>
                )}
                {isAllowed("reports") &&
                  REPORT_NAMES.filter(
                    (name) => paletteMatches(name, "report"),
                  ).length > 0 && (
                    <>
                      <CommandSeparator />
                      <CommandGroup heading="Reports">
                        {REPORT_NAMES.filter(
                          (name) =>
                            paletteMatches(name, "report"),
                        ).map((name) => (
                          <CommandItem
                            key={`report-${name}`}
                            value={`report ${name}`}
                            onSelect={() => {
                              setSelectedReport(name);
                              navigate("reports");
                            }}
                          >
                            <Mdl2Icon name="history" />
                            {reportNavigationItems.find((report) => report.name === name)?.label ?? name}
                            <CommandShortcut>Report</CommandShortcut>
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </>
                  )}
              </CommandList>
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
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel onClick={() => setConfirmAction(null)}>
                  Cancel
                </AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    const action = confirmAction;
                    setConfirmAction(null);
                    if (action === "logout")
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
                    else if (action === "quit") void officeBridge.app.quit();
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
        actions={contextMenuView?.actions ?? []}
        onClose={() => setContextMenu(null)}
      />
    </>
  );
}
