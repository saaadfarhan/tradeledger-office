import { useEffect, useState } from "react";
import { officeBridge } from "@/api/officeBridge";
import { Mdl2Icon, type Mdl2GlyphName } from "@/components/ui/mdl2-icon";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/forms/DatePicker";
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
import type { Challan, CompanyProfile, Dashboard, DashboardPreferences, Item } from "@/types";
import type { Page } from "@/app/navigation";
import { formatDate, formatMoney as money } from "@/lib/formatters";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { REPORT_NAMES } from "@/lib/report-names";

const TASK_BUTTONS: Array<{ page: Page; label: string; detail: string; icon: Mdl2GlyphName }> = [
  { page: "purchase", label: "New purchase", detail: "Record stock received", icon: "download" },
  { page: "sale", label: "New sale", detail: "Record goods sold", icon: "upload" },
  { page: "payment", label: "Payment / receipt", detail: "Record money movement", icon: "walletCards" },
  { page: "paymentView", label: "Payment / receipt", detail: "Review money movement", icon: "walletCards" },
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
  items,
  challans,
  onSelectReport,
}: {
  dashboard: Dashboard | null;
  onNavigate: (page: Page) => void;
  allowedPages: Page[];
  username: string;
  items: Item[];
  challans: Challan[];
  onSelectReport: (name: string) => void;
}) {
  const [now, setNow] = useState(() => new Date());
  const [brandDate, setBrandDate] = useState(dashboard?.today ?? "");
  const defaultTaskPins = ["purchase", "sale", "payment", "rateList"];
  const [pinnedTasks, setPinnedTasks] = useState<string[]>(defaultTaskPins);
  const [pinnedSnapshot, setPinnedSnapshot] = useState<string[]>([]);
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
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
    if (!brandDate && dashboard?.today) setBrandDate(dashboard.today);
  }, [brandDate, dashboard?.today]);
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
  const stats = [
    ...(allowedPages.includes("accounts") ? [{
      label: "Total Accounts",
      value: dashboard?.counts.accounts ?? "—",
      icon: "bank" as Mdl2GlyphName,
      note: "In the chart of accounts",
    }] : []),
    ...(allowedPages.includes("items") ? [{
      label: "Total Items",
      value: dashboard?.counts.items ?? "—",
      icon: "package" as Mdl2GlyphName,
      note: "In the item list",
    }, {
      label: "Stock Quantity",
      value: items.reduce((sum, item) => sum + item.stockQuantity, 0).toLocaleString("en-US"),
      icon: "package" as Mdl2GlyphName,
      note: "Across all items",
    }, { label: "Stock Value", value: money(items.reduce((sum, item) => sum + item.stockQuantity * item.purchaseRate, 0)), icon: "building" as Mdl2GlyphName, note: "At purchase rates" }] : []),
    ...(allowedPages.includes("sale") ? [{
      label: "Today's Sales",
      value:
        dashboard?.counts.salesToday == null
          ? "—"
          : money(dashboard.counts.salesToday),
      icon: "upload" as Mdl2GlyphName,
    }] : []),
    ...(allowedPages.includes("purchase") ? [{
      label: "Today's Purchases",
      value:
        dashboard?.counts.purchasesToday == null
          ? "—"
          : money(dashboard.counts.purchasesToday),
      icon: "download" as Mdl2GlyphName,
    }] : []),
    ...(allowedPages.includes("sale") ? [{
      label: "Sales · last 7 days",
      value: money(challans.filter((row) => row.type === "SALE" && row.date >= (() => { const start = new Date(now); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - 6); return `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`; })()).reduce((sum, row) => sum + row.total, 0)),
      icon: "upload" as Mdl2GlyphName,
      note: "Posted sales challans",
    }] : []),
    ...(allowedPages.includes("purchase") ? [{
      label: "Purchases · last 7 days",
      value: money(challans.filter((row) => row.type === "PURCHASE" && row.date >= (() => { const start = new Date(now); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - 6); return `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`; })()).reduce((sum, row) => sum + row.total, 0)),
      icon: "download" as Mdl2GlyphName,
      note: "Posted purchase challans",
    }] : []),
    ...((allowedPages.includes("sale") || allowedPages.includes("purchase")) ? [{
      label: "Unpaid Balance",
      value: money(challans.filter((row) => (row.type === "SALE" && allowedPages.includes("sale")) || (row.type === "PURCHASE" && allowedPages.includes("purchase"))).reduce((sum, row) => sum + (row.remainingAmount ?? 0), 0)),
      icon: "walletCards" as Mdl2GlyphName,
      note: "Across visible challan types",
    }] : []),
    ...((allowedPages.includes("sale") || allowedPages.includes("purchase")) && dashboard?.counts.challansToday != null ? [{
      label: "Today's Challans",
      value: dashboard.counts.challansToday,
      icon: "report" as Mdl2GlyphName,
      note: "Created today",
    }] : []),
  ];
  const snapshotInventory = [
    ...stats.map((stat) => ({ ...stat, id: stat.label })),
    ...(dashboard?.stockedItems != null ? [{ id: "Items in stock", label: "Items in stock", value: dashboard.stockedItems, icon: "package" as Mdl2GlyphName, note: "With a positive balance" }] : []),
  ];
  useEffect(() => {
    if (preferencesLoaded && !pinnedSnapshot.length) setPinnedSnapshot(snapshotInventory.map(({ id }) => id));
  }, [snapshotInventory.length, preferencesLoaded]);
  useEffect(() => {
    if (!preferencesLoaded) return;
    void officeBridge.dashboard.preferences.save({ pinnedTasks, pinnedSnapshot } satisfies DashboardPreferences).catch(() => undefined);
  }, [preferencesLoaded, pinnedTasks, pinnedSnapshot]);
  const availableTasks = TASK_BUTTONS.filter(({ page }) => allowedPages.includes(page));
  const visibleTasks = pinnedTasks.flatMap((page) => { const task = availableTasks.find((entry) => entry.page === page); return task ? [task] : []; });
  const visibleSnapshot = pinnedSnapshot.flatMap((id) => { const value = snapshotInventory.find((entry) => entry.id === id); return value ? [value] : []; });
  const reorder = (values: string[], dragged: string, target: string) => { const from = values.indexOf(dragged); const to = values.indexOf(target); if (from < 0 || to < 0 || from === to) return values; const next = [...values]; next.splice(from, 1); next.splice(to, 0, dragged); return next; };
  const week = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(now); day.setHours(0, 0, 0, 0); day.setDate(day.getDate() - (6 - index));
    const iso = `${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,'0')}-${String(day.getDate()).padStart(2,'0')}`;
    const values = challans.filter((row) => row.date === iso).reduce((sum, row) => { if (row.type === 'SALE' && allowedPages.includes("sale")) sum.sales += row.total; else if (row.type === 'PURCHASE' && allowedPages.includes("purchase")) sum.purchases += row.total; return sum; }, { sales: 0, purchases: 0 });
    return { iso, label: new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(day), ...values };
  });
  const chartMax = Math.max(0, ...week.flatMap((day) => [day.sales, day.purchases]));
  const hasWeekActivity = chartMax > 0;
  const brandTotals = new Map<string, { purchases: number; sales: number }>();
  for (const challan of challans) {
    if (challan.date !== brandDate) continue;
    if (challan.type === "SALE" && !allowedPages.includes("sale")) continue;
    if (challan.type === "PURCHASE" && !allowedPages.includes("purchase")) continue;
    if (challan.type !== "SALE" && challan.type !== "PURCHASE") continue;
    for (const line of challan.lines) {
      const brand = line.brand.trim() || "Unbranded";
      const total = brandTotals.get(brand) ?? { purchases: 0, sales: 0 };
      if (challan.type === "SALE") total.sales += line.amount;
      else total.purchases += line.amount;
      brandTotals.set(brand, total);
    }
  }
  const sortedBrandTotals = [...brandTotals.entries()].sort(([left], [right]) => left.localeCompare(right));
  return (
    <section className="win10-page dashboard-page flex flex-col gap-6">
      <header className="flex flex-col justify-between gap-4 border-b border-border pb-4 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{localDate} · {localTime}</p>
          <h1 className="font-heading mt-1 text-2xl font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-3xl">Welcome back, {username}</h1>
          <p className="mt-1 text-base text-muted-foreground">What would you like to work on?</p>
        </div>
      </header>
      <div className="dashboard-overview-grid -my-4 grid items-start gap-6">
      <section aria-labelledby="start-work-heading" className="dashboard-quick-section min-w-0 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="start-work-heading" className="text-xl font-semibold">Start with a common task</h2>
          <Tooltip>
            <TooltipTrigger render={<Button type="button" variant="ghost" size="icon-sm" aria-label="Customize common tasks" onClick={() => setPreferencesOpen(true)} />}><Mdl2Icon name="edit" /></TooltipTrigger>
            <TooltipContent>Customize common tasks</TooltipContent>
          </Tooltip>
        </div>
        <div className="dashboard-quick-grid grid gap-2">
        {visibleTasks.map(({ page, label, detail, icon }) => (
            <Button key={page} draggable data-nav-page={page} data-nav-label={label} variant="outline" className="group h-16 min-h-16 justify-start gap-3 px-3 py-2 text-left whitespace-normal" onDragStart={(event) => event.dataTransfer.setData("text/plain", page)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); setPinnedTasks((current) => reorder(current, event.dataTransfer.getData("text/plain"), page)); }} onClick={() => page === "reports" ? setReportSelectorOpen(true) : onNavigate(page)}>
              <span className="grid size-8 shrink-0 place-items-center bg-muted text-foreground"><Mdl2Icon name={icon} /></span>
              <span className="grid min-w-0 flex-1 gap-0.5 whitespace-normal"><span className="line-clamp-2 font-semibold leading-tight">{label}</span><span className="line-clamp-2 text-xs font-normal leading-snug text-muted-foreground">{detail}</span></span>
              <Mdl2Icon name="chevronRight" className="ml-auto size-4 shrink-0 text-muted-foreground" />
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
      <section aria-labelledby="office-summary-heading" className="dashboard-values min-w-0 space-y-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <div className="min-w-0">
          <h2 id="office-summary-heading" className="text-xl font-semibold">Office snapshot</h2>
        </div>
        <Tooltip>
          <TooltipTrigger render={<Button type="button" variant="ghost" size="icon-sm" className="ml-auto" aria-label="Customize office snapshot" onClick={() => setPreferencesOpen(true)} />}><Mdl2Icon name="edit" /></TooltipTrigger>
          <TooltipContent>Customize office snapshot</TooltipContent>
        </Tooltip>
      </div>
      {visibleSnapshot.length > 0 && <div aria-label="Office summary" className="dashboard-summary-grid grid gap-3">
        {visibleSnapshot.map(({ id, label, value, icon, note }) => (
          <div key={id} draggable className="dashboard-summary-item flex min-h-32 min-w-0 cursor-grab flex-col justify-between gap-3 border border-border bg-card p-4 active:cursor-grabbing" onDragStart={(event) => event.dataTransfer.setData("text/plain", `snapshot:${id}`)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); setPinnedSnapshot((current) => reorder(current, event.dataTransfer.getData("text/plain").replace(/^snapshot:/, ""), id)); }}>
            <div className="flex min-w-0 items-start justify-between gap-2"><p className="min-w-0 text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p><span className="grid size-8 shrink-0 place-items-center bg-muted text-foreground"><Mdl2Icon name={icon} /></span></div>
            <div className="min-w-0"><p className="truncate text-2xl font-semibold tabular-nums">{value}</p>{note && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{note}</p>}</div>
          </div>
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
                <label key={page} draggable={pinnedTasks.includes(page)} onDragStart={(event) => event.dataTransfer.setData("text/plain", page)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); setPinnedTasks((current) => reorder(current, event.dataTransfer.getData("text/plain"), page)); }} className="flex cursor-grab items-start gap-3 rounded-[2px] border border-border px-3 py-2 hover:bg-muted/50">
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
                <label key={id} draggable={pinnedSnapshot.includes(id)} onDragStart={(event) => event.dataTransfer.setData("text/plain", `snapshot:${id}`)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); setPinnedSnapshot((current) => reorder(current, event.dataTransfer.getData("text/plain").replace(/^snapshot:/, ""), id)); }} className="flex cursor-grab items-start gap-3 rounded-[2px] border border-border px-3 py-2 hover:bg-muted/50">
                  <Checkbox className="self-center" checked={pinnedSnapshot.includes(id)} onCheckedChange={(checked) => setPinnedSnapshot((current) => checked ? [...current, id] : current.filter((entry) => entry !== id))} />
                  <span className="grid gap-0.5"><span className="font-medium">{label}</span>{note && <span className="text-xs text-muted-foreground">{note}</span>}</span>
                </label>
              ))}
              </div>
            </fieldset>
          </div>
          <DialogFooter className="mx-0 mb-0 rounded-none px-5 py-4 sm:px-6">
            <Button type="button" variant="outline" onClick={() => { setPinnedTasks(defaultTaskPins); setPinnedSnapshot(snapshotInventory.map(({ id }) => id)); }}>Restore defaults</Button>
            <Button type="button" onClick={() => setPreferencesOpen(false)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <section aria-label="Sales, purchases, and brand activity" className="dashboard-activity-grid grid items-start gap-5">
      {(allowedPages.includes("sale") || allowedPages.includes("purchase")) && <Card size="sm">
        <CardHeader><CardTitle className="text-base">{allowedPages.includes("sale") && allowedPages.includes("purchase") ? "Sales and purchases" : allowedPages.includes("sale") ? "Sales activity" : "Purchase activity"} · last 7 days</CardTitle><CardDescription>Daily totals from posted challans.</CardDescription></CardHeader>
        <CardContent>
          <div className="mb-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">{allowedPages.includes("sale") && <span className="flex items-center gap-2"><i className="size-2.5 rounded-[2px] bg-primary"/>Sales</span>}{allowedPages.includes("purchase") && <span className="flex items-center gap-2"><i className="size-2.5 rounded-[2px] bg-muted-foreground/40"/>Purchases</span>}</div>
          {hasWeekActivity ? (
            <div aria-label="Daily transaction bar chart" className="grid h-40 grid-cols-7 items-end gap-2 sm:h-48 sm:gap-5">
              {week.map((day) => (
                <div key={day.iso} className="flex h-full min-w-0 flex-col items-center justify-end gap-2">
                  <div className="flex h-[calc(100%-1.5rem)] w-full items-end justify-center gap-1">
                    {allowedPages.includes("sale") && <Tooltip><TooltipTrigger render={<div aria-label={`Sales ${money(day.sales)}`} role="img" tabIndex={0} className="w-2/5 rounded-t-[2px] bg-primary outline-none focus-visible:ring-2 focus-visible:ring-ring" style={{ height: day.sales ? `${Math.max(4, day.sales / chartMax * 100)}%` : "0%" }} />} /><TooltipContent>Sales · {day.label}: {money(day.sales)}</TooltipContent></Tooltip>}
                    {allowedPages.includes("purchase") && <Tooltip><TooltipTrigger render={<div aria-label={`Purchases ${money(day.purchases)}`} role="img" tabIndex={0} className="w-2/5 rounded-t-[2px] bg-muted-foreground/40 outline-none focus-visible:ring-2 focus-visible:ring-ring" style={{ height: day.purchases ? `${Math.max(4, day.purchases / chartMax * 100)}%` : "0%" }} />} /><TooltipContent>Purchases · {day.label}: {money(day.purchases)}</TooltipContent></Tooltip>}
                  </div>
                  <span className="text-xs text-muted-foreground">{day.label}</span>
                  <span className="sr-only">{allowedPages.includes("sale") ? `Sales ${money(day.sales)}; ` : ""}{allowedPages.includes("purchase") ? `purchases ${money(day.purchases)}` : ""}</span>
                </div>
              ))}
            </div>
          ) : <p className="rounded-[2px] bg-muted/60 px-4 py-8 text-center text-base text-muted-foreground">No sales or purchases recorded in the last seven days.</p>}
        </CardContent>
      </Card>}
      {dashboard?.canSeeRecent && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <CardTitle className="text-base">Challans by brand</CardTitle>
                <CardDescription className="mt-1">
                  Purchase and sale amounts for the selected day.
                </CardDescription>
              </div>
              <div className="w-full min-w-0 sm:w-48">
                <label htmlFor="brand-challan-date" className="sr-only">Select challan date</label>
                <DatePicker id="brand-challan-date" value={brandDate} onChange={setBrandDate} />
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <Table tableContainerClassName="max-h-72 overflow-auto">
              <TableHeader><TableRow><TableHead>Brand</TableHead><TableHead className="text-right">Purchases</TableHead><TableHead className="text-right">Sales</TableHead></TableRow></TableHeader>
              <TableBody>
                {sortedBrandTotals.map(([brand, row]) => <TableRow key={brand}><TableCell className="font-medium">{brand}</TableCell><TableCell className="text-right tabular-nums">{allowedPages.includes("purchase") ? money(row.purchases) : "—"}</TableCell><TableCell className="text-right tabular-nums">{allowedPages.includes("sale") ? money(row.sales) : "—"}</TableCell></TableRow>)}
                {!sortedBrandTotals.length && <TableRow><TableCell colSpan={3} className="h-20 text-center text-muted-foreground">No purchase or sale challans found for {brandDate ? formatDate(brandDate) : "this day"}.</TableCell></TableRow>}
              </TableBody>
            </Table>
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
                Latest purchase and sale documents recorded here.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table tableContainerClassName="max-h-80 overflow-auto">
                <TableHeader>
                  <TableRow>
                    <TableHead>Document</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Party</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(dashboard?.recent ?? []).map((row) => (
                    <TableRow key={row.number}>
                      <TableCell>
                        <div className="font-medium">{row.number}</div>
                        <div className="text-xs text-muted-foreground">
                          {row.type}
                        </div>
                      </TableCell>
                      <TableCell>{formatDate(row.date)}</TableCell>
                      <TableCell>{row.party}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {money(row.total)}
                      </TableCell>
                    </TableRow>
                  ))}
                  {!dashboard?.recent.length && (
                    <TableRow>
                      <TableCell
                        colSpan={4}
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
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center overflow-hidden rounded-[2px] bg-muted text-muted-foreground [&_[data-mdl2-icon]]:translate-y-0">
          {logo ? (
            <img src={logo} alt="" className="size-full object-contain p-1" />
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
        <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-[2px] border bg-muted/50 text-muted-foreground [&_[data-mdl2-icon]]:translate-y-0">
          {logo ? (
            <img src={logo} alt="" className="size-full object-contain p-2" />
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
