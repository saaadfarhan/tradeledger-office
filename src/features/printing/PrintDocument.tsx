import { createPortal } from "react-dom";
import { Mdl2Icon } from "@/components/ui/mdl2-icon";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/formatters";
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
  if (title === "Stock Ledger Item Wise") return "Item-wise Stock Balance";
  if (title === "Stock Ledger") return "Stock Movement Ledger";
  return title;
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
        <div className={`min-h-0 flex-1 overflow-auto bg-muted p-2 sm:p-4${reportLayout ? " print-preview-report-viewport" : ""}`}>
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
        <DialogFooter className="shrink-0 flex-wrap items-center justify-between gap-2 border-t p-4 sm:p-5">
          <p className="mr-auto text-xs text-muted-foreground">
            A4 page · Printed{" "}
            {new Intl.DateTimeFormat("en-GB", {
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
              hour: "2-digit",
              minute: "2-digit",
              hour12: true,
            }).format(new Date())}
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
  }).format(new Date());

  return (
    <article
      className={`print-sheet${preview ? " print-preview-sheet" : ""}${challan ? " print-challan" : ""}${landscape && !challan ? " print-landscape" : ""}${reportLayout ? " print-report" : ""}${preview && compactTable ? " print-report-compact" : ""}`}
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
        {reportLayout ? (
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
              }).format(new Date())}{" "}
              PKT
            </p>
          )
        )}
        {reportLayout && reportFilters.length > 0 ? (
          <section
            className="print-report-filter-section"
            aria-label="Applied filters"
          >
            {!["Stock Ledger", "Stock Ledger Item Wise", "Aging Report", "Party Ledger", "PAYMENT", "RECEIPT", "VOUCHER", "JOURNAL VOUCHER", "Purchase Challan", "Sale Challan"].includes(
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
          <span>{challan.partyLabel || "Party"}</span>
          <strong>{challan.party}</strong>
        </div>
      ) : !reportLayout ? (
        <div className="print-document-heading">
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
      ) : null}
      <table className="print-table">
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                className={
                  numericColumns.includes(column) ? "print-number" : undefined
                }
                key={column}
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr className={title === "Stock Ledger Item Wise" && row[0] === "Item Total:" ? "print-item-total" : undefined} key={index}>
              {title === "Stock Ledger Item Wise" && row[0] === "Item Total:" ? (() => {
                const totalColumn = columns.findIndex((column) => ["Balance Qty", "Cost Price", "Amount"].includes(column));
                const locationColumn = columns.indexOf("Location");
                return row.map((value, cell) => {
                  if (cell < locationColumn) return cell === 0 ? <td colSpan={Math.max(1, locationColumn)} key={cell}></td> : null;
                  if (cell > locationColumn && cell < totalColumn) return null;
                  if (cell === locationColumn) return <td className="print-item-total-label" colSpan={Math.max(1, totalColumn - locationColumn)} key={cell}>Item Total:</td>;
                  return <td className={`${numericColumns.includes(columns[cell]) ? "print-number" : ""} font-bold`} key={cell}>{value || ""}</td>;
                });
              })() : row.map((value, cell) => (
                  <td
                    className={`${numericColumns.includes(columns[cell]) ? "print-number" : ""} ${["Brand", "Category", "Description"].includes(columns[cell]) && !value ? "print-attribute-empty" : ""}`}
                    key={cell}
                  >
                    {["Brand", "Category", "Description"].includes(columns[cell]) && !value ? "" : /date/i.test(columns[cell] || "") && typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)
                      ? formatDate(value)
                      : value || "—"}
                  </td>
                ))}
            </tr>
          ))}
        </tbody>
      </table>
      {reportLayout && summaryFigures.length > 0 && (
        <section
          className="print-report-summary"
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
