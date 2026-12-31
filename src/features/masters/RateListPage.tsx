import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "cn";
import { PageHeader } from "@/components/layout/PageHeader";
import { Field, PakistaniNumberInput } from "@/components/forms/Fields";
import { Button } from "@/components/ui/button";
import { Mdl2Icon } from "@/components/ui/mdl2-icon";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatPakistaniNumber } from "@/lib/formatters";
import { PrintDocument, PrintPreviewDialog } from "@/features/printing/PrintDocument";
import { requestPrint } from "@/features/printing/request-print";
import { shareWhatsAppDocument } from "@/features/printing/share-whatsapp";
import type { CompanyProfile } from "@/types";
import {
  buildRateListHierarchy,
  discountPercentFromNetRate,
  filterRateListHierarchy,
  netRateFromDiscount,
  type RateListFilters,
} from "@/lib/item-rate-list";
import type { Item } from "@/types";

type FilterField = keyof RateListFilters;

const FILTER_CONTROLS: Array<{
  field: FilterField;
  key: string;
  label: string;
  prompt: string;
}> = [
  { field: "brand", key: "B", label: "Brand", prompt: "brand names" },
  { field: "category", key: "C", label: "Category", prompt: "category names" },
  { field: "item", key: "I", label: "Item name", prompt: "item names or codes" },
];

const formatPercent = (value: number) =>
  Number.isFinite(value) ? String(Number(value.toFixed(2))) : "";

const rateText = (value: number | undefined) =>
  value ? formatPakistaniNumber(value) : "—";

export function RateListPage({ items, company, logo }: { items: Item[]; company: CompanyProfile | null; logo: string | null }) {
  const [filters, setFilters] = useState<RateListFilters>({
    brand: "",
    category: "",
    item: "",
  });
  const filterHistory = useRef<RateListFilters[]>([]);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const [captureField, setCaptureField] = useState<FilterField | null>(null);
  const [selectedItemCode, setSelectedItemCode] = useState<string | null>(null);
  const [baseRate, setBaseRate] = useState("");
  const [discountPercent, setDiscountPercent] = useState("");
  const [netRate, setNetRate] = useState("");
  const [lastEdited, setLastEdited] = useState<"discount" | "net">("discount");
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [pdfExporting, setPdfExporting] = useState(false);
  const discountInputRef = useRef<HTMLInputElement>(null);
  const itemRowsRef = useRef<HTMLTableRowElement[]>([]);

  const hierarchy = useMemo(() => buildRateListHierarchy(items), [items]);
  const visibleHierarchy = useMemo(
    () => filterRateListHierarchy(hierarchy, filters),
    [hierarchy, filters],
  );
  const visibleItemCount = useMemo(
    () =>
      visibleHierarchy.reduce(
        (brandTotal, brand) =>
          brandTotal +
          brand.categories.reduce(
            (categoryTotal, category) =>
              categoryTotal + category.items.length,
            0,
          ),
        0,
      ),
    [visibleHierarchy],
  );
  const hasFilters = Boolean(
    filters.brand.trim() || filters.category.trim() || filters.item.trim(),
  );
  const activeControl = FILTER_CONTROLS.find(
    (control) => control.field === captureField,
  );
  const printColumns = ["Brand", "Category", "Item name", "Rate list"];
  const printRows = visibleHierarchy.flatMap((brand) =>
    brand.categories.flatMap((category) =>
      category.items.map((item) => [
        brand.name,
        category.name,
        item.description,
        rateText(item.purchaseRate),
      ]),
    ),
  );
  const printFilters = [
    filters.brand.trim() ? `Brand: ${filters.brand.trim()}` : "",
    filters.category.trim() ? `Category: ${filters.category.trim()}` : "",
    filters.item.trim() ? `Item: ${filters.item.trim()}` : "",
  ].filter(Boolean);
  const shareToWhatsApp = () => {
    void shareWhatsAppDocument({
      company,
      title: "Rate List",
      columns: printColumns,
      rows: printRows,
      reportFilters: printFilters,
    });
  };
  const exportPdf = async () => {
    if (!("__TAURI_INTERNALS__" in window)) {
      setPrintPreviewOpen(true);
      return;
    }
    setPdfExporting(true);
    try {
      const { officeBridge } = await import("@/api/officeBridge");
      const content = ["Rate List", printFilters.join(" | "), printColumns.join(" | "), ...printRows.map((row) => row.join(" | "))].join("\n");
      const result = await officeBridge.reports.exportPdf("rate-list", false, content);
      if (!result.canceled && result.path) {
        const { toast } = await import("sonner");
        toast.success(`PDF saved · ${result.path}`);
      }
    } catch (error) {
      const { toast } = await import("sonner");
      toast.error(error instanceof Error ? error.message : "Could not export rate list as PDF");
    } finally {
      setPdfExporting(false);
    }
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        const target = event.target as HTMLElement | null;
        if (
          target &&
          (target.isContentEditable ||
            ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
        ) {
          return;
        }
        if (!filterHistory.current.length) return;
        event.preventDefault();
        setFilters(filterHistory.current.pop()!);
        setCaptureField(null);
        return;
      }
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) &&
        !(event.key === "/" && target.closest("[data-rate-calculator]"))
      ) {
        return;
      }
      const overlay = [
        ...document.querySelectorAll<HTMLElement>(
          '[aria-modal="true"], [data-slot="dialog-content"], [data-slot="sheet-content"]',
        ),
      ].some((element) => element.getClientRects().length > 0);
      if (overlay) return;

      if (event.key === "Escape") {
        if (!captureField) return;
        event.preventDefault();
        setFilters((current) => {
          return { ...current, [captureField]: "" };
        });
        setCaptureField(null);
        return;
      }
      if (!captureField) {
        if (event.key === "/") {
          const rows = itemRowsRef.current.filter((row) => row?.isConnected);
          if (!rows.length) return;
          event.preventDefault();
          const selectedIndex = rows.findIndex(
            (row) => row.dataset.itemCode === selectedItemCode,
          );
          rows[selectedIndex < 0 ? 0 : selectedIndex].focus();
          return;
        }
        const key = event.key.toLowerCase();
        const control = FILTER_CONTROLS.find(
          (candidate) => candidate.key.toLowerCase() === key,
        );
        if (!control) return;
        event.preventDefault();
        filterHistory.current.push(filtersRef.current);
        setFilters((current) => ({ ...current, [control.field]: "" }));
        setCaptureField(control.field);
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        setCaptureField(null);
        return;
      }
      if (event.key === "Backspace") {
        event.preventDefault();
        setFilters((current) => {
          return {
            ...current,
            [captureField]: current[captureField].slice(0, -1),
          };
        });
        return;
      }
      if (event.key.length === 1) {
        event.preventDefault();
        setFilters((current) => {
          return { ...current, [captureField]: current[captureField] + event.key };
        });
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [captureField, selectedItemCode]);

  const baseNumber =
    baseRate === "" || !Number.isFinite(Number(baseRate))
      ? null
      : Math.round(Number(baseRate));
  const discountNumber =
    discountPercent === "" || !Number.isFinite(Number(discountPercent))
      ? null
      : Number(discountPercent);
  const netNumber =
    netRate === "" || !Number.isFinite(Number(netRate))
      ? null
      : Math.round(Number(netRate));
  const discountAmount =
    baseNumber !== null && discountNumber !== null
      ? Math.round(
          (baseNumber * Math.min(100, Math.max(0, discountNumber))) / 100,
        )
      : null;

  const changeBaseRate = (value: string) => {
    setBaseRate(value);
    const base =
      value === "" || !Number.isFinite(Number(value))
        ? null
        : Math.round(Number(value));
    if (lastEdited === "discount") {
      setNetRate(
        base === null || discountPercent === ""
          ? ""
          : String(
              netRateFromDiscount(base, Number(discountPercent)),
            ),
      );
    } else if (base === null || netRate === "") {
      setDiscountPercent("");
    } else {
      const clampedNet = Math.min(
        base,
        Math.max(0, Number(netRate)),
      );
      if (String(clampedNet) !== netRate) setNetRate(String(clampedNet));
      setDiscountPercent(
        formatPercent(discountPercentFromNetRate(base, clampedNet)),
      );
    }
  };
  const changeDiscountPercent = (value: string) => {
    let nextValue = value;
    if (value !== "" && Number.isFinite(Number(value))) {
      const parsed = Number(value);
      if (parsed < 0) nextValue = "0";
      else if (parsed > 100) nextValue = "100";
      else nextValue = String(Math.round(parsed * 100) / 100);
    }
    setDiscountPercent(nextValue);
    setLastEdited("discount");
    if (nextValue === "" || baseNumber === null) {
      setNetRate("");
      return;
    }
    setNetRate(String(netRateFromDiscount(baseNumber, Number(nextValue))));
  };
  const changeNetRate = (value: string) => {
    let nextValue = value;
    if (
      baseNumber !== null &&
      value !== "" &&
      Number.isFinite(Number(value))
    ) {
      nextValue = String(
        Math.min(baseNumber, Math.max(0, Number(value))),
      );
    }
    setNetRate(nextValue);
    setLastEdited("net");
    if (nextValue === "" || baseNumber === null) {
      setDiscountPercent("");
      return;
    }
    setDiscountPercent(
      formatPercent(discountPercentFromNetRate(baseNumber, Number(nextValue))),
    );
  };
  const beginFilter = (field: FilterField) => {
    filterHistory.current.push(filtersRef.current);
    setFilters((current) => ({ ...current, [field]: "" }));
    setCaptureField(field);
  };
  const clearFilters = () => {
    filterHistory.current.push(filtersRef.current);
    setFilters({ brand: "", category: "", item: "" });
    setCaptureField(null);
  };

  return (
    <section className="flex flex-col gap-5">
      <PageHeader
        title="Rate List"
        description="Items grouped and sorted by brand, category, and item name. Press B, C, or I to filter by key, or Alt+R from anywhere to open this page."
      />
      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
        <Card className="min-w-0">
          <CardHeader className="gap-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <CardTitle className="text-base">Items by brand and category</CardTitle>
                <CardDescription>
                  {visibleItemCount} item row{visibleItemCount === 1 ? "" : "s"}{" "}
                  shown. Brand → category → item name, sorted in that order.
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setPrintPreviewOpen(true)}>
                  <Mdl2Icon name="print" /> Print
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={shareToWhatsApp}>
                  <Mdl2Icon name="share" /> Share on WhatsApp
                </Button>
                {(hasFilters || captureField) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={clearFilters}
                  >
                    Clear filters
                  </Button>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {FILTER_CONTROLS.map((control) => {
                const value = filters[control.field];
                const active = captureField === control.field;
                return (
                  <button
                    key={control.field}
                    type="button"
                    aria-pressed={active}
                    className={cn(
                      "flex h-9 items-center gap-2 rounded-[2px] border px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "border-primary bg-primary/10 text-foreground"
                        : value
                          ? "border-primary/40 bg-muted text-foreground"
                          : "border-border bg-card text-muted-foreground hover:bg-muted",
                    )}
                    onClick={() => beginFilter(control.field)}
                  >
                    <Kbd>{control.key}</Kbd>
                    <span className="font-medium text-foreground">
                      {control.label}
                    </span>
                    {value ? (
                      <span className="max-w-44 truncate text-muted-foreground">
                        : “{value}”
                      </span>
                    ) : active ? (
                      <span className="text-primary">typing…</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            <p
              className="text-xs text-muted-foreground"
              aria-live="polite"
            >
              {activeControl ? (
                <>
                  Typing filters <strong>{activeControl.label}</strong> by{" "}
                  {activeControl.prompt}. Press <Kbd>Enter</Kbd> to keep the
                  filter, <Kbd>Backspace</Kbd> to delete, or <Kbd>Esc</Kbd> to
                  clear it.
                </>
              ) : (
                <>
                  Press <Kbd>B</Kbd> for brand, <Kbd>C</Kbd> for category, or{" "}
                  <Kbd>I</Kbd> for item name, then type to filter. Filters
                  combine.
                </>
              )}
            </p>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table
                managed={false}
                filterable={false}
                sorting={false}
                aria-label="Items by brand, category, and item name"
              >
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Item name</TableHead>
                    <TableHead>Unit</TableHead>
                    <TableHead className="text-right">Rate list</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleHierarchy.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={4}
                        className="h-24 text-center text-muted-foreground"
                      >
                        {hasFilters
                          ? "No items match the active filters. Press Esc or clear filters to see all items."
                          : "No items saved yet."}
                      </TableCell>
                    </TableRow>
                  ) : (
                    visibleHierarchy.map((brand) => {
                      const brandItemCount = brand.categories.reduce(
                        (total, category) => total + category.items.length,
                        0,
                      );
                      return (
                        <Fragment key={brand.key}>
                          <TableRow className="bg-muted/60 hover:bg-muted/60">
                            <TableCell
                              colSpan={4}
                              className="font-semibold"
                            >
                              <span className="flex flex-wrap items-baseline gap-2">
                                <span>Brand: {brand.name}</span>
                                <span className="text-xs font-normal text-muted-foreground">
                                  {brandItemCount} item
                                  {brandItemCount === 1 ? "" : "s"}
                                </span>
                              </span>
                            </TableCell>
                          </TableRow>
                          {brand.categories.map((category) => (
                            <Fragment key={category.key}>
                              <TableRow className="bg-muted/30 hover:bg-muted/30">
                                <TableCell
                                  colSpan={4}
                                  className="pl-6 font-medium"
                                >
                                  Category: {category.name}
                                </TableCell>
                              </TableRow>
                              {category.items.map((item) => (
                                <TableRow
                                  key={`${brand.key}:${category.key}:${item.code}`}
                                  ref={(row) => {
                                    if (!row) return;
                                    if (!itemRowsRef.current.includes(row)) itemRowsRef.current.push(row);
                                  }}
                                  tabIndex={0}
                                  data-item-code={item.code}
                                  data-state={selectedItemCode === item.code ? "selected" : undefined}
                                  className="cursor-pointer"
                                  onClick={() => {
                                    setSelectedItemCode(item.code);
                                    setCaptureField(null);
                                    setBaseRate(String(Math.round(item.purchaseRate)));
                                    requestAnimationFrame(() => discountInputRef.current?.focus());
                                  }}
                                  onKeyDown={(event) => {
                                    const rows = itemRowsRef.current.filter((row) => row?.isConnected);
                                    const index = rows.indexOf(event.currentTarget);
                                    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                                      event.preventDefault();
                                      const direction = event.key === "ArrowDown" ? 1 : -1;
                                      rows[(index + direction + rows.length) % rows.length]?.focus();
                                    } else if (event.key === "Enter" || event.key === " ") {
                                      event.preventDefault();
                                      event.currentTarget.click();
                                    }
                                  }}
                                  aria-label={`Select ${item.description}, rate list ${formatPakistaniNumber(item.purchaseRate)}`}
                                >
                                  <TableCell className="font-mono text-xs">
                                    {item.code}
                                  </TableCell>
                                  <TableCell className="font-medium">
                                    {item.description}
                                  </TableCell>
                                  <TableCell>{item.unit || "—"}</TableCell>
                                  <TableCell className="text-right tabular-nums">
                                    {rateText(item.purchaseRate)}
                                  </TableCell>
                                </TableRow>
                              ))}
                            </Fragment>
                          ))}
                        </Fragment>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
        <Card className="xl:sticky xl:top-4">
          <CardHeader>
            <CardTitle className="text-base">Rate calculator</CardTitle>
            <CardDescription>
              Enter a base rate, then type a discount % to get the net rate, or
              type a net rate to get the discount %. Rates round to whole
              rupees like challan entry.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4" data-rate-calculator>
            <Field label="Base rate (rate list)" id="rate-calculator-base">
              <PakistaniNumberInput
                id="rate-calculator-base"
                value={baseRate}
                onFocus={() => setCaptureField(null)}
                onChange={changeBaseRate}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Discount %" id="rate-calculator-discount">
                <Input
                  ref={discountInputRef}
                  id="rate-calculator-discount"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={discountPercent}
                  onFocus={() => setCaptureField(null)}
                  onChange={(event) =>
                    changeDiscountPercent(event.target.value)
                  }
                />
              </Field>
              <Field label="Net rate" id="rate-calculator-net">
                <PakistaniNumberInput
                  id="rate-calculator-net"
                  value={netRate}
                  onFocus={() => setCaptureField(null)}
                  onChange={changeNetRate}
                />
              </Field>
            </div>
            <dl className="grid grid-cols-2 gap-3 border-t border-border pt-4 text-sm">
              <div>
                <dt className="text-muted-foreground">Discount amount</dt>
                <dd className="mt-1 font-semibold tabular-nums">
                  {discountAmount === null
                    ? "—"
                    : formatPakistaniNumber(discountAmount)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Net rate</dt>
                <dd className="mt-1 font-semibold tabular-nums">
                  {netNumber === null
                    ? "—"
                    : formatPakistaniNumber(netNumber)}
                </dd>
              </div>
            </dl>
            {baseNumber !== null &&
            discountNumber !== null &&
            netNumber !== null ? (
              <p className="rounded-[2px] border border-border bg-muted/40 px-3 py-2 text-sm">
                <span className="tabular-nums">
                  {formatPakistaniNumber(baseNumber)}
                </span>{" "}
                with{" "}
                <span className="tabular-nums">
                  {formatPercent(Math.min(100, Math.max(0, discountNumber)))}%
                </span>{" "}
                discount ={" "}
                <strong className="tabular-nums">
                  {formatPakistaniNumber(netNumber)}
                </strong>
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>
      <PrintDocument
        company={company}
        logo={logo}
        title="Rate List"
        pageSize="narrow"
        columns={printColumns}
        rows={printRows}
        numericColumns={["Rate list"]}
        reportLayout
        reportFilters={printFilters}
      />
      <PrintPreviewDialog
        open={printPreviewOpen}
        onOpenChange={setPrintPreviewOpen}
        onPrint={requestPrint}
        onExportPdf={exportPdf}
        pdfExporting={pdfExporting}
        company={company}
        logo={logo}
        title="Rate List"
        pageSize="narrow"
        columns={printColumns}
        rows={printRows}
        numericColumns={["Rate list"]}
        reportLayout
        reportFilters={printFilters}
      />
    </section>
  );
}
