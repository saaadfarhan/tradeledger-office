import { useEffect, useState } from "react";
import { Mdl2Icon, type Mdl2GlyphName } from "@/components/ui/mdl2-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  company,
  logo,
  items,
  challans,
}: {
  dashboard: Dashboard | null;
  onNavigate: (page: Page) => void;
  allowedPages: Page[];
  username: string;
  company: CompanyProfile | null;
  logo: string | null;
  items: Item[];
  challans: Challan[];
}) {
  const [now, setNow] = useState(() => new Date());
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
  return (
    <section className="win10-page flex flex-col gap-6">
      <header className="flex flex-col justify-between gap-4 border-b border-border pb-4 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{localDate} · {localTime}</p>
          <h1 className="font-heading mt-1 text-3xl font-normal tracking-tight">Good day, {username}</h1>
          <p className="mt-1 text-base text-muted-foreground">Choose a task to continue today’s work.</p>
        </div>
        <div className="max-w-sm border-l-2 border-primary pl-3">
          <CompanyBusinessCard company={company} logo={logo} />
        </div>
      </header>
      <section aria-labelledby="start-work-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="start-work-heading" className="text-xl font-normal">Start a task</h2>
          <span className="text-sm text-muted-foreground">Common office work</span>
        </div>
        <div className="grid gap-px border border-border bg-border sm:grid-cols-2 xl:grid-cols-4">
          {[
            { page: "purchase" as const, label: "New purchase", detail: "Record stock received", icon: "download" as Mdl2GlyphName },
            { page: "sale" as const, label: "New sale", detail: "Record goods sold", icon: "upload" as Mdl2GlyphName },
            { page: "payment" as const, label: "Payment / receipt", detail: "Record money movement", icon: "walletCards" as Mdl2GlyphName },
            { page: "cheques" as const, label: "Cheque detail", detail: "Review cheque activity", icon: "document" as Mdl2GlyphName },
          ].filter(({ page }) => allowedPages.includes(page)).map(({ page, label, detail, icon }, index) => (
            <Button key={page} data-nav-page={page} data-nav-label={label} variant="ghost" className={`group h-auto min-h-20 justify-start gap-4 rounded-none px-4 py-3 text-left sm:px-5 ${index === 0 ? "bg-primary text-primary-foreground hover:bg-primary/90" : "bg-card hover:bg-accent"}`} onClick={() => onNavigate(page)}>
              <span className={`grid size-10 shrink-0 place-items-center ${index === 0 ? "bg-primary-foreground/15" : "bg-muted text-foreground"}`}><Mdl2Icon name={icon} /></span>
              <span className="grid min-w-0 gap-1"><span className="font-semibold">{label}</span><span className={`text-sm font-normal ${index === 0 ? "text-primary-foreground/80" : "text-muted-foreground"}`}>{detail}</span></span>
              <Mdl2Icon name="chevronRight" className={`ml-auto shrink-0 ${index === 0 ? "text-primary-foreground/80" : "text-muted-foreground"}`} />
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
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle className="text-base">Today by brand</CardTitle>
                <CardDescription className="mt-1">
                  Purchase and sale amounts for each brand, based on today’s challans.
                </CardDescription>
              </div>
              <Badge variant="outline">{dashboard.brandTotals?.length ?? 0} brands</Badge>
            </div>
          </CardHeader>
          <CardContent>
            <Table tableContainerClassName="max-h-72 overflow-auto">
              <TableHeader><TableRow><TableHead>Brand</TableHead><TableHead className="text-right">Purchases</TableHead><TableHead className="text-right">Sales</TableHead></TableRow></TableHeader>
              <TableBody>
                {(dashboard.brandTotals ?? []).map((row) => <TableRow key={row.brand}><TableCell className="font-medium">{row.brand}</TableCell><TableCell className="text-right tabular-nums">{row.purchases == null ? "—" : money(row.purchases)}</TableCell><TableCell className="text-right tabular-nums">{row.sales == null ? "—" : money(row.sales)}</TableCell></TableRow>)}
                {!dashboard.brandTotals?.length && <TableRow><TableCell colSpan={3} className="h-20 text-center text-muted-foreground">No purchases or sales recorded today.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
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
      {dashboard?.stockedItems != null && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div>
              <p className="font-medium">Items with stock</p>
                <p className="text-sm text-muted-foreground">
                Distinct items with a positive recorded balance
              </p>
            </div>
            <p className="text-2xl font-semibold tabular-nums">
              {dashboard.stockedItems}
            </p>
          </CardContent>
        </Card>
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
