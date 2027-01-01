import { useEffect, useState } from "react";
import { officeBridge } from "@/api/officeBridge";
import { Mdl2Icon, type Mdl2GlyphName } from "@/components/ui/mdl2-icon";
import { Button } from "@/components/ui/button";
import { FormSelect } from "@/components/forms/Fields";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  Account,
  Challan,
  Cheque,
  CompanyProfile,
  Dashboard,
  DashboardPreferences,
  Item,
  PendingGood,
} from "@/types";
import type { Page } from "@/app/navigation";
import type { InspectRecordTarget } from "@/components/RecordInspectorDialog";
import { cashAndBankAccounts } from "@/lib/account-hierarchy";
import { formatDate, formatMoney as money } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { REPORT_NAMES } from "@/lib/report-names";

const TASK_BUTTONS: Array<{ page: Page; label: string; detail: string; icon: Mdl2GlyphName }> = [
  { page: "purchase", label: "New purchase", detail: "Record stock received", icon: "download" },
  { page: "sale", label: "New sale", detail: "Record goods sold", icon: "upload" },
  { page: "payment", label: "Payment / receipt", detail: "Record money movement", icon: "walletCards" },
  { page: "paymentView", label: "Review payments", detail: "Browse payment and receipt vouchers", icon: "walletCards" },
  { page: "rateList", label: "Rate List", detail: "Check item rates and calculate discounts", icon: "calculator" },
  { page: "accounts", label: "Chart of Accounts", detail: "Review account balances and structure", icon: "bank" },
  { page: "items", label: "Chart of Items", detail: "Browse item details and stock", icon: "package" },
  { page: "locations", label: "Locations", detail: "Manage stock locations", icon: "mapPin" },
  { page: "transfer", label: "Stock transfer", detail: "Move stock between locations", icon: "arrowLeftRight" },
  { page: "cheques", label: "Cheque Receipt", detail: "Review payments and receipts by cheque", icon: "walletCards" },
  { page: "reports", label: "Reports", detail: "Open business reports", icon: "report" },
  { page: "company", label: "Company Profile", detail: "View company information", icon: "building" },
  { page: "users", label: "User Rights", detail: "Manage office access", icon: "permissions" },
  { page: "audit", label: "Audit Log", detail: "Review recorded activity", icon: "history" },
  { page: "database", label: "Database Tools", detail: "Manage database backups and checks", icon: "database" },
  { page: "settings", label: "Settings", detail: "Adjust application preferences", icon: "settings" },
  { page: "manual", label: "Manual", detail: "Open the office guide", icon: "bookOpen" },
  { page: "keybindings", label: "Keybindings", detail: "View keyboard shortcuts", icon: "keyboard" },
];

export function DashboardPage({
  dashboard,
  onNavigate,
  allowedPages,
  username,
  accounts,
  items,
  challans,
  cheques,
  pendingGoods,
  onSelectReport,
  onInspectRecord,
}: {
  dashboard: Dashboard | null;
  onNavigate: (page: Page) => void;
  allowedPages: Page[];
  username: string;
  accounts: Account[];
  items: Item[];
  challans: Challan[];
  cheques: Cheque[];
  pendingGoods: PendingGood[];
  onSelectReport: (name: string) => void;
  onInspectRecord?: (target: InspectRecordTarget) => void;
}) {
  const [now, setNow] = useState(() => new Date());
  const defaultTaskPins = ["purchase", "sale", "payment"];
  const defaultSnapshotPins = [
    "Cash & Bank",
    "Receivables",
    "Payables",
    "Today's Sales",
  ];
  const [pinnedTasks, setPinnedTasks] = useState<string[]>(defaultTaskPins);
  const [pinnedSnapshot, setPinnedSnapshot] = useState<string[]>([]);
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [showAllTasks, setShowAllTasks] = useState(false);
  const [showAllSnapshot, setShowAllSnapshot] = useState(false);
  const [reportSelectorOpen, setReportSelectorOpen] = useState(false);
  const [selectedReport, setSelectedReport] = useState("");
  useEffect(() => {
    let active = true;
    setPreferencesLoaded(false);
    void officeBridge.dashboard.preferences.get().then((saved) => {
      if (!active) return;
      setPinnedTasks(saved.pinnedTasks);
      setPinnedSnapshot(saved.pinnedSnapshot);
      setPreferencesLoaded(true);
    }).catch(() => { if (active) setPreferencesLoaded(true); });
    return () => { active = false; };
  }, [username]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const localDate = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(now).replaceAll("/", "-");
  const localTime = new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(now);
  const accountNames = new Map(accounts.map((account) => [account.code, account.description]));
  const liquidAccounts = cashAndBankAccounts(accounts);
  const cashAndBankBalance = liquidAccounts.reduce((sum, account) => {
    const signedOpening =
      account.openingBalanceSide === "CREDIT"
        ? -account.openingBalance
        : account.openingBalance;
    return sum + (account.closingBalance ?? signedOpening);
  }, 0);
  const unpaidSales = challans.filter(
    (row) => row.type === "SALE" && (row.remainingAmount ?? 0) > 0.005,
  );
  const unpaidPurchases = challans.filter(
    (row) => row.type === "PURCHASE" && (row.remainingAmount ?? 0) > 0.005,
  );
  const receivablesTotal = unpaidSales.reduce(
    (sum, row) => sum + (row.remainingAmount ?? 0),
    0,
  );
  const payablesTotal = unpaidPurchases.reduce(
    (sum, row) => sum + (row.remainingAmount ?? 0),
    0,
  );
  const last7Start = (() => {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - 6);
    return `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
  })();

  const stats: Array<{
    label: string;
    value: string | number;
    icon: Mdl2GlyphName;
    note?: string;
    targetPage?: Page;
  }> = [
    ...(allowedPages.includes("accounts") ? [{
      label: "Cash & Bank",
      value: money(cashAndBankBalance),
      icon: "bank" as Mdl2GlyphName,
      note: `${liquidAccounts.length} liquid account${liquidAccounts.length === 1 ? "" : "s"}`,
      targetPage: "accounts" as Page,
    }] : []),
    ...(allowedPages.includes("sale") ? [{
      label: "Receivables",
      value: money(receivablesTotal),
      icon: "upload" as Mdl2GlyphName,
      note: `${unpaidSales.length} unpaid sale${unpaidSales.length === 1 ? "" : "s"}`,
      targetPage: "sale" as Page,
    }] : []),
    ...(allowedPages.includes("purchase") ? [{
      label: "Payables",
      value: money(payablesTotal),
      icon: "download" as Mdl2GlyphName,
      note: `${unpaidPurchases.length} unpaid purchase${unpaidPurchases.length === 1 ? "" : "s"}`,
      targetPage: "purchase" as Page,
    }] : []),
    ...(allowedPages.includes("sale") ? [{
      label: "Today's Sales",
      value:
        dashboard?.counts.salesToday == null
          ? "—"
          : money(dashboard.counts.salesToday),
      icon: "upload" as Mdl2GlyphName,
      note: "Posted today",
      targetPage: "sale" as Page,
    }] : []),
    ...(allowedPages.includes("purchase") ? [{
      label: "Today's Purchases",
      value:
        dashboard?.counts.purchasesToday == null
          ? "—"
          : money(dashboard.counts.purchasesToday),
      icon: "download" as Mdl2GlyphName,
      note: "Posted today",
      targetPage: "purchase" as Page,
    }] : []),
    ...(allowedPages.includes("items") ? [{
      label: "Stock Value",
      value: money(items.reduce((sum, item) => sum + item.stockQuantity * item.purchaseRate, 0)),
      icon: "building" as Mdl2GlyphName,
      note: "At purchase rates",
      targetPage: "items" as Page,
    }, {
      label: "Stock Quantity",
      value: items.reduce((sum, item) => sum + item.stockQuantity, 0).toLocaleString("en-US"),
      icon: "package" as Mdl2GlyphName,
      note: "Across all items",
      targetPage: "items" as Page,
    }] : []),
    ...(allowedPages.includes("sale") ? [{
      label: "Sales · last 7 days",
      value: money(challans.filter((row) => row.type === "SALE" && row.date >= last7Start).reduce((sum, row) => sum + row.total, 0)),
      icon: "upload" as Mdl2GlyphName,
      note: "Posted sales challans",
      targetPage: "sale" as Page,
    }] : []),
    ...(allowedPages.includes("purchase") ? [{
      label: "Purchases · last 7 days",
      value: money(challans.filter((row) => row.type === "PURCHASE" && row.date >= last7Start).reduce((sum, row) => sum + row.total, 0)),
      icon: "download" as Mdl2GlyphName,
      note: "Posted purchase challans",
      targetPage: "purchase" as Page,
    }] : []),
    ...((allowedPages.includes("sale") || allowedPages.includes("purchase")) && dashboard?.counts.challansToday != null ? [{
      label: "Today's Challans",
      value: dashboard.counts.challansToday,
      icon: "report" as Mdl2GlyphName,
      note: "Created today",
      targetPage: (allowedPages.includes("sale") ? "sale" : "purchase") as Page,
    }] : []),
  ];
  const snapshotInventory = stats.map((stat) => ({ ...stat, id: stat.label }));
  useEffect(() => {
    if (!preferencesLoaded) return;
    const validPins = pinnedSnapshot.filter((id) =>
      snapshotInventory.some((entry) => entry.id === id),
    );
    if (!validPins.length) {
      const defaults = defaultSnapshotPins.filter((id) =>
        snapshotInventory.some((entry) => entry.id === id),
      );
      setPinnedSnapshot(
        defaults.length ? defaults : snapshotInventory.slice(0, 4).map(({ id }) => id),
      );
    }
  }, [snapshotInventory.length, preferencesLoaded]);
  useEffect(() => {
    if (!preferencesLoaded) return;
    void officeBridge.dashboard.preferences.save({ pinnedTasks, pinnedSnapshot } satisfies DashboardPreferences).catch(() => undefined);
  }, [preferencesLoaded, pinnedTasks, pinnedSnapshot]);
  const availableTasks = TASK_BUTTONS.filter(({ page }) => allowedPages.includes(page));
  const visibleTasks = pinnedTasks.flatMap((page) => { const task = availableTasks.find((entry) => entry.page === page); return task ? [task] : []; });
  const visibleSnapshot = pinnedSnapshot.flatMap((id) => { const value = snapshotInventory.find((entry) => entry.id === id); return value ? [value] : []; });
  const displayedTasks = showAllTasks ? visibleTasks : visibleTasks.slice(0, 6);
  const displayedSnapshot = showAllSnapshot ? visibleSnapshot : visibleSnapshot.slice(0, 4);
  const reorder = (values: string[], dragged: string, target: string) => { const from = values.indexOf(dragged); const to = values.indexOf(target); if (from < 0 || to < 0 || from === to) return values; const next = [...values]; next.splice(from, 1); next.splice(to, 0, dragged); return next; };
  const week = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(now); day.setHours(0, 0, 0, 0); day.setDate(day.getDate() - (6 - index));
    const iso = `${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,'0')}-${String(day.getDate()).padStart(2,'0')}`;
    const values = challans.filter((row) => row.date === iso).reduce((sum, row) => { if (row.type === 'SALE' && allowedPages.includes("sale")) sum.sales += row.total; else if (row.type === 'PURCHASE' && allowedPages.includes("purchase")) sum.purchases += row.total; return sum; }, { sales: 0, purchases: 0 });
    return { iso, label: new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(day), ...values };
  });
  const chartMax = Math.max(0, ...week.flatMap((day) => [day.sales, day.purchases]));
  const hasWeekActivity = chartMax > 0;
  const attentionCheques = allowedPages.includes("cheques")
    ? cheques
        .filter((row) => row.status === "PENDING" || row.status === "BOUNCED")
        .sort((left, right) => left.date.localeCompare(right.date))
        .slice(0, 8)
    : [];
  const unpaidChallansQueue = challans
    .filter(
      (row) =>
        ((row.type === "SALE" && allowedPages.includes("sale")) ||
          (row.type === "PURCHASE" && allowedPages.includes("purchase"))) &&
        (row.remainingAmount ?? 0) > 0.005,
    )
    .sort((left, right) => (right.remainingAmount ?? 0) - (left.remainingAmount ?? 0))
    .slice(0, 8);
  const lowStockItems = allowedPages.includes("items")
    ? items
        .filter((item) => item.stockQuantity <= 0)
        .sort((left, right) => left.stockQuantity - right.stockQuantity)
        .slice(0, 6)
    : [];
  const openPendingGoods = allowedPages.includes("pendingGoods")
    ? pendingGoods.slice(0, 6)
    : [];
  const challanByNumber = new Map(challans.map((row) => [row.number, row]));
  const defaultAttentionTab = allowedPages.includes("cheques")
    ? "cheques"
    : allowedPages.includes("sale") || allowedPages.includes("purchase")
      ? "unpaid"
      : "stock";
  return (
    <section className="win10-page dashboard-page flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">{localDate} · {localTime}</p>
          <h1 className="font-heading mt-1 text-2xl font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-3xl">Home</h1>
        </div>
        <Button type="button" variant="outline" size="icon-sm" aria-label="Customize home" onClick={() => setPreferencesOpen(true)}>
          <Mdl2Icon name="edit" />
        </Button>
      </header>
      <div className="dashboard-overview-grid grid items-stretch gap-4">
      <section aria-labelledby="start-work-heading" className="dashboard-quick-section flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="start-work-heading" className="text-sm font-semibold text-foreground">Quick actions</h2>
          {visibleTasks.length > 6 && (
            <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground" onClick={() => setShowAllTasks((current) => !current)}>
              {showAllTasks ? "Show less" : `Show all (${visibleTasks.length})`}
            </Button>
          )}
        </div>
        <div className="dashboard-quick-grid">
        {displayedTasks.map(({ page, label, icon }) => (
            <Button key={page} draggable data-nav-page={page} data-nav-label={label} variant="outline" className="group h-9 min-h-9 w-auto max-w-full justify-start gap-2.5 rounded-lg border-border bg-card px-3 py-1.5 text-left transition-colors hover:bg-muted/50" onDragStart={(event) => event.dataTransfer.setData("text/plain", page)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); setPinnedTasks((current) => reorder(current, event.dataTransfer.getData("text/plain"), page)); }} onClick={() => page === "reports" ? setReportSelectorOpen(true) : onNavigate(page)}>
              <span className="grid size-6 shrink-0 place-items-center rounded-md bg-primary/10 text-primary"><Mdl2Icon name={icon} className="size-3.5" /></span>
              <span className="whitespace-nowrap text-sm font-semibold leading-tight text-foreground">{label}</span>
              <Mdl2Icon name="chevronRight" className="size-4 shrink-0 text-muted-foreground" />
            </Button>
          ))}
        </div>
      </section>
      <Dialog open={reportSelectorOpen} onOpenChange={setReportSelectorOpen}>
        <DialogContent className="p-6 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Choose a report</DialogTitle>
            <DialogDescription>Search for a report to open.</DialogDescription>
          </DialogHeader>
          <FormSelect
            id="dashboard-report-picker"
            value={selectedReport}
            onChange={(report) => {
              if (!report) return;
              setSelectedReport(report);
              onSelectReport(report);
              setReportSelectorOpen(false);
              onNavigate("reports");
            }}
            options={REPORT_NAMES.map((name) => ({
              value: name,
              label: name === "Stock Ledger" ? "Stock Movement Ledger" : name === "Stock Ledger Item Wise" ? "Item-wise Stock Balance" : name,
            }))}
            placeholder="Search reports"
            ariaLabel="Choose a report"
            clearable={false}
            searchable
          />
        </DialogContent>
      </Dialog>
      <section aria-labelledby="office-summary-heading" className="dashboard-values flex min-w-0 flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="office-summary-heading" className="text-sm font-semibold text-foreground">Office snapshot</h2>
        {visibleSnapshot.length > 4 && (
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground" onClick={() => setShowAllSnapshot((current) => !current)}>
            {showAllSnapshot ? "Show less" : `Show all (${visibleSnapshot.length})`}
          </Button>
        )}
      </div>
      {displayedSnapshot.length > 0 && <div aria-label="Office summary" className="dashboard-summary-grid grid gap-2">
        {displayedSnapshot.map(({ id, label, value, icon, note, targetPage }) => (
          <button
            key={id}
            type="button"
            draggable
            onClick={() => targetPage && onNavigate(targetPage)}
            className="dashboard-summary-item flex min-h-20 min-w-0 cursor-pointer flex-col justify-between gap-1.5 rounded-lg border border-border/70 bg-card p-3 text-left transition-colors hover:border-foreground/25 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onDragStart={(event) => event.dataTransfer.setData("text/plain", `snapshot:${id}`)}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              setPinnedSnapshot((current) => reorder(current, event.dataTransfer.getData("text/plain").replace(/^snapshot:/, ""), id));
            }}
          >
            <div className="flex w-full min-w-0 items-center justify-between gap-2">
              <p className="min-w-0 truncate text-xs font-medium text-muted-foreground">{label}</p>
              <span className="grid size-6 shrink-0 place-items-center rounded bg-muted text-muted-foreground"><Mdl2Icon name={icon} className="size-3.5" /></span>
            </div>
            <div className="w-full min-w-0">
              <p className="truncate text-lg font-semibold tracking-tight tabular-nums">{value}</p>
              {note && <p className="truncate text-[11px] text-muted-foreground">{note}</p>}
            </div>
          </button>
        ))}
      </div>}
      </section>
      </div>
      <Dialog open={preferencesOpen} onOpenChange={setPreferencesOpen}>
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[min(54rem,calc(100vw-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
          <DialogHeader>
            <DialogTitle>Customize your home page</DialogTitle>
            <DialogDescription>Choose which shortcuts and snapshot values appear. Drag pinned entries to change their order. These choices sync with the office.</DialogDescription>
          </DialogHeader>
          <div className="grid min-h-0 flex-1 gap-5 px-5 py-5 sm:grid-cols-2 sm:gap-6 sm:px-6">
            <fieldset className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-2">
              <legend className="mb-1 font-semibold">Pinned buttons</legend>
              <div className="min-h-0 space-y-2 overflow-y-auto pr-1">
              {[...availableTasks].sort((a,b) => (pinnedTasks.indexOf(a.page) < 0 ? Number.MAX_SAFE_INTEGER : pinnedTasks.indexOf(a.page)) - (pinnedTasks.indexOf(b.page) < 0 ? Number.MAX_SAFE_INTEGER : pinnedTasks.indexOf(b.page))).map(({ page, label, detail }) => (
                <label key={page} draggable={pinnedTasks.includes(page)} onDragStart={(event) => event.dataTransfer.setData("text/plain", page)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); setPinnedTasks((current) => reorder(current, event.dataTransfer.getData("text/plain"), page)); }} className="flex cursor-grab items-start gap-3 rounded-md border border-border px-3 py-2 hover:bg-muted/50">
                  <Checkbox className="self-center" checked={pinnedTasks.includes(page)} onCheckedChange={(checked) => setPinnedTasks((current) => checked ? [...current, page] : current.filter((entry) => entry !== page))} />
                  <span className="grid gap-0.5"><span className="font-medium">{label}</span><span className="text-xs text-muted-foreground">{detail}</span></span>
                </label>
              ))}
              </div>
            </fieldset>
            <fieldset className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-2">
              <legend className="mb-1 font-semibold">Snapshot values</legend>
              <div className="min-h-0 space-y-2 overflow-y-auto pr-1">
              {[...snapshotInventory].sort((a,b) => (pinnedSnapshot.indexOf(a.id) < 0 ? Number.MAX_SAFE_INTEGER : pinnedSnapshot.indexOf(a.id)) - (pinnedSnapshot.indexOf(b.id) < 0 ? Number.MAX_SAFE_INTEGER : pinnedSnapshot.indexOf(b.id))).map(({ id, label, note }) => (
                <label key={id} draggable={pinnedSnapshot.includes(id)} onDragStart={(event) => event.dataTransfer.setData("text/plain", `snapshot:${id}`)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); setPinnedSnapshot((current) => reorder(current, event.dataTransfer.getData("text/plain").replace(/^snapshot:/, ""), id)); }} className="flex cursor-grab items-start gap-3 rounded-md border border-border px-3 py-2 hover:bg-muted/50">
                  <Checkbox className="self-center" checked={pinnedSnapshot.includes(id)} onCheckedChange={(checked) => setPinnedSnapshot((current) => checked ? [...current, id] : current.filter((entry) => entry !== id))} />
                  <span className="grid gap-0.5"><span className="font-medium">{label}</span>{note && <span className="text-xs text-muted-foreground">{note}</span>}</span>
                </label>
              ))}
              </div>
            </fieldset>
          </div>
          <DialogFooter className="mx-0 mb-0 rounded-none px-5 py-4 sm:px-6">
            <Button type="button" variant="outline" onClick={() => {
              setPinnedTasks(defaultTaskPins);
              const defaults = defaultSnapshotPins.filter((id) =>
                snapshotInventory.some((entry) => entry.id === id),
              );
              setPinnedSnapshot(defaults.length ? defaults : snapshotInventory.slice(0, 4).map(({ id }) => id));
            }}>Restore defaults</Button>
            <Button type="button" onClick={() => setPreferencesOpen(false)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <section aria-label="Activity and action queue" className="dashboard-activity-grid grid items-stretch gap-4">
      {(allowedPages.includes("sale") || allowedPages.includes("purchase")) && <Card className="h-full">
        <CardHeader><CardTitle className="text-base">{allowedPages.includes("sale") && allowedPages.includes("purchase") ? "Sales and purchases" : allowedPages.includes("sale") ? "Sales activity" : "Purchase activity"} · last 7 days</CardTitle><CardDescription>Daily totals from posted challans.</CardDescription></CardHeader>
        <CardContent className="flex flex-1 flex-col">
          <div className="mb-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">{allowedPages.includes("sale") && <span className="flex items-center gap-2"><i className="size-2.5 rounded-md bg-primary"/>Sales</span>}{allowedPages.includes("purchase") && <span className="flex items-center gap-2"><i className="size-2.5 rounded-md bg-muted-foreground/40"/>Purchases</span>}</div>
          {hasWeekActivity ? (
            <div aria-label="Daily transaction bar chart" className="grid min-h-44 flex-1 grid-cols-7 items-end gap-2 sm:min-h-52 sm:gap-5">
              {week.map((day) => (
                <div key={day.iso} className="flex h-full min-w-0 flex-col items-center justify-end gap-2">
                  <div className="flex h-[calc(100%-1.5rem)] w-full items-end justify-center gap-1">
                    {allowedPages.includes("sale") && <Tooltip><TooltipTrigger render={<div aria-label={`Sales ${money(day.sales)}`} role="img" tabIndex={0} className="w-2/5 rounded-t-md bg-primary transition-opacity outline-none hover:opacity-85 focus-visible:ring-2 focus-visible:ring-ring" style={{ height: day.sales ? `${Math.max(4, day.sales / chartMax * 100)}%` : "0%" }} />} /><TooltipContent>Sales · {day.label}: {money(day.sales)}</TooltipContent></Tooltip>}
                    {allowedPages.includes("purchase") && <Tooltip><TooltipTrigger render={<div aria-label={`Purchases ${money(day.purchases)}`} role="img" tabIndex={0} className="w-2/5 rounded-t-md bg-muted-foreground/40 transition-opacity outline-none hover:opacity-85 focus-visible:ring-2 focus-visible:ring-ring" style={{ height: day.purchases ? `${Math.max(4, day.purchases / chartMax * 100)}%` : "0%" }} />} /><TooltipContent>Purchases · {day.label}: {money(day.purchases)}</TooltipContent></Tooltip>}
                  </div>
                  <span className="text-xs text-muted-foreground">{day.label}</span>
                  <span className="sr-only">{allowedPages.includes("sale") ? `Sales ${money(day.sales)}; ` : ""}{allowedPages.includes("purchase") ? `purchases ${money(day.purchases)}` : ""}</span>
                </div>
              ))}
            </div>
          ) : <p className="grid flex-1 place-items-center rounded-md bg-muted/60 px-4 py-8 text-center text-base text-muted-foreground">No sales or purchases recorded in the last seven days.</p>}
        </CardContent>
      </Card>}
      {(allowedPages.includes("cheques") || allowedPages.includes("sale") || allowedPages.includes("purchase") || allowedPages.includes("items")) && (
        <Card className="h-full">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Needs attention</CardTitle>
            <CardDescription>Open cheques, unpaid challans, and stock alerts.</CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs defaultValue={defaultAttentionTab}>
              <TabsList className="mb-3 grid w-full grid-cols-3">
                {allowedPages.includes("cheques") && (
                  <TabsTrigger value="cheques" className="gap-1.5 text-xs">
                    Cheques
                    {attentionCheques.length > 0 && <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">{attentionCheques.length}</Badge>}
                  </TabsTrigger>
                )}
                {(allowedPages.includes("sale") || allowedPages.includes("purchase")) && (
                  <TabsTrigger value="unpaid" className="gap-1.5 text-xs">
                    Unpaid
                    {unpaidChallansQueue.length > 0 && <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">{unpaidChallansQueue.length}</Badge>}
                  </TabsTrigger>
                )}
                {allowedPages.includes("items") && (
                  <TabsTrigger value="stock" className="gap-1.5 text-xs">
                    Pending
                    {(lowStockItems.length + openPendingGoods.length) > 0 && (
                      <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">{lowStockItems.length + openPendingGoods.length}</Badge>
                    )}
                  </TabsTrigger>
                )}
              </TabsList>
              {allowedPages.includes("cheques") && (
                <TabsContent value="cheques">
                  <Table tableContainerClassName="max-h-60 overflow-auto">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Party</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {attentionCheques.map((row) => (
                        <TableRow key={row.number} className="cursor-pointer" onClick={() => onInspectRecord ? onInspectRecord({ kind: "cheque", number: row.number }) : onNavigate("cheques")}>
                          <TableCell className="font-medium">{accountNames.get(row.party) ?? row.party}</TableCell>
                          <TableCell>{formatDate(row.date)}</TableCell>
                          <TableCell>
                            <Badge variant={row.status === "BOUNCED" ? "destructive" : "secondary"} className="h-5 px-2 text-[10px]">
                              {row.status === "PENDING" ? "Waiting" : row.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{money(row.amount)}</TableCell>
                        </TableRow>
                      ))}
                      {!attentionCheques.length && (
                        <TableRow><TableCell colSpan={4} className="h-20 text-center text-muted-foreground">No pending or bounced cheques.</TableCell></TableRow>
                      )}
                    </TableBody>
                  </Table>
                </TabsContent>
              )}
              {(allowedPages.includes("sale") || allowedPages.includes("purchase")) && (
                <TabsContent value="unpaid">
                  <Table tableContainerClassName="max-h-60 overflow-auto">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Document</TableHead>
                        <TableHead>Party</TableHead>
                        <TableHead className="text-right">Remaining</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {unpaidChallansQueue.map((row) => (
                        <TableRow key={row.number} className="cursor-pointer" onClick={() => onInspectRecord ? onInspectRecord({ kind: "challan", number: row.number }) : onNavigate(row.type === "SALE" ? "sale" : "purchase")}>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <span className="font-medium">{row.number}</span>
                              <Badge variant={row.type === "SALE" ? "default" : "secondary"} className="h-5 px-1.5 text-[10px]">{row.type}</Badge>
                            </div>
                          </TableCell>
                          <TableCell>{accountNames.get(row.party) ?? row.party}</TableCell>
                          <TableCell className="text-right font-medium tabular-nums">{money(row.remainingAmount ?? 0)}</TableCell>
                        </TableRow>
                      ))}
                      {!unpaidChallansQueue.length && (
                        <TableRow><TableCell colSpan={3} className="h-20 text-center text-muted-foreground">All visible challans are settled.</TableCell></TableRow>
                      )}
                    </TableBody>
                  </Table>
                </TabsContent>
              )}
              {allowedPages.includes("items") && (
                <TabsContent value="stock">
                  <Table tableContainerClassName="max-h-60 overflow-auto">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Item / Party</TableHead>
                        <TableHead>Alert</TableHead>
                        <TableHead className="text-right">Qty</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {lowStockItems.map((item) => (
                        <TableRow key={`stock:${item.code}`} className="cursor-pointer" onClick={() => onInspectRecord ? onInspectRecord({ kind: "item", code: item.code }) : onNavigate("items")}>
                          <TableCell className="font-medium">{item.description}</TableCell>
                          <TableCell>
                            <Badge variant={item.stockQuantity < 0 ? "destructive" : "secondary"} className="h-5 px-1.5 text-[10px]">
                              {item.stockQuantity < 0 ? "Negative" : "Out of stock"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{item.stockQuantity}</TableCell>
                        </TableRow>
                      ))}
                      {openPendingGoods.map((row) => (
                        <TableRow key={`pending:${row.id}`} className="cursor-pointer" onClick={() => onNavigate("pendingGoods")}>
                          <TableCell className="font-medium">{row.itemName} · {row.partyName}</TableCell>
                          <TableCell><Badge variant="outline" className="h-5 px-1.5 text-[10px]">Pending goods</Badge></TableCell>
                          <TableCell className="text-right tabular-nums">{row.quantity}</TableCell>
                        </TableRow>
                      ))}
                      {!lowStockItems.length && !openPendingGoods.length && (
                        <TableRow><TableCell colSpan={3} className="h-20 text-center text-muted-foreground">No out-of-stock or pending goods alerts.</TableCell></TableRow>
                      )}
                    </TableBody>
                  </Table>
                </TabsContent>
              )}
            </Tabs>
          </CardContent>
        </Card>
      )}
      </section>
      {dashboard?.canSeeRecent && (
        <section className="grid gap-3">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent challans</CardTitle>
              <CardDescription>
                Latest purchase and sale documents recorded here. Click a row to open.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table tableContainerClassName="max-h-80 overflow-auto">
                <TableHeader>
                  <TableRow>
                    <TableHead>Document</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Party</TableHead>
                    <TableHead>Payment</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(dashboard?.recent ?? []).map((row) => {
                    const detail = challanByNumber.get(row.number);
                    const remaining = detail?.remainingAmount ?? 0;
                    const isPaid = detail ? remaining <= 0.005 : false;
                    const isPartial = detail ? remaining > 0.005 && remaining < row.total - 0.005 : false;
                    return (
                    <TableRow
                      key={row.number}
                      className="cursor-pointer"
                      onClick={() => onInspectRecord ? onInspectRecord({ kind: "challan", number: row.number }) : onNavigate(row.type === "SALE" ? "sale" : "purchase")}
                    >
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{row.number}</span>
                          <Badge variant={row.type === "SALE" ? "default" : "secondary"} className="h-5 px-2 text-[10px]">
                            {row.type}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell>{formatDate(row.date)}</TableCell>
                      <TableCell>{row.party}</TableCell>
                      <TableCell>
                        {detail ? (
                          isPaid ? (
                            <Badge variant="outline" className="h-5 px-2 text-[10px]">Paid</Badge>
                          ) : (
                            <Badge variant={isPartial ? "secondary" : "destructive"} className="h-5 px-2 text-[10px]">
                              {isPartial ? `Due ${money(remaining)}` : "Unpaid"}
                            </Badge>
                          )
                        ) : "—"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {money(row.total)}
                      </TableCell>
                    </TableRow>
                    );
                  })}
                  {!dashboard?.recent.length && (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="h-24 text-center text-muted-foreground"
                      >
                        No challans recorded yet.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </section>
      )}
      {dashboard &&
        [
          { page: "accounts" as const, label: "Create your account structure", count: dashboard.counts.accounts },
          { page: "items" as const, label: "Add the items you handle", count: dashboard.counts.items },
        ].some((task) => task.count === 0 && allowedPages.includes(task.page)) && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Getting started</CardTitle>
              <CardDescription>Optional setup for this office database.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {[
                { page: "accounts" as const, label: "Create your account structure", count: dashboard.counts.accounts },
                { page: "items" as const, label: "Add the items you handle", count: dashboard.counts.items },
              ].filter((task) => task.count === 0 && allowedPages.includes(task.page)).map((task) => (
                <Button key={task.page} variant="outline" data-nav-page={task.page} data-nav-label={task.label} onClick={() => onNavigate(task.page)}>{task.label}</Button>
              ))}
            </CardContent>
          </Card>
        )}
    </section>
  );
}

export function CompanyBusinessCard({
  company,
  logo,
  variant = "hero",
}: {
  company: CompanyProfile | null;
  logo: string | null;
  variant?: "hero" | "card";
}) {
  const name = company?.name.trim() || "Company profile not set up";
  const details = [
    ["Address", company?.address.trim()],
    ["Phone", company?.phone.trim()],
    ["Fiscal year", company?.fiscalYear.trim()],
  ].filter((detail): detail is [string, string] => Boolean(detail[1]));
  if (variant === "hero") {
    return (
      <div
        className="flex min-w-0 items-start gap-2"
        aria-label="Company information"
      >
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center overflow-hidden rounded-md bg-muted text-muted-foreground [&_[data-mdl2-icon]]:translate-y-0">
          {logo ? (
            <img src={logo} alt="" className="size-full object-contain p-1 dark:bg-white" />
          ) : (
            <Mdl2Icon name="building" className="size-4" />
          )}
        </span>
        <div className="grid min-w-0 gap-1">
          <p className="break-words text-sm font-medium">{name}</p>
          {details.length ? (
            <dl className="grid min-w-0 gap-1 text-xs text-muted-foreground">
              {details.map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="mr-1 inline font-medium">{label}:</dt>
                  <dd className="inline break-words">{value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-xs text-muted-foreground">
              Company details not set
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <Card className="w-full">
      <CardHeader className="flex flex-row items-center gap-4 p-5 sm:p-6">
        <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-md border bg-muted/50 text-muted-foreground [&_[data-mdl2-icon]]:translate-y-0">
          {logo ? (
            <img src={logo} alt="" className="size-full object-contain p-2 dark:bg-white" />
          ) : (
            <Mdl2Icon name="building" className="size-8" />
          )}
        </span>
        <CardTitle className="min-w-0 break-words text-lg leading-snug sm:text-xl">
          {name}
        </CardTitle>
      </CardHeader>
      {details.length > 0 && (
        <CardContent className="pt-0">
          <dl className="grid gap-4 border-t pt-4 sm:grid-cols-2">
            {details.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs font-medium text-muted-foreground">
                  {label}
                </dt>
                <dd className="mt-1 break-words text-sm">{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      )}
    </Card>
  );
}
