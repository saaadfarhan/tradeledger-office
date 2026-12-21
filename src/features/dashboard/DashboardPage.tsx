import { useEffect, useState } from "react";
import { Mdl2Icon, type Mdl2GlyphName } from "@/components/ui/mdl2-icon";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/forms/DatePicker";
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
import type { Challan, CompanyProfile, Dashboard, Item } from "@/types";
import type { Page } from "@/app/navigation";
import { formatDate, formatMoney as money } from "@/lib/formatters";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export function DashboardPage({
  dashboard,
  onNavigate,
  allowedPages,
  username,
  items,
  challans,
}: {
  dashboard: Dashboard | null;
  onNavigate: (page: Page) => void;
  allowedPages: Page[];
  username: string;
  items: Item[];
  challans: Challan[];
}) {
  const [now, setNow] = useState(() => new Date());
  const [brandDate, setBrandDate] = useState(dashboard?.today ?? "");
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
    ...(allowedPages.includes("items") ? [{
      label: "Total Items",
      value: dashboard?.counts.items ?? "—",
      icon: "package" as Mdl2GlyphName,
      note: "In the item list",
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
  ];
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
    <section className="win10-page flex flex-col gap-6">
      <header className="flex flex-col justify-between gap-4 border-b border-border pb-4 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{localDate} · {localTime}</p>
          <h1 className="font-heading mt-1 text-3xl font-semibold tracking-tight">Welcome back, {username}</h1>
          <p className="mt-1 text-base text-muted-foreground">What would you like to work on?</p>
        </div>
      </header>
      <section aria-labelledby="start-work-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="start-work-heading" className="text-xl font-semibold">Start with a common task</h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[
            { page: "purchase" as const, label: "New purchase", detail: "Record stock received", icon: "download" as Mdl2GlyphName },
            { page: "sale" as const, label: "New sale", detail: "Record goods sold", icon: "upload" as Mdl2GlyphName },
            { page: "payment" as const, label: "Payment / receipt", detail: "Record money movement", icon: "walletCards" as Mdl2GlyphName },
          ].filter(({ page }) => allowedPages.includes(page)).map(({ page, label, detail, icon }) => (
            <Button key={page} data-nav-page={page} data-nav-label={label} variant="outline" className="group h-auto min-h-20 justify-start gap-4 px-4 py-3 text-left" onClick={() => onNavigate(page)}>
              <span className="grid size-10 shrink-0 place-items-center bg-muted text-foreground"><Mdl2Icon name={icon} /></span>
              <span className="grid min-w-0 gap-1"><span className="font-semibold">{label}</span><span className="text-sm font-normal text-muted-foreground">{detail}</span></span>
              <Mdl2Icon name="chevronRight" className="ml-auto shrink-0 text-muted-foreground" />
            </Button>
          ))}
        </div>
      </section>
      {stats.length > 0 && <section aria-label="Office summary" className={`grid border-y border-border sm:grid-cols-2 ${stats.length >= 4 ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
        {stats.map(({ label, value, icon, note }, index) => (
          <div key={label} className={`flex min-w-0 items-center gap-4 py-4 ${index > 0 ? "border-border sm:border-l sm:pl-5" : ""} ${index > 0 ? "pl-0" : ""}`}>
            <span className="grid size-9 shrink-0 place-items-center bg-muted text-muted-foreground"><Mdl2Icon name={icon} /></span>
            <div className="min-w-0"><p className="text-sm text-muted-foreground">{label}{note ? ` · ${note}` : " · Today"}</p><p className="mt-0.5 truncate text-xl font-semibold tabular-nums">{value}</p></div>
          </div>
        ))}
      </section>}
      {dashboard?.stockedItems != null && (
        <Card className="stock-summary-card -my-3 border-t-0">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-1">
            <div>
              <p className="font-medium">Items with stock</p>
              <p className="text-sm text-muted-foreground">Distinct items with a positive recorded balance</p>
            </div>
            <p className="text-2xl font-semibold tabular-nums">{dashboard.stockedItems}</p>
          </CardContent>
        </Card>
      )}
      <section aria-label="Sales, purchases, and brand activity" className="grid items-start gap-4 lg:grid-cols-2">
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
            <div className="flex flex-nowrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <CardTitle className="text-base">Challans by brand</CardTitle>
                <CardDescription className="mt-1">
                  Purchase and sale amounts for the selected day.
                </CardDescription>
              </div>
              <div className="w-44 shrink-0">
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
