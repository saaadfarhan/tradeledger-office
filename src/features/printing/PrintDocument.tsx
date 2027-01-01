import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { Mdl2Icon } from "@/components/ui/mdl2-icon";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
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
import { shareWhatsAppDocument } from "@/features/printing/share-whatsapp";

function printDisplayTitle(title: string) {
  if (title === "Parchi Statement") return "Parchi Statement";
  if (title === "Purchase Order Profit/Loss") return "Purchase Challan Profitability";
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
    "cheque #": "Chq #",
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

const ACCOUNT_ACTIVITY_PRINT_GROUPS = [
  {
    label: "Last Payment",
    columns: ["Last Payment Date", "Last Payment Amount"],
    labels: ["Date", "Amount"],
  },
  {
    label: "Last Sale/Purchase",
    columns: [
      "Last Sale/Purchase Ref #",
      "Last Sale/Purchase Date",
      "Last Sale/Purchase Amount",
    ],
    labels: ["Ref #", "Date", "Amount"],
  },
];

const TRIAL_BALANCE_PRINT_GROUPS = [
  {
    label: "Opening",
    columns: ["Opening Debit", "Opening Credit"],
    labels: ["Debit", "Credit"],
  },
  {
    label: "Period",
    columns: ["Period Debit", "Period Credit"],
    labels: ["Debit", "Credit"],
  },
  {
    label: "Closing",
    columns: ["Closing Debit", "Closing Credit"],
    labels: ["Debit", "Credit"],
  },
];

function splitParchiStatementColumns(
  rowHeights: number[],
  headerHeight: number,
  availableHeight: number,
) {
  const columns: number[][] = [];
  let currentColumn: number[] = [];
  let usedHeight = headerHeight;
  const flushColumn = () => {
    if (currentColumn.length === 0) return;
    columns.push(currentColumn);
    currentColumn = [];
    usedHeight = headerHeight;
  };

  for (let rowIndex = 0; rowIndex < rowHeights.length; rowIndex += 1) {
    if (
      currentColumn.length > 0 &&
      usedHeight + rowHeights[rowIndex] > availableHeight
    ) {
      flushColumn();
    }
    currentColumn.push(rowIndex);
    usedHeight += rowHeights[rowIndex];
  }
  flushColumn();
  return columns;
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
const DEFAULT_ZOOM = 1.75;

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
  yearlyTables,
  total,
  totalDetails,
  challan,
  numericColumns = [],
  landscape = false,
  reportLayout = false,
  reportFilters = [],
  summaryFigures = [],
  rowClassNames,
  pageSize,
}: {
  company: CompanyProfile | null;
  logo: string | null;
  title: string;
  subtitle?: string;
  columns: string[];
  rows: string[][];
  yearlyTables?: Array<{ title: string; columns: string[]; rows: string[][]; headingRight?: string }>;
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
  rowClassNames?: Array<string | undefined>;
  pageSize?: "narrow";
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
        yearlyTables={yearlyTables}
        total={total}
        totalDetails={totalDetails}
        challan={challan}
        numericColumns={numericColumns}
        landscape={landscape}
        reportLayout={reportLayout}
        reportFilters={reportFilters}
        summaryFigures={summaryFigures}
        rowClassNames={rowClassNames}
        pageSize={pageSize}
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
  yearlyTables,
  total,
  totalDetails,
  challan,
  numericColumns = [],
  landscape = false,
  reportLayout = false,
  reportFilters = [],
  compactTable = false,
  summaryFigures = [],
  rowClassNames,
  pageSize,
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
  yearlyTables?: Array<{ title: string; columns: string[]; rows: string[][]; headingRight?: string }>;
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
  rowClassNames?: Array<string | undefined>;
  pageSize?: "narrow";
}) {
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [appZoomFactor, setAppZoomFactor] = useState(getAppZoomFactor);
  const [canPan, setCanPan] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const previousZoomRef = useRef(DEFAULT_ZOOM / Math.max(0.01, getAppZoomFactor()));
  const pendingZoomAnchorRef = useRef<{ x: number; y: number } | null>(null);
  const panSessionRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  useEffect(
    () => subscribeAppZoom(() => setAppZoomFactor(getAppZoomFactor())),
    [],
  );

  // Native app zoom scales the whole webview; dividing it back out keeps the
  // preview at one constant physical size regardless of main app zoom.
  const renderedZoom = zoom / Math.max(0.01, appZoomFactor);
  const zoomPercent = Math.round(zoom * 100);
  const narrowPage =
    pageSize === "narrow" || title === "Sales Profitability Report";
  const pageSizeLabel = narrowPage ? "A5" : "A4";

  // Keep whatever the user was reading in the middle of the viewport when the
  // scale changes, otherwise zooming in throws away their place in the table.
  // Ctrl+wheel zooms around the pointer instead of the viewport centre.
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const previous = previousZoomRef.current;
    if (!viewport || previous === renderedZoom) return;
    const ratio = renderedZoom / previous;
    const anchor = pendingZoomAnchorRef.current;
    pendingZoomAnchorRef.current = null;
    const anchorX = anchor?.x ?? viewport.clientWidth / 2;
    const anchorY = anchor?.y ?? viewport.clientHeight / 2;
    viewport.scrollLeft = Math.max(
      0,
      (viewport.scrollLeft + anchorX) * ratio - anchorX,
    );
    viewport.scrollTop = Math.max(
      0,
      (viewport.scrollTop + anchorY) * ratio - anchorY,
    );
    previousZoomRef.current = renderedZoom;
  }, [renderedZoom]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || !open) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const deltaY = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      const nextZoom = clampZoom(zoom * Math.exp(-deltaY * 0.001));
      if (nextZoom === zoom) return;
      const rect = viewport.getBoundingClientRect();
      pendingZoomAnchorRef.current = {
        x: Math.min(Math.max(event.clientX - rect.left, 0), viewport.clientWidth),
        y: Math.min(Math.max(event.clientY - rect.top, 0), viewport.clientHeight),
      };
      setZoom(nextZoom);
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, [open, zoom]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || !open) {
      setCanPan(false);
      return;
    }
    const update = () => {
      setCanPan(
        viewport.scrollWidth > viewport.clientWidth + 1 ||
          viewport.scrollHeight > viewport.clientHeight + 1,
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(viewport);
    if (viewport.firstElementChild) observer.observe(viewport.firstElementChild);
    return () => observer.disconnect();
  }, [open, renderedZoom]);

  useEffect(() => {
    if (open) return;
    panSessionRef.current = null;
    setIsPanning(false);
  }, [open]);

  const setZoomLevel = (value: number) => {
    pendingZoomAnchorRef.current = null;
    setZoom(clampZoom(value));
  };

  const handlePanPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || event.button !== 0 || !canPan) return;
    const viewport = event.currentTarget;
    const rect = viewport.getBoundingClientRect();
    const scrollbarX = rect.left + viewport.clientLeft + viewport.clientWidth;
    const scrollbarY = rect.top + viewport.clientTop + viewport.clientHeight;
    if (event.clientX >= scrollbarX || event.clientY >= scrollbarY) return;
    event.preventDefault();
    panSessionRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: viewport.scrollLeft,
      scrollTop: viewport.scrollTop,
    };
    viewport.setPointerCapture(event.pointerId);
    setIsPanning(true);
  };

  const handlePanPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const session = panSessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.currentTarget.scrollLeft =
      session.scrollLeft - (event.clientX - session.startX);
    event.currentTarget.scrollTop =
      session.scrollTop - (event.clientY - session.startY);
  };

  const endPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const session = panSessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    panSessionRef.current = null;
    setIsPanning(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const print = () => {
    onOpenChange(false);
    window.setTimeout(onPrint, 160);
  };

  const shareToWhatsApp = () => {
    void shareWhatsAppDocument({
      company,
      title: printDisplayTitle(title),
      subtitle,
      reportFilters,
      summaryFigures,
      totalDetails,
      total,
      challan,
      columns,
      rows,
    });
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
            Drag to pan · <Kbd>Ctrl</Kbd>+scroll to zoom · Printed page stays {pageSizeLabel}.
          </p>
        </div>
        <div
          ref={viewportRef}
          className={`min-h-0 flex-1 overflow-auto bg-muted p-2 sm:p-4${canPan ? " print-preview-can-pan" : ""}${isPanning ? " print-preview-panning" : ""}${reportLayout ? " print-preview-report-viewport" : ""}`}
          onPointerDown={handlePanPointerDown}
          onPointerMove={handlePanPointerMove}
          onPointerUp={endPan}
          onPointerCancel={endPan}
          onLostPointerCapture={endPan}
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
                yearlyTables={yearlyTables}
                total={total}
                totalDetails={totalDetails}
                challan={challan}
                numericColumns={numericColumns}
                landscape={landscape}
                reportLayout={reportLayout}
                reportFilters={reportFilters}
                compactTable={compactTable}
                summaryFigures={summaryFigures}
                rowClassNames={rowClassNames}
                pageSize={pageSize}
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
          <Button variant="outline" onClick={shareToWhatsApp}>
            <Mdl2Icon name="share" data-icon="inline-start" />
            Share on WhatsApp
          </Button>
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
  yearlyTables,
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
  rowClassNames = [],
  pageSize,
}: {
  company: CompanyProfile | null;
  logo: string | null;
  title: string;
  subtitle?: string;
  columns: string[];
  rows: string[][];
  yearlyTables?: Array<{ title: string; columns: string[]; rows: string[][]; headingRight?: string }>;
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
  rowClassNames?: Array<string | undefined>;
  pageSize?: "narrow";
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
  const parchiDateIndex = columns.indexOf("Date");
  const parchiOpeningOrdinalByRow = title === "Parchi Statement"
    ? displayedRows.reduce<number[]>((ordinals, row) => {
        const previousOrdinal = ordinals[ordinals.length - 1] ?? 0;
        ordinals.push(row[parchiDateIndex] === "Opening" ? previousOrdinal + 1 : previousOrdinal);
        return ordinals;
      }, [])
    : [];
  const [partyStatementColumnIndices, setPartyStatementColumnIndices] = useState<number[][] | null>(null);
  const partyStatementColumnsRef = useRef<HTMLDivElement>(null);
  const partyStatementMeasureRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (title !== "Parchi Statement") return;
    const columnsElement = partyStatementColumnsRef.current;
    const measureElement = partyStatementMeasureRef.current;
    if (!columnsElement || !measureElement) return;
    const measure = () => {
      const availableHeight = columnsElement.clientHeight;
      const table = measureElement.querySelector("table");
      if (!availableHeight || !table) return;
      const rowElements = Array.from(table.tBodies[0]?.rows ?? []);
      if (rowElements.length !== displayedRows.length) return;
      const next = splitParchiStatementColumns(
        rowElements.map((row) => row.offsetHeight),
        table.tHead?.offsetHeight ?? 0,
        availableHeight,
      );
      setPartyStatementColumnIndices((current) => {
        if (
          current &&
          current.length === next.length &&
          current.every(
            (column, index) =>
              column.length === next[index].length &&
              column.every((rowIndex, position) => rowIndex === next[index][position]),
          )
        ) {
          return current;
        }
        return next;
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(columnsElement);
    observer.observe(measureElement);
    return () => observer.disconnect();
  }, [columns, displayedRows, parchiDateIndex, preview, title]);
  const effectiveParchiColumns = (
    partyStatementColumnIndices ?? [displayedRows.map((_, index) => index)]
  )
    .map((column) => column.filter((rowIndex) => rowIndex < displayedRows.length))
    .filter((column) => column.length > 0);
  const partyStatementPages: number[][][] = effectiveParchiColumns.length > 0
    ? Array.from(
        { length: Math.ceil(effectiveParchiColumns.length / 2) },
        (_, pageIndex) =>
          effectiveParchiColumns.slice(pageIndex * 2, pageIndex * 2 + 2),
      )
    : [[[]]];
  const candidateHeaderGroups =
    title === "Account Activity Summary"
      ? ACCOUNT_ACTIVITY_PRINT_GROUPS
      : title === "Trial Balance"
        ? TRIAL_BALANCE_PRINT_GROUPS
        : null;
  const accountActivityGroups =
    candidateHeaderGroups &&
    candidateHeaderGroups.every((group) =>
      group.columns.every((column) => columns.includes(column)),
    )
      ? candidateHeaderGroups
      : null;
  const accountActivityGroupedColumns = new Set(
    accountActivityGroups?.flatMap((group) => group.columns) ?? [],
  );
  const accountActivityLeadingColumns = accountActivityGroups
    ? columns.filter((column) => !accountActivityGroupedColumns.has(column))
    : [];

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

  const sheetClassName = `print-sheet${preview ? " print-preview-sheet" : ""}${title === "Party Ledger" ? " print-party-ledger" : ""}${title === "Stock Ledger" ? " print-stock-ledger" : ""}${title === "Rate List" ? " print-rate-list" : ""}${title === "Pending Goods" ? " print-pending-goods" : ""}${pageSize === "narrow" || title === "Sales Profitability Report" ? " print-narrow-page" : ""}${title === "Yearly Report" ? " print-yearly-page" : ""}${challan ? " print-challan" : ""}${title === "Party Wise Item Detail" ? " print-challan-register" : ""}${title === "Parchi Statement" ? " print-parchi-statement" : ""}${title === "Uncleared Cheques" ? " print-uncleared-cheques" : ""}${landscape ? " print-landscape" : ""}${reportLayout ? " print-report" : ""}${preview && compactTable ? " print-report-compact" : ""}`;
  const printLogo = logo || "/tradeledger-logo.png";
  const visibleReportFilters = reportFilters;
  const previewReportFilters = reportFilters.filter((filter) => {
    const separator = filter.indexOf(":");
    const value = separator >= 0 ? filter.slice(separator + 1).trim() : filter;
    return !value.includes(",");
  });
  const sheetHeader = (
    <header className="print-company">
      <div className={reportLayout ? "print-report-brand" : "print-brand"}>
        <img className="print-logo" src={printLogo} alt="" />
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
      {(reportLayout || challan) && (preview ? previewReportFilters : visibleReportFilters).length > 0 ? (
        <section
          className="print-report-filter-section"
          aria-label="Applied filters"
        >
          <dl className={`print-report-filters ${title === "Stock Ledger" ? "stock-ledger-report-filters" : ""}`}>
            {(preview ? previewReportFilters : visibleReportFilters).map((filter) => {
              const separator = filter.indexOf(":");
              const label =
                separator > -1 ? filter.slice(0, separator) : "Filter";
              const value =
                separator > -1 ? filter.slice(separator + 1).trim() : filter;
              return (
                <div className={title === "Party Ledger" && label.trim().toLocaleLowerCase() === "party" ? "print-party-ledger-filter" : undefined} key={filter}>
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
  );
  const renderParchiRow = (row: string[], key: number) => {
    const isRunningBalanceRow = !row[parchiDateIndex] && columns.includes("Amount");
    const isOpeningRow = row[parchiDateIndex] === "Opening";
    const openingOrdinal = parchiOpeningOrdinalByRow[key] ?? 0;
    return (
      <tr
        className={`${isRunningBalanceRow ? "print-parchi-running-total" : ""} ${isOpeningRow ? "print-parchi-opening" : ""} ${isOpeningRow && openingOrdinal >= 2 ? "print-parchi-opening-separator" : ""}`}
        key={key}
      >
        {row.map((value, cell) => (
          <td
            className={`${numericColumns.includes(columns[cell]) ? "print-number" : ""} ${isRunningBalanceRow && columns[cell] === "Amount" ? "font-bold" : ""}`}
            key={cell}
          >
            {/date/i.test(columns[cell] || "") && typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)
              ? formatDate(value)
              : value}
          </td>
        ))}
      </tr>
    );
  };
  if (title === "Parchi Statement") {
    return (
      <>
        {partyStatementPages.map((pageColumns, pageIndex) => (
          <article className={sheetClassName} key={pageIndex}>
            {pageIndex === 0 && (
              <div
                className="party-statement-measure"
                ref={partyStatementMeasureRef}
                aria-hidden="true"
              >
                <table className="print-table party-statement-print-table">
                  <thead>
                    <tr>
                      {columns.map((column) => (
                        <th className={numericColumns.includes(column) ? "print-number" : ""} key={column}>
                          {printColumnLabel(column)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {displayedRows.map((row, rowIndex) => renderParchiRow(row, rowIndex))}
                  </tbody>
                </table>
              </div>
            )}
            {sheetHeader}
            <div
              className="party-statement-print-columns"
              ref={pageIndex === 0 ? partyStatementColumnsRef : undefined}
            >
              {pageColumns.map((rowIndices, columnIndex) => (
                <table
                  className="print-table party-statement-print-table"
                  key={columnIndex}
                >
                  <thead>
                    <tr>
                      {columns.map((column) => (
                        <th className={numericColumns.includes(column) ? "print-number" : ""} key={column}>
                          {printColumnLabel(column)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rowIndices.map((rowIndex) =>
                      renderParchiRow(displayedRows[rowIndex], rowIndex),
                    )}
                  </tbody>
                </table>
              ))}
            </div>
            <footer className="print-footer">
              Generated by TradeLedger Office · Verify totals against authorized
              source documents.
            </footer>
          </article>
        ))}
      </>
    );
  }

  return (
    <article className={sheetClassName}>
      {sheetHeader}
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
      {yearlyTables ? <>
        <div className="yearly-report-print-tables">{yearlyTables.slice(0, 2).map((table) => <section className="yearly-report-print-column" key={table.title}><h3 className="yearly-report-print-heading"><span>{table.title}</span>{table.headingRight && <span>{table.headingRight}</span>}</h3><table className="print-table yearly-report-print-table"><thead><tr>{table.columns.map((column) => <th key={column}>{column}</th>)}</tr></thead><tbody>{table.rows.map((row, rowIndex) => <tr className={rowIndex === table.rows.length - 1 ? "yearly-report-print-total" : ""} key={rowIndex}>{row.map((value, cellIndex) => <td key={cellIndex}>{value}</td>)}</tr>)}</tbody></table></section>)}</div>
        {yearlyTables[2] && <div className="yearly-report-profitability-row">
          <section className="yearly-report-print-column"><h3 className="yearly-report-print-heading"><span>{yearlyTables[2].title}</span>{yearlyTables[2].headingRight && <span>{yearlyTables[2].headingRight}</span>}</h3><table className="print-table yearly-report-print-table"><thead><tr>{yearlyTables[2].columns.map((column) => <th key={column}>{column}</th>)}</tr></thead><tbody>{yearlyTables[2].rows.map((row, rowIndex) => <tr className={rowIndex === yearlyTables[2].rows.length - 1 ? "yearly-report-print-total" : ""} key={rowIndex}>{row.map((value, cellIndex) => <td key={cellIndex}>{value}</td>)}</tr>)}</tbody></table></section>
          <section className="print-report-summary print-report-summary-yearly" aria-label="Yearly position"><dl>{summaryFigures.map((figure) => <div key={figure.label}><dt>{figure.label}</dt><dd>{figure.value}</dd></div>)}</dl></section>
        </div>}
      </>
      : title === "Purchase Challan Profitability" || title === "Purchase Order Profit/Loss" ? <div className="purchase-profit-print">
        {(() => {
          const purchaseColumns = ["Item Code", "Description", "Qty", "Cost Price", "Amount", "Bal. Qty", "Balance Amount"];
          const saleColumns = ["Sale Bill #", "Party", "Item Code", "Description", "Qty", "Sale Price", "Amount"];
          const purchaseTotalIndex = rows.findIndex((row) => row[0] === "Total:");
          const saleMarkerIndex = rows.findIndex((row, index) => index > purchaseTotalIndex && row[0] === "Sale Bill #");
          const purchaseRows = (purchaseTotalIndex >= 0 ? rows.slice(0, purchaseTotalIndex) : []).filter((row) => row.some((value) => value !== ""));
          const salesRows = saleMarkerIndex >= 0 ? rows.slice(saleMarkerIndex + 1).filter((row) => row[0] !== "Total:") : [];
          const purchaseTotal = purchaseTotalIndex >= 0 ? rows[purchaseTotalIndex] : undefined;
          const saleTotal = [...rows].reverse().find((row) => row[0] === "Total:");
          const widths = ["8.5%", "24.5%", "7%", "11.5%", "17%", "12.5%", "19%"];
          const cellClass = (column: string, index: number) =>
            column === "Description" || column === "Party"
              ? "purchase-profit-description"
              : column === "Item Code" || column === "Qty" || column === "Bal. Qty" || index === 0
                ? "purchase-profit-center"
                : "purchase-profit-right";
          const renderTable = (tableColumns: string[], tableRows: string[][], tableWidths: string[], totalRow: string[] | undefined, isSales = false) => <table className={`print-table purchase-profit-print-table${isSales ? " purchase-profit-sales-table" : ""}`}><colgroup>{tableColumns.map((column, index) => <col key={column} style={{ width: tableWidths[index] }} />)}</colgroup><thead><tr>{tableColumns.map((column) => <th key={column}>{column}</th>)}</tr></thead><tbody>{tableRows.map((row, rowIndex) => <tr key={rowIndex}>{tableColumns.map((column, index) => <td className={cellClass(column, index)} key={column}>{row[index] ?? ""}</td>)}</tr>)}<tr className="purchase-profit-print-total"><td>Total:</td>{tableColumns.slice(1).map((column, index) => {
            const value = totalRow?.[index + 1] ?? "";
            const shouldBox = isSales ? column === "Qty" || column === "Amount" : column === "Qty" || column === "Amount" || column === "Balance Amount";
            return <td className={`${cellClass(column, index + 1)}${shouldBox ? " purchase-profit-box" : ""}`} key={column}>{value}</td>;
          })}</tr></tbody></table>;
          const salesWidths = ["8.5%", "17%", "8.5%", "29%", "7%", "12%", "18%"];
          return <>{renderTable(purchaseColumns, purchaseRows, widths, purchaseTotal)}{renderTable(saleColumns, salesRows, salesWidths, saleTotal, true)}</>;
        })()}
      </div> : title === "Aging Report" ? <div className="aging-print-sections">
        {(() => {
          const renderSection = (sectionRows: string[][], sectionClasses: Array<string | undefined>) => (
            <section className="aging-print-section">
              <table className="print-table aging-print-table">
                <thead>
                  <tr>
                    {columns.map((column) => (
                      <th
                        key={column}
                        className={["Dr", "Cr", "Balance", "Date", "Chq", "Chq Dt"].includes(column) ? "print-number" : ""}
                      >
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sectionRows.length === 0 ? (
                    <tr>
                      <td colSpan={columns.length} className="print-number">No entries</td>
                    </tr>
                  ) : (
                    sectionRows.map((row, rowIndex) => {
                      const cls = sectionClasses[rowIndex] ?? "";
                      if (cls.includes("aging-print-party-header")) {
                        return (
                          <tr key={rowIndex} className={cls}>
                            <td colSpan={columns.length}>{row[0]}</td>
                          </tr>
                        );
                      }
                      return (
                        <tr key={rowIndex} className={cls}>
                          {row.map((value, cell) => {
                            const col = columns[cell] ?? "";
                            const formatted =
                              (col === "Date" || col === "Chq Dt") && /^\d{4}-\d{2}-\d{2}/.test(value)
                                ? formatDate(value)
                                : value;
                            return (
                              <td
                                key={cell}
                                className={["Dr", "Cr", "Balance", "Date", "Chq", "Chq Dt"].includes(col) ? "print-number" : ""}
                              >
                                {formatted}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </section>
          );
          return renderSection(rows, rowClassNames);
        })()}
      </div> : <table className={`print-table${title === "Yearly Report" ? " yearly-report-print-table" : ""}${challan && columns.length > 11 ? " print-challan-expanded-table" : ""}`}>
        <thead>
          {accountActivityGroups ? (
            <>
              <tr>
                {accountActivityLeadingColumns.map((column) => (
                  <th
                    rowSpan={2}
                    className={`${numericColumns.includes(column) || column === "Location" ? "print-number" : ""}`}
                    key={column}
                  >
                    {printColumnLabel(column)}
                  </th>
                ))}
                {accountActivityGroups.map((group) => (
                  <th colSpan={group.columns.length} className="print-number" key={group.label}>
                    {group.label}
                  </th>
                ))}
              </tr>
              <tr>
                {accountActivityGroups.flatMap((group) =>
                  group.columns.map((column, index) => (
                    <th
                      className={`${numericColumns.includes(column) ? "print-number" : ""}`}
                      key={column}
                    >
                      {group.labels[index]}
                    </th>
                  )),
                )}
              </tr>
            </>
          ) : (
            <tr>
              {columns.map((column) => (
                <th
                  className={`${title === "Party Wise Item Detail" || numericColumns.includes(column) || column === "Location" ? "print-number" : ""}`}
                  key={column}
                >
                  {title === "Rate List" && column === "Rate list" ? "Rate list" : printColumnLabel(column)}
                </th>
              ))}
            </tr>
          )}
        </thead>
        <tbody>
          {displayedRows.map((row, index) => {
            const rowClass = rowClassNames[index] ?? "";
            if (title === "Trial Balance" && rowClass.includes("trial-balance-print-break-row")) {
              return (
                <tr className={rowClass} aria-hidden="true" key={index}>
                  <td colSpan={columns.length} />
                </tr>
              );
            }
            const isRunningBalanceRow =
              title === "Parchi Statement" &&
              !row[columns.indexOf("Date")] &&
              columns.indexOf("Amount") >= 0;
            const isOpeningBalanceRow =
              title === "Stock Ledger" &&
              row[columns.indexOf("Document No.")] === "Opening balance";
            const isPartyTotalRow =
              title === "Party Ledger" && row[0] === "Party Total:";
            const isPartyItemTypeTotalRow =
              title === "Party Wise Item Detail" && ["Total Sales", "Total Purchases"].includes(row[0]);
            return (
            <tr className={`${["Stock Ledger", "Stock Ledger Item Wise", "Stock Valuation Summary"].includes(title) && row[0] === "Item Total:" ? "print-item-total" : ""} ${isPartyTotalRow ? "print-party-total" : ""} ${title === "Account Activity Summary" && row[0] === "Total" ? "print-account-activity-total" : ""} ${isPartyItemTypeTotalRow ? "print-party-item-type-total" : ""} ${isOpeningBalanceRow ? "print-opening-balance" : ""} ${title === "Yearly Report" && row[0] === "Total" ? "yearly-report-print-total" : ""} ${title === "Yearly Report" && row[0] === "Stock by Brand" ? "yearly-report-brand-section" : ""} ${title === "Yearly Report" && row[0] === "Brand" && row[1] === "Quantity" ? "yearly-report-brand-header" : ""} ${title === "Yearly Report" && row[0] === "Total" && row[1] !== "" ? "yearly-report-brand-total" : ""} ${rowClassNames[index] ?? ""}`} key={index}>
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
              })() : row.map((value, cell) => {
                  const isTrialBalanceBlankParent =
                    title === "Trial Balance" &&
                    rowClass.includes("trial-balance-print-blank-parent");
                  if (isTrialBalanceBlankParent && cell > 0) return null;
                  return (
                  <td
                    colSpan={isTrialBalanceBlankParent && cell === 0 ? columns.length : undefined}
                    className={`${title === "Party Wise Item Detail" || numericColumns.includes(columns[cell]) || columns[cell] === "Location" || title === "Party Ledger" && ["Date", "Cheque number"].includes(columns[cell] ?? "") ? "print-number" : ""} ${isRunningBalanceRow && columns[cell] === "Amount" ? "font-bold" : ""} ${columns[cell] === "P/L %" ? "print-profit-percent" : ""} ${title !== "Stock Valuation Summary" && ["Brand", "Category", "Item", "Description"].includes(columns[cell]) && !value ? "print-attribute-empty" : ""}`}
                    key={cell}
                  >
                    {title === "Trial Balance" && columns[cell] === "Account" ? (() => {
                      const depthMatch = rowClass.match(/trial-balance-print-depth-(\d+)/);
                      const depth = depthMatch ? Number(depthMatch[1]) : 0;
                      const isTotal = rowClass.includes("trial-balance-print-total");
                      return (
                        <span
                          className="trial-balance-print-account"
                          style={{ paddingLeft: `${depth * 10}px` }}
                        >
                          {!isTotal && depth > 0 ? (
                            <Mdl2Icon
                              name="cornerDownRight"
                              className="trial-balance-print-icon"
                            />
                          ) : null}
                          <span>{value}</span>
                        </span>
                      );
                    })() : title === "Trial Balance" && value === "—" ? (
                      <span className="trial-balance-print-zero">—</span>
                    ) : title === "Party Wise Item Detail" && value === ""
                      ? ""
                      : ["Brand", "Category", "Description"].includes(columns[cell]) && !value
                      ? ""
                      : title === "Stock Ledger" &&
                          (isOpeningBalanceRow || ["Brand", "Category", "Item"].includes(columns[cell] ?? "")) &&
                          !value
                        ? ""
                        : /date/i.test(columns[cell] || "") && typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)
                          ? formatDate(value)
                          : title === "Yearly Report"
                            ? value ?? ""
                            : title === "Stock Valuation Summary" && !value ? ""
                            : title === "Trial Balance" && !value ? ""
                              : value || "—"}
                  </td>
                  );
                })}
            </tr>
            );
          })}
        </tbody>
      </table>}
      {(reportLayout || challan) && summaryFigures.length > 0 && !yearlyTables && (
        <section
          className={`print-report-summary${summaryFigures.some((figure) => figure.label === "Total purchase amount") ? " print-report-summary-profit" : ""}${title === "Stock Ledger Item Wise" || title === "Party Wise Item Detail" ? " print-report-summary-item-wise" : title === "Stock Valuation Summary" ? " print-report-summary-stock-valuation" : title === "Sales Profitability Report" ? " print-report-summary-sales-profitability" : title === "Party Ledger" ? " print-report-summary-party-ledger" : title === "Purchase Challan Profitability" || title === "Purchase Order Profit/Loss" ? " print-report-summary-purchase-profit" : title === "Yearly Report" ? " print-report-summary-yearly" : title === "Pending Goods" ? " print-report-summary-pending-goods" : title === "Trial Balance" ? " print-report-summary-trial-balance" : title === "Aging Report" ? " print-report-summary-aging" : ""}`}
          aria-label={title === "Stock Ledger Item Wise" ? "Item-wise stock summary" : "Final report figures"}
        >
          <dl>
            {summaryFigures.map((figure) => (
              <div key={figure.label} >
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
