import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Mdl2Icon } from "@/components/ui/mdl2-icon";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/formatters";
import { getAppZoomFactor, subscribeAppZoom } from "@/lib/app-zoom";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { CompanyProfile } from "@/types";

function printDisplayTitle(title: string) {
  if (title === "Stock Valuation Summary") return "Stock Valuation Summary";
  if (title === "Stock Ledger Item Wise") return "Item-wise Stock Balance";
  if (title === "Stock Ledger") return "Stock Movement Ledger";
  return title;
}

function printColumnLabel(column: string) {
  const key = column.trim().toLocaleLowerCase();
  const shortLabels: Record<string, string> = {
    category: "Cat",
    quantity: "Qty",
    "quantity in": "Qty In",
    "quantity out": "Qty Out",
    "quantity on hand": "Qty on hand",
    "final quantity": "Final Qty",
    "sales quantity": "Sales Qty",
    "document no.": "Doc No.",
    "document no": "Doc No.",
    description: "Desc",
    location: "Loc",
    "cheque number": "Chq No.",
    "cheque date": "Chq Date",
    "reference date": "Ref Date",
    "days outstanding": "Days Out.",
    "opening debit": "Open Dr",
    "opening credit": "Open Cr",
    "period debit": "Period Dr",
    "period credit": "Period Cr",
    "closing debit": "Close Dr",
    "closing credit": "Close Cr",
    "sales less purchases": "Sales - Purch.",
    "sales rate list": "Sales R/L",
    "sales discount %": "Sales Disc %",
    "sales amount": "Sales Amt",
    "balance qty": "Bal Qty",
    balance: "Bal",
    amount: "Amount",
    "rate list": "N/R",
    discount: "Disc",
    "discount %": "Disc %",
    "net rate": "N/R",
    "purchase amount": "P/A",
    "total purchase amount": "Total P/A",
    purchase: "Purch.",
    "sale rate": "S/R",
    "purchase rate": "P/R",
    "profit %": "Profit %",
  };
  return shortLabels[key] ?? column;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.25;
const ZOOM_PRESETS = [1, 1.5, 2, 3];

/**
 * The preview shows the complete physical A4 sheet at a fixed user zoom.
 * It never derives its scale or width from the app viewport, so resizing the
 * main window or changing the main app's zoom cannot reflow or crop it.
 */
const DEFAULT_ZOOM = 2;

function clampZoom(value: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

export function PrintDocument({
  company,
  logo,
  title,
  subtitle,
  columns,
  rows,
  total,
  totalDetails,
  challan,
  numericColumns = [],
  landscape = false,
  reportLayout = false,
  reportFilters = [],
  summaryFigures = [],
}: {
  company: CompanyProfile | null;
  logo: string | null;
  title: string;
  subtitle?: string;
  columns: string[];
  rows: string[][];
  total?: string;
  totalDetails?: Array<{ label: string; value: string }>;
  challan?: {
    number: string;
    date: string;
    party: string;
    partyLabel?: string;
    location: string;
  };
  numericColumns?: string[];
  landscape?: boolean;
  reportLayout?: boolean;
  reportFilters?: string[];
  summaryFigures?: Array<{ label: string; value: string }>;
}) {
  return createPortal(
    <div id="print-root" className="print-root" aria-hidden="true">
      <PrintSheet
        company={company}
        logo={logo}
        title={title}
        subtitle={subtitle}
        columns={columns}
        rows={rows}
        total={total}
        totalDetails={totalDetails}
        challan={challan}
        numericColumns={numericColumns}
        landscape={landscape}
        reportLayout={reportLayout}
        reportFilters={reportFilters}
        summaryFigures={summaryFigures}
      />
    </div>,
    document.body,
  );
}

export function PrintPreviewDialog({
  open,
  onOpenChange,
  onPrint,
  onExportPdf,
  pdfExporting = false,
  company,
  logo,
  title,
  subtitle,
  columns,
  rows,
  total,
  totalDetails,
  challan,
  numericColumns = [],
  landscape = false,
  reportLayout = false,
  reportFilters = [],
  compactTable = false,
  summaryFigures = [],
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPrint: () => void;
  onExportPdf?: () => void | Promise<void>;
  pdfExporting?: boolean;
  company: CompanyProfile | null;
  logo: string | null;
  title: string;
  subtitle?: string;
  columns: string[];
  rows: string[][];
  total?: string;
  totalDetails?: Array<{ label: string; value: string }>;
  challan?: {
    number: string;
    date: string;
    party: string;
    partyLabel?: string;
    location: string;
  };
  numericColumns?: string[];
  landscape?: boolean;
  reportLayout?: boolean;
  reportFilters?: string[];
  compactTable?: boolean;
  summaryFigures?: Array<{ label: string; value: string }>;
}) {
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [appZoomFactor, setAppZoomFactor] = useState(getAppZoomFactor);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const previousZoomRef = useRef(DEFAULT_ZOOM / Math.max(0.01, getAppZoomFactor()));

  useEffect(
    () => subscribeAppZoom(() => setAppZoomFactor(getAppZoomFactor())),
    [],
  );

  // Native app zoom scales the whole webview; dividing it back out keeps the
  // preview at one constant physical size regardless of main app zoom.
  const renderedZoom = zoom / Math.max(0.01, appZoomFactor);
  const zoomPercent = Math.round(zoom * 100);
  const narrowPage =
    title === "Trial Balance" || title === "Sales Profitability Report";
  const pageSizeLabel = narrowPage ? "A5" : "A4";

  // Keep whatever the user was reading in the middle of the viewport when the
  // scale changes, otherwise zooming in throws away their place in the table.
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const previous = previousZoomRef.current;
    if (!viewport || previous === renderedZoom) return;
    const ratio = renderedZoom / previous;
    viewport.scrollLeft = Math.max(
      0,
      (viewport.scrollLeft + viewport.clientWidth / 2) * ratio -
        viewport.clientWidth / 2,
    );
    viewport.scrollTop = Math.max(
      0,
      (viewport.scrollTop + viewport.clientHeight / 2) * ratio -
        viewport.clientHeight / 2,
    );
    previousZoomRef.current = renderedZoom;
  }, [renderedZoom]);

  const setZoomLevel = (value: number) => {
    setZoom(clampZoom(value));
  };

  const print = () => {
    onOpenChange(false);
    window.setTimeout(onPrint, 160);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[96dvh] w-[98vw] max-w-[96rem] sm:max-w-[96rem] flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b py-3 pl-5 pr-12">
          <DialogTitle>Print preview · {printDisplayTitle(title)}</DialogTitle>
          <DialogDescription>
            Review the document details and page layout before printing.
          </DialogDescription>
        </DialogHeader>
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b bg-muted/40 px-4 py-2">
          <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Zoom
          </span>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon-xs"
              aria-label="Zoom out"
              title="Zoom out"
              disabled={zoom <= MIN_ZOOM}
              onClick={() => setZoomLevel(zoom - ZOOM_STEP)}
            >
              <Mdl2Icon name="remove" />
            </Button>
            <output
              aria-live="polite"
              className="min-w-12 text-center text-xs font-semibold tabular-nums"
            >
              {zoomPercent}%
            </output>
            <Button
              variant="outline"
              size="icon-xs"
              aria-label="Zoom in"
              title="Zoom in"
              disabled={zoom >= MAX_ZOOM}
              onClick={() => setZoomLevel(zoom + ZOOM_STEP)}
            >
              <Mdl2Icon name="add" />
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {ZOOM_PRESETS.map((preset) => (
              <Button
                key={preset}
                variant={zoom === preset ? "secondary" : "outline"}
                size="xs"
                aria-pressed={zoom === preset}
                onClick={() => setZoomLevel(preset)}
              >
                {preset * 100}%
              </Button>
            ))}
          </div>
          <p className="ml-auto hidden text-xs text-muted-foreground lg:block">
            Preview only — the printed page stays {pageSizeLabel}.
          </p>
        </div>
        <div
          ref={viewportRef}
          className={`min-h-0 flex-1 overflow-auto bg-muted p-2 sm:p-4${reportLayout ? " print-preview-report-viewport" : ""}`}
        >
          <div className="print-preview-stage">
            <div className="print-preview-zoom" style={{ zoom: renderedZoom }}>
              <PrintSheet
                preview
                company={company}
                logo={logo}
                title={title}
                subtitle={subtitle}
                columns={columns}
                rows={rows}
                total={total}
                totalDetails={totalDetails}
                challan={challan}
                numericColumns={numericColumns}
                landscape={landscape}
                reportLayout={reportLayout}
                reportFilters={reportFilters}
                compactTable={compactTable}
                summaryFigures={summaryFigures}
              />
            </div>
          </div>
        </div>
        <DialogFooter className="shrink-0 flex-wrap items-center justify-between gap-2 border-t p-4 sm:p-5">
          <p className="mr-auto text-xs text-muted-foreground">
            {pageSizeLabel} page · Black &amp; white · Printed{" "}
            {new Intl.DateTimeFormat("en-GB", {
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
              hour: "2-digit",
              minute: "2-digit",
              hour12: true,
            })
              .format(new Date())
              .replaceAll("/", "-")}
          </p>
          {onExportPdf && (
            <Button variant="outline" disabled={pdfExporting} onClick={() => void onExportPdf()}>
              {pdfExporting ? "Preparing PDF…" : "Export PDF"}
            </Button>
          )}
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close preview
          </Button>
          <Button onClick={print}>
            <Mdl2Icon name="print" data-icon="inline-start" />
            Print…
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PrintSheet({
  company,
  logo,
  title,
  subtitle,
  columns,
  rows,
  total,
  totalDetails,
  challan,
  numericColumns = [],
  preview = false,
  landscape = false,
  reportLayout = false,
  reportFilters = [],
  compactTable = false,
  summaryFigures = [],
}: {
  company: CompanyProfile | null;
  logo: string | null;
  title: string;
  subtitle?: string;
  columns: string[];
  rows: string[][];
  total?: string;
  totalDetails?: Array<{ label: string; value: string }>;
  challan?: {
    number: string;
    date: string;
    party: string;
    partyLabel?: string;
    location: string;
  };
  numericColumns?: string[];
  preview?: boolean;
  landscape?: boolean;
  reportLayout?: boolean;
  reportFilters?: string[];
  compactTable?: boolean;
  summaryFigures?: Array<{ label: string; value: string }>;
}) {
  const displayedRows = title === "Stock Ledger Item Wise"
    ? (() => {
        const attributeColumns = ["Brand", "Category"].map((column) => columns.indexOf(column)).filter((index) => index >= 0);
        const previousValues = new Map<number, string>();
        return rows.map((row) => {
          if (row[0] === "Item Total:") {
            previousValues.clear();
            return row;
          }
          const displayedRow = [...row];
          for (const column of attributeColumns) {
            const value = row[column];
            if (!value) continue;
            if (previousValues.get(column) === value) displayedRow[column] = "";
            else previousValues.set(column, value);
          }
          return displayedRow;
        });
      })()
    : title === "Stock Ledger"
    ? (() => {
        const attributeColumns = ["Brand", "Category", "Item"].map((column) => columns.indexOf(column)).filter((index) => index >= 0);
        const documentColumn = columns.indexOf("Document No.");
        const previousValues = new Map<number, string>();
        return rows.map((row) => {
          // The opening balance row introduces the item, so the movement rows
          // beneath it only need the movement detail, not the same identity again.
          if (row[documentColumn] === "Opening balance") {
            previousValues.clear();
            for (const column of attributeColumns) previousValues.set(column, row[column]);
            return row;
          }
          const displayedRow = [...row];
          for (const column of attributeColumns) {
            const value = row[column];
            if (!value) continue;
            if (previousValues.get(column) === value) displayedRow[column] = "";
            else previousValues.set(column, value);
          }
          return displayedRow;
        });
      })()
    : rows;

  const companyName = company?.name.trim() || "TradeLedger Office";
  const companyDetails = [
    company?.address.trim(),
    company?.phone.trim() ? `Phone: ${company.phone.trim()}` : "",
    !challan && company?.fiscalYear.trim()
      ? `Fiscal year: ${company.fiscalYear.trim()}`
      : "",
  ].filter((detail): detail is string => Boolean(detail));
  const challanDate = challan ? formatDate(challan.date) : "";
  const todayDate = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  })
    .format(new Date())
    .replaceAll("/", "-");

  return (
    <article
      className={`print-sheet${preview ? " print-preview-sheet" : ""}${title === "Stock Ledger" ? " print-stock-ledger" : ""}${title === "Trial Balance" || title === "Sales Profitability Report" ? " print-narrow-page" : ""}${challan ? " print-challan" : ""}${title === "Party Wise Item Detail" ? " print-challan-register" : ""}${landscape ? " print-landscape" : ""}${reportLayout ? " print-report" : ""}${preview && compactTable ? " print-report-compact" : ""}`}
    >
      <header className="print-company">
        <div className={reportLayout ? "print-report-brand" : "print-brand"}>
          {logo && <img className="print-logo" src={logo} alt="" />}
          <div className="print-company-copy">
            <h1>{companyName}</h1>
            {companyDetails.length > 0 && (
              <div className="print-company-details">
                {companyDetails.map((detail) => (
                  <span key={detail}>{detail}</span>
                ))}
              </div>
            )}
          </div>
        </div>
        {challan ? (
          <div className="print-report-title print-challan-title-center">
            <p className="print-report-date">{todayDate}</p>
            <h2>{printDisplayTitle(title)}</h2>
          </div>
        ) : reportLayout ? (
          <div className="print-report-title">
            <p className="print-report-date">{todayDate}</p>
            <h2>{printDisplayTitle(title)}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
        ) : challan ? (
          <div className="print-challan-title">
            <h2>{title}</h2>
          </div>
        ) : (
          !reportLayout && (
            <p className="print-date">
              Printed{" "}
              {new Intl.DateTimeFormat("en-GB", {
                timeZone: "Asia/Karachi",
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
                hour12: true,
              })
                .format(new Date())
                .replaceAll("/", "-")}{" "}
              PKT
            </p>
          )
        )}
        {(reportLayout || challan) && reportFilters.length > 0 ? (
          <section
            className="print-report-filter-section"
            aria-label="Applied filters"
          >
            {!["Stock Ledger", "Stock Ledger Item Wise", "Party Wise Item Detail", "Sales Profitability Report", "Stock Valuation Summary", "Aging Report", "Party Ledger", "PAYMENT", "RECEIPT", "VOUCHER", "JOURNAL VOUCHER", "Purchase Challan", "Sale Challan"].includes(
              title,
            ) && <h3>Filters</h3>}
            <dl className={`print-report-filters ${title === "Stock Ledger" ? "stock-ledger-report-filters" : ""}`}>
              {reportFilters.map((filter) => {
                const separator = filter.indexOf(":");
                const label =
                  separator > -1 ? filter.slice(0, separator) : "Filter";
                const value =
                  separator > -1 ? filter.slice(separator + 1).trim() : filter;
                return (
                  <div key={filter}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                );
              })}
            </dl>
          </section>
        ) : reportLayout ? (
          <div aria-hidden="true" />
        ) : null}
      </header>
      {challan && !reportLayout && (
        <dl className="print-challan-meta">
          <div>
            <dt>Challan No.</dt>
            <dd>{challan.number}</dd>
          </div>
          <div>
            <dt>Date</dt>
            <dd>{challanDate}</dd>
          </div>
          <div>
            <dt>Location</dt>
            <dd>{challan.location}</dd>
          </div>
        </dl>
      )}
      {challan ? (
        <div className="print-challan-party">
          <div className="print-challan-party-name">
            <span>{challan.partyLabel || "Party"}</span>
            <strong>{challan.party}</strong>
          </div>
          {subtitle && (
            <p className="print-challan-description">{subtitle}</p>
          )}
        </div>
      ) : !reportLayout ? (
        <div className="print-document-heading">
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
      ) : null}
      <table className={`print-table${challan && columns.length > 11 ? " print-challan-expanded-table" : ""}`}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                className={`${title === "Party Wise Item Detail" || numericColumns.includes(column) || column === "Location" ? "print-number" : ""}`}
                key={column}
              >
                {printColumnLabel(column)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {displayedRows.map((row, index) => {
            const isOpeningBalanceRow =
              title === "Stock Ledger" &&
              row[columns.indexOf("Document No.")] === "Opening balance";
            const isPartyTotalRow =
              title === "Party Ledger" && row[0] === "Party Total:";
            const isPartyItemTypeTotalRow =
              title === "Party Wise Item Detail" && ["Total Sales", "Total Purchases"].includes(row[0]);
            return (
            <tr className={`${["Stock Ledger", "Stock Ledger Item Wise", "Stock Valuation Summary"].includes(title) && row[0] === "Item Total:" ? "print-item-total" : ""} ${isPartyTotalRow ? "print-party-total" : ""} ${isPartyItemTypeTotalRow ? "print-party-item-type-total" : ""} ${isOpeningBalanceRow ? "print-opening-balance" : ""}`} key={index}>
              {isPartyTotalRow ? (() => {
                const debitColumn = columns.indexOf("Debit");
                return row.map((value, cell) => {
                  if (cell < debitColumn) return cell === 0 ? <td className="print-party-total-label" colSpan={Math.max(1, debitColumn)} key={cell}>{value}</td> : null;
                  return <td className={`${numericColumns.includes(columns[cell]) ? "print-number" : ""} font-bold`} key={cell}>{value || ""}</td>;
                });
              })() : title === "Stock Ledger Item Wise" && row[0] === "Item Total:" ? (() => {
                const totalColumn = columns.findIndex((column) => ["Balance Qty", "Cost Price", "Amount"].includes(column));
                const locationColumn = columns.indexOf("Location");
                return row.map((value, cell) => {
                  if (cell < locationColumn) return cell === 0 ? <td colSpan={Math.max(1, locationColumn)} key={cell}></td> : null;
                  if (cell > locationColumn && cell < totalColumn) return null;
                  if (cell === locationColumn) return <td className="print-item-total-label" colSpan={Math.max(1, totalColumn - locationColumn)} key={cell}>Item Total:</td>;
                  return <td className={`${numericColumns.includes(columns[cell]) ? "print-number" : ""} font-bold`} key={cell}>{value || ""}</td>;
                });
              })() : title === "Stock Ledger" && row[0] === "Item Total:" ? (() => {
                const totalColumn = columns.findIndex((column) => column === "Quantity In");
                return row.map((value, cell) => {
                  if (cell > 0 && cell < totalColumn) return null;
                  if (cell === 0) return <td className="print-item-total-label" colSpan={Math.max(1, totalColumn)} key={cell}>Item Total:</td>;
                  return <td className={`${numericColumns.includes(columns[cell]) ? "print-number" : ""} font-bold`} key={cell}>{value || ""}</td>;
                });
              })() : row.map((value, cell) => (
                  <td
                    className={`${title === "Party Wise Item Detail" || numericColumns.includes(columns[cell]) || columns[cell] === "Location" ? "print-number" : ""} ${columns[cell] === "P/L %" ? "print-profit-percent" : ""} ${title !== "Stock Valuation Summary" && ["Brand", "Category", "Item", "Description"].includes(columns[cell]) && !value ? "print-attribute-empty" : ""}`}
                    key={cell}
                  >
                    {title === "Party Wise Item Detail" && value === ""
                      ? ""
                      : ["Brand", "Category", "Description"].includes(columns[cell]) && !value
                      ? ""
                      : title === "Stock Ledger" &&
                          (isOpeningBalanceRow || ["Brand", "Category", "Item"].includes(columns[cell] ?? "")) &&
                          !value
                        ? ""
                        : /date/i.test(columns[cell] || "") && typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)
                          ? formatDate(value)
                          : title === "Stock Valuation Summary" && !value ? "" : value || "—"}
                  </td>
                ))}
            </tr>
            );
          })}
        </tbody>
      </table>
      {(reportLayout || challan) && summaryFigures.length > 0 && (
        <section
          className={`print-report-summary${summaryFigures.some((figure) => figure.label === "Total purchase amount") ? " print-report-summary-profit" : ""}${title === "Stock Ledger Item Wise" || title === "Party Wise Item Detail" ? " print-report-summary-item-wise" : title === "Stock Valuation Summary" ? " print-report-summary-stock-valuation" : title === "Sales Profitability Report" ? " print-report-summary-sales-profitability" : ""}`}
          aria-label={title === "Stock Ledger Item Wise" ? "Item-wise stock summary" : "Final report figures"}
        >
          <dl>
            {summaryFigures.map((figure) => (
              <div key={figure.label}>
                <dt>{figure.label}</dt>
                <dd>{figure.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {totalDetails && totalDetails.length > 0 && (
        <dl className="print-total-details">
          {totalDetails.map((detail) => (
            <div key={detail.label}>
              <dt>{detail.label}</dt>
              <dd>{detail.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {total && (
        <p className={`print-total${challan ? " print-challan-total" : ""}`}>
          <span>{challan ? "Grand total" : "Total"}</span>
          <strong>{total}</strong>
        </p>
      )}
      {challan ? (
        <footer className="print-challan-signatures">
          <span>Prepared by</span>
          <span>Received by</span>
          <span>Signature</span>
        </footer>
      ) : (
        <footer className="print-footer">
          Generated by TradeLedger Office · Verify totals against authorized
          source documents.
        </footer>
      )}
    </article>
  );
}
