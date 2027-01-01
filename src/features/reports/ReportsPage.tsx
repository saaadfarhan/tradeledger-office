import { officeBridge } from "@/api/officeBridge";
import { Fragment, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DatePicker } from "@/components/forms/DatePicker";
import { FormSectionHeading } from "@/components/forms/FormSectionHeading";
import type {
  Account,
  Challan,
  Cheque,
  CompanyProfile,
  Item,
  ItemAttributes,
  PendingGood,
  ReportResult as OfficeReportResult,
  StockMovement,
  Voucher,
} from "@/types";
import {
  accountDescendantCodes,
  buildAccountHierarchy,
  cashAndBankAccountCodes,
  cashAndBankAccounts,
  type HierarchicalAccount,
} from "@/lib/account-hierarchy";
import { Mdl2Icon } from "@/components/ui/mdl2-icon";
import type { InspectRecordTarget } from "@/components/RecordInspectorDialog";
import {
  PrintDocument,
  PrintPreviewDialog,
} from "@/features/printing/PrintDocument";
import { requestPrint } from "@/features/printing/request-print";
import { shareNativePdf, shareToWhatsAppWeb } from "@/features/printing/share-whatsapp";
import { buildSalesProfitabilityRows } from "@/lib/sales-profitability.ts";
import { buildPaymentExpenseBreakdown } from "@/lib/payment-expenses.ts";
import { buildFifoCostOfSales } from "@/lib/inventory-profit.ts";
import { PageHeader } from "@/components/layout/PageHeader";
import { Field, FormMultiSelect, FormSelect } from "@/components/forms/Fields";
import { formatDate, formatMoney as money, formatPakistaniNumber, formatQuantity } from "@/lib/formatters";
import { createXlsx } from "@/lib/xlsx";
import { REPORT_NAMES } from "@/lib/report-names";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type ReportRow = Record<string, string | number>;
type ReportItemReference = { code: string; label: string; unit: string };

function parseReportItemReferences(value: string | number | undefined): ReportItemReference[] {
  if (typeof value !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is ReportItemReference =>
          typeof entry === "object" && entry !== null &&
          "code" in entry && "label" in entry &&
          "unit" in entry && typeof entry.code === "string" &&
          typeof entry.label === "string" && typeof entry.unit === "string",
        )
      : [];
  } catch {
    return [];
  }
}

type ReportCriteria = {
  from: string;
  to: string;
  filter: string;
  party: string;
  account: string;
  item: string;
  location: string;
  brand: string;
  category: string;
};

type ReportDestination = "items" | "accounts";

const AS_OF_REPORTS = [
  "Aging Report",
  "Stock Ledger Item Wise",
  "Stock Valuation Summary",
];
const REPORT_DISPLAY_NAMES: Record<string, string> = {
  "Stock Ledger": "Stock Movement Ledger",
  "Stock Ledger Item Wise": "Item-wise Stock Balance",
  "Stock Valuation Summary": "Stock Valuation Summary",
};
function displayReportName(name: string) {
  return REPORT_DISPLAY_NAMES[name] ?? name;
}
function karachiToday() {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) =>
    parts.find((value) => value.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}
const REPORT_MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
function reportMonthFromValue(value: string | undefined) {
  const match = /^(\d{4})-(\d{2})/.exec(value?.trim() ?? "");
  if (!match) return "";
  const month = Number(match[2]);
  return month >= 1 && month <= 12 ? `${match[1]}-${match[2]}` : "";
}
function reportMonthEnd(monthKey: string) {
  const [year, month] = monthKey.split("-").map(Number);
  if (!year || !month || month < 1 || month > 12) return "";
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
function formatReportMonth(monthKey: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return monthKey;
  const month = Number(match[2]);
  if (month < 1 || month > 12) return monthKey;
  return `${REPORT_MONTH_NAMES[month - 1]}-${match[1].slice(-2)}`;
}
function yearlyReportCriteria(monthKey: string): ReportCriteria {
  return {
    from: `${monthKey}-01`,
    to: reportMonthEnd(monthKey),
    filter: "",
    party: "",
    account: "",
    item: "",
    location: "",
    brand: "",
    category: "",
  };
}
function partyCodesForFilter(accounts: Account[], account: Account) {
  const isPartyGroup = (description: string) =>
    /^(party|parties|receivables?|recievables?|payables?|customers?|vendors?|suppliers?)$/i.test(description.trim());
  if (isPartyGroup(account.description)) return true;
  let parentCode = account.parentCode;
  while (parentCode) {
    const parent = accounts.find((candidate) => candidate.code === parentCode);
    if (!parent) return false;
    if (isPartyGroup(parent.description)) return true;
    parentCode = parent.parentCode;
  }
  return false;
}

function buildTrialBalanceTreeRows(
  accounts: Account[],
  rows: ReportRow[],
): ReportRow[] {
  const balanceRows = rows.filter(
    (row) => typeof row.__accountCode === "string" && row.__accountCode,
  );
  if (!balanceRows.length) return rows;
  const balanceByCode = new Map(
    balanceRows.map((row) => [String(row.__accountCode), row]),
  );
  const treeAccounts: HierarchicalAccount[] = accounts.map((account) => ({
    code: account.code,
    description: account.description,
    parentCode: account.parentCode,
  }));
  const knownCodes = new Set(treeAccounts.map((account) => account.code));
  for (const row of balanceRows) {
    const code = String(row.__accountCode);
    if (knownCodes.has(code)) continue;
    treeAccounts.push({
      code,
      description: String(row.Account ?? code),
      parentCode: null,
    });
    knownCodes.add(code);
  }
  const parentByCode = new Map(
    treeAccounts.map((account) => [account.code, account.parentCode]),
  );
  const included = new Set<string>(
    balanceRows.map((row) => String(row.__accountCode)),
  );
  for (const code of [...included]) {
    let parentCode = parentByCode.get(code) ?? null;
    while (
      parentCode &&
      parentByCode.has(parentCode) &&
      !included.has(parentCode)
    ) {
      included.add(parentCode);
      parentCode = parentByCode.get(parentCode) ?? null;
    }
  }
  const hierarchy = buildAccountHierarchy(
    treeAccounts
      .filter((account) => included.has(account.code))
      .sort(
        (a, b) =>
          a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: "base" }) ||
          a.description.localeCompare(b.description, undefined, { sensitivity: "base" }),
      ),
  );
  const treeRows: ReportRow[] = hierarchy.map(
    ({ account, depth, hasChildren }) => {
      const balanceRow = balanceByCode.get(account.code);
      const base: ReportRow = balanceRow
        ? { ...balanceRow }
        : {
            __accountCode: account.code,
            Account: account.description,
            "Opening Debit": "",
            "Opening Credit": "",
            "Period Debit": "",
            "Period Credit": "",
            "Closing Debit": "",
            "Closing Credit": "",
            __isTrialBalanceFolder: 1,
          };
      return {
        ...base,
        __accountCode: account.code,
        __depth: depth,
        __hasChildren: hasChildren ? 1 : 0,
        __parentAccountCode: account.parentCode ?? "",
      };
    },
  );
  const trailingRows = rows.filter(
    (row) => !balanceByCode.has(String(row.__accountCode ?? "")),
  );
  return [...treeRows, ...trailingRows];
}

const TRIAL_BALANCE_TOTAL_COLUMNS = [
  "Opening Debit",
  "Opening Credit",
  "Period Debit",
  "Period Credit",
  "Closing Debit",
  "Closing Credit",
] as const;

function trialBalanceRowHasValues(row: ReportRow) {
  return TRIAL_BALANCE_TOTAL_COLUMNS.some(
    (column) => typeof row[column] === "number" && Number.isFinite(row[column]),
  );
}

function addTrialBalanceParentTotals(
  rows: ReportRow[],
  includeTotals: boolean,
): ReportRow[] {
  const treeRows = rows.filter((row) => typeof row.__depth === "number");
  const trailingRows = rows.filter((row) => typeof row.__depth !== "number");
  if (!includeTotals) {
    return [
      ...treeRows,
      ...trailingRows.filter(
        (row) => !(String(row.__accountCode ?? "") === "" && row.Account === "Total"),
      ),
    ];
  }
  const totalsByInsertIndex = new Map<number, ReportRow[]>();
  for (let rowIndex = treeRows.length - 1; rowIndex >= 0; rowIndex -= 1) {
    const row = treeRows[rowIndex];
    if (Number(row.__hasChildren) <= 0) continue;
    const depth = Number(row.__depth);
    let endIndex = rowIndex + 1;
    while (
      endIndex < treeRows.length &&
      Number(treeRows[endIndex].__depth) > depth
    ) {
      endIndex += 1;
    }
    const totalRow: ReportRow = {
      __accountCode: `__trial_balance_parent_total__:${String(row.__accountCode ?? rowIndex)}`,
      Account: `${String(row.Account ?? "")} Total`,
      __depth: depth,
      __hasChildren: 0,
      __parentAccountCode: String(row.__parentAccountCode ?? ""),
      __isTrialBalanceParentTotal: 1,
      __trialBalanceParentCode: String(row.__accountCode ?? ""),
    };
    for (const column of TRIAL_BALANCE_TOTAL_COLUMNS) {
      let total = 0;
      for (let index = rowIndex; index < endIndex; index += 1) {
        const value = treeRows[index][column];
        if (typeof value === "number" && Number.isFinite(value)) total += value;
      }
      totalRow[column] = total;
    }
    const insertRows = totalsByInsertIndex.get(endIndex) ?? [];
    insertRows.push(totalRow);
    totalsByInsertIndex.set(endIndex, insertRows);
  }
  const result: ReportRow[] = [];
  treeRows.forEach((row, index) => {
    result.push(row);
    const insertRows = totalsByInsertIndex.get(index + 1);
    if (insertRows) result.push(...insertRows);
  });
  result.push(...trailingRows);
  return result;
}
const MULTI_FILTER_SEP = "\u001f";

function parseMultiFilter(value: string): string[] {
  return value ? value.split(MULTI_FILTER_SEP).filter(Boolean) : [];
}

function joinMultiFilter(values: string[]): string {
  return values.filter(Boolean).join(MULTI_FILTER_SEP);
}

function resolveHierarchicalMultiSelect(
  previousValues: string[],
  nextValues: string[],
  accounts: Account[],
  availableCodes?: Set<string>,
): string[] {
  if (nextValues.length === 0) return [];
  const prevSet = new Set(previousValues);
  const nextSet = new Set(nextValues);
  const added = nextValues.find((value) => !prevSet.has(value));
  const removed = previousValues.find((value) => !nextSet.has(value));
  const result = new Set(nextValues);
  if (added) {
    for (const descendant of accountDescendantCodes(accounts, added)) {
      if (!availableCodes || availableCodes.has(descendant)) {
        result.add(descendant);
      }
    }
  }
  if (removed) {
    for (const descendant of accountDescendantCodes(accounts, removed)) {
      result.delete(descendant);
    }
    const parentByCode = new Map(accounts.map((account) => [account.code, account.parentCode]));
    let parent = parentByCode.get(removed) ?? null;
    while (parent) {
      result.delete(parent);
      parent = parentByCode.get(parent) ?? null;
    }
  }
  return [...result];
}

type AgingReportData = {
  ledgerRows: ReportRow[];
  agingRows: ReportRow[];
  summaryFigures: Array<{ label: string; value: string }>;
};

function buildAgingReportData(
  data: {
    challans: Challan[];
    accounts: Account[];
    cheques: Cheque[];
    vouchers: Voucher[];
  },
  asOfDate: string,
  partyFilter: string,
  selectedSalesChallans: string[],
  selectedPurchaseChallans: string[],
): AgingReportData {
  const { challans, accounts, cheques, vouchers } = data;
  const cutoff = asOfDate;
  const onOrAfterStart = (date: string) => !cutoff || date >= cutoff;
  const selectedPartyValues = parseMultiFilter(partyFilter);
  const selectedPartyCodes = new Set<string>();
  for (const code of selectedPartyValues) {
    for (const descendant of accountDescendantCodes(accounts, code)) {
      selectedPartyCodes.add(descendant);
    }
  }
  const partyCodeSet = new Set<string>();
  for (const code of selectedPartyCodes) partyCodeSet.add(code);
  for (const account of accounts) {
    if (account.openingBalance !== 0) partyCodeSet.add(account.code);
  }
  for (const challan of challans) {
    if (onOrAfterStart(challan.date)) partyCodeSet.add(challan.party);
  }
  for (const voucher of vouchers) {
    if (onOrAfterStart(voucher.date)) {
      for (const line of voucher.lines) {
        if (accounts.some((a) => a.code === line.accountCode)) {
          partyCodeSet.add(line.accountCode);
        }
      }
    }
  }
  const isClearedChequeEntry = (cheque: Cheque) =>
    cheque.status === "CLEARED" &&
    (cheque.direction === "PAYMENT" || cheque.direction === "RECEIPT") &&
    Boolean(cheque.clearedDate);
  for (const cheque of cheques) {
    const activityDate = isClearedChequeEntry(cheque) ? cheque.clearedDate : cheque.date;
    if (cheque.status !== "CLEARED" && onOrAfterStart(activityDate)) partyCodeSet.add(cheque.party);
    if (isClearedChequeEntry(cheque) && onOrAfterStart(cheque.clearedDate)) partyCodeSet.add(cheque.party);
  }
  const relevantParties = [...partyCodeSet]
    .filter((code) => {
      if (partyFilter) return selectedPartyCodes.has(code);
      const acct = accounts.find((a) => a.code === code);
      return Boolean(
        challans.some((c) => c.party === code && onOrAfterStart(c.date)) ||
        vouchers.some((voucher) => onOrAfterStart(voucher.date) && voucher.lines.some((line) => line.accountCode === code)) ||
        cheques.some((cheque) =>
          cheque.party === code &&
          (isClearedChequeEntry(cheque)
            ? onOrAfterStart(cheque.clearedDate)
            : cheque.status !== "CLEARED" && onOrAfterStart(cheque.date)),
        ) ||
        (acct && acct.openingBalance !== 0),
      );
    })
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const ledgerRows: ReportRow[] = [];
  const agingRows: ReportRow[] = [];
  const salesFilterSet = new Set(selectedSalesChallans);
  const purchaseFilterSet = new Set(selectedPurchaseChallans);
  const hasBillFilter = salesFilterSet.size > 0 || purchaseFilterSet.size > 0;

  let totalSales = 0;
  let totalReceipts = 0;
  let totalPurchases = 0;
  let totalPayments = 0;
  let totalUnclearedCheques = 0;

  const accountName = (code: string) =>
    accounts.find((a) => a.code === code)?.description ?? code;

  const chequeRefMatches = (cheque: Cheque, ref?: string) =>
    Boolean(ref) && (cheque.number === ref || (Boolean(cheque.checkNumber) && cheque.checkNumber === ref));
  const findCheque = (voucher: Voucher, lineChequeNumber?: string) =>
    cheques.find(
      (c) =>
        c.number === voucher.number ||
        chequeRefMatches(c, voucher.chequeNumber) ||
        chequeRefMatches(c, lineChequeNumber),
    );
  const voucherUsesCheque = (voucher: Voucher, cheque: Cheque) =>
    [voucher.chequeNumber, ...voucher.lines.map((line) => line.chequeNumber)].some((ref) =>
      chequeRefMatches(cheque, ref),
    );
  const chequeHasLinkedVoucher = (cheque: Cheque, partyCode: string) =>
    vouchers.some(
      (voucher) =>
        voucher.lines.some((line) => line.accountCode === partyCode) &&
        voucherUsesCheque(voucher, cheque),
    );
  const isUnclearChequeVoucherLine = (voucher: Voucher, line: Voucher["lines"][number]) => {
    if (voucher.paymentMethod !== "CHEQUE" && line.paymentMethod !== "CHEQUE") return false;
    const cheque = findCheque(voucher, line.chequeNumber);
    return Boolean(cheque && cheque.status !== "CLEARED");
  };

  const documentRefLabel = (label: string, reference: string) =>
    reference ? `${label} · ${reference}` : label;
  const billRefLabel = (challan: Challan) =>
    documentRefLabel(challan.type === "PURCHASE" ? "Purchase bill" : "Sale bill", challan.number);
  const chequeRefLabel = (cheque: Cheque) =>
    documentRefLabel(
      cheque.direction === "PAYMENT" ? "Cheque payment" : "Cheque receipt",
      cheque.number,
    );
  const voucherRefLabel = (
    voucher: Voucher,
    line: Voucher["lines"][number] | undefined,
    challan?: Challan,
  ) => {
    if (challan) return billRefLabel(challan);
    const paymentMethod =
      line?.paymentMethod ||
      voucher.paymentMethod ||
      (line?.chequeNumber || voucher.chequeNumber ? "CHEQUE" : "CASH");
    const isCheque = paymentMethod === "CHEQUE";
    if (voucher.type === "RECEIPT") {
      return documentRefLabel(isCheque ? "Cheque receipt" : "Cash receipt", voucher.number);
    }
    if (voucher.type === "PAYMENT") {
      return documentRefLabel(isCheque ? "Cheque payment" : "Cash payment", voucher.number);
    }
    if (voucher.type === "JOURNAL VOUCHER") {
      return documentRefLabel("Journal voucher", voucher.number);
    }
    return documentRefLabel("Voucher", voucher.number);
  };

  for (const partyCode of relevantParties) {
    const partyAcct = accounts.find((a) => a.code === partyCode);
    const opening =
      partyAcct && partyAcct.openingBalance
        ? (partyAcct.openingBalanceSide === "CREDIT" ? -1 : 1) * partyAcct.openingBalance
        : 0;
    const partyChallans = challans
      .filter((c) => c.party === partyCode && onOrAfterStart(c.date))
      .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number, undefined, { numeric: true }));

    // Build chronological voucher lines for this party
    const partyVouchers = vouchers
      .filter((v) => onOrAfterStart(v.date) && v.lines.some((l) => l.accountCode === partyCode))
      .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number, undefined, { numeric: true }));

    if (relevantParties.length > 1) {
      const headerLabel = `${accountName(partyCode)} (${partyCode})`;
      ledgerRows.push({
        __isAgingPartyHeader: 1,
        Date: headerLabel,
        Ref: "",
        Chq: "",
        "Chq Dt": "",
        Dr: "",
        Cr: "",
        Balance: "",
      });
      agingRows.push({
        __isAgingPartyHeader: 1,
        Date: headerLabel,
        Ref: "",
        Chq: "",
        "Chq Dt": "",
        Dr: "",
        Cr: "",
        Balance: "",
      });
    }

    const openingVouchers = cutoff ? vouchers.filter(
      (voucher) => voucher.date < cutoff && voucher.lines.some((line) => line.accountCode === partyCode),
    ) : [];
    const openingVoucherTotal = openingVouchers.reduce(
      (total, voucher) => total + voucher.lines
        .filter((line) => line.accountCode === partyCode && !isUnclearChequeVoucherLine(voucher, line))
        .reduce((lineTotal, line) => lineTotal + (line.debit || 0) - (line.credit || 0), 0),
      0,
    );
    const linkedChallanNumbers = new Set(
      openingVouchers.flatMap((voucher) => [voucher.sourceChallan, voucher.reference].filter(Boolean)),
    );
    const openingChallanTotal = cutoff ? challans
      .filter((challan) =>
        challan.party === partyCode && challan.date < cutoff &&
        !challan.voucherNumber && !linkedChallanNumbers.has(challan.number),
      )
      .reduce((total, challan) => total + (challan.type === "PURCHASE" ? -challan.total : challan.total), 0) : 0;
    const openingClearedChequeTotal = cutoff ? cheques
      .filter(
        (cheque) =>
          cheque.party === partyCode &&
          isClearedChequeEntry(cheque) &&
          cheque.clearedDate < cutoff &&
          !chequeHasLinkedVoucher(cheque, partyCode),
      )
      .reduce((total, cheque) => total + (cheque.direction === "PAYMENT" ? cheque.amount : -cheque.amount), 0) : 0;
    const agingOpening = opening + openingVoucherTotal + openingChallanTotal + openingClearedChequeTotal;
    let runningBalance = agingOpening;
    if (Math.abs(agingOpening) > 1e-8) {
      const openingRow: ReportRow = {
        __isAgingOpeningRow: 1,
        Date: "",
        Ref: "Opening balance",
        Chq: "",
        "Chq Dt": "",
        Dr: agingOpening > 0 ? agingOpening : "",
        Cr: agingOpening < 0 ? Math.abs(agingOpening) : "",
        Balance: agingOpening,
      };
      ledgerRows.push(openingRow);
      agingRows.push(openingRow);
    }

    type SettlementEntry = {
      voucher?: Voucher;
      date: string;
      ref: string;
      chq: string;
      chqDt: string;
      amount: number;
      remaining: number;
      explicitAllocations: Map<string, number>;
    };

    const receiptEntries: SettlementEntry[] = [];
    const paymentEntries: SettlementEntry[] = [];
    const unclearChequeEntries: Array<{ date: string; ref: string; chq: string; chqDt: string; amount: number; direction: "PAYMENT" | "RECEIPT" }> = [];
    const listedUnclearCheques = new Set<string>();
    const otherEntries: Array<{
      date: string;
      ref: string;
      chq: string;
      chqDt: string;
      dr: number;
      cr: number;
    }> = [];

    for (const voucher of partyVouchers) {
      const challan = partyChallans.find(
        (c) =>
          c.voucherNumber === voucher.number ||
          voucher.sourceChallan === c.number ||
          voucher.reference === c.number,
      );
      for (const line of voucher.lines) {
        if (line.accountCode !== partyCode) continue;
        const dr = line.debit || 0;
        const cr = line.credit || 0;
        runningBalance += dr - cr;
        const cheque = findCheque(voucher, line.chequeNumber);
        const chq = cheque?.checkNumber || line.chequeNumber || voucher.chequeNumber || "";
        const chqDt = cheque?.date ?? "";
        const ref = voucherRefLabel(voucher, line, challan);
        const isUnclearCheque = isUnclearChequeVoucherLine(voucher, line);

        ledgerRows.push({
          Date: voucher.date,
          Ref: ref,
          Chq: chq,
          "Chq Dt": chqDt,
          Dr: dr || "",
          Cr: cr || "",
          Balance: runningBalance,
        });

        if (isUnclearCheque) {
          if (cheque) listedUnclearCheques.add(cheque.number);
          unclearChequeEntries.push({
            date: voucher.date,
            ref,
            chq,
            chqDt,
            amount: cheque?.amount ?? Math.max(dr, cr),
            direction: voucher.type === "PAYMENT" ? "PAYMENT" : "RECEIPT",
          });
        }

        if (!isUnclearCheque && !challan && voucher.type === "RECEIPT" && cr > 0) {
          const explicit = new Map<string, number>();
          for (const alloc of voucher.allocations ?? []) {
            if (alloc.allocatedAmount > 0) {
              explicit.set(alloc.challanNumber, (explicit.get(alloc.challanNumber) ?? 0) + alloc.allocatedAmount);
            }
          }
          receiptEntries.push({
            voucher,
            date: voucher.date,
            ref,
            chq,
            chqDt,
            amount: cr,
            remaining: cr,
            explicitAllocations: explicit,
          });
          totalReceipts += cr;
        } else if (!isUnclearCheque && !challan && voucher.type === "PAYMENT" && dr > 0) {
          const explicit = new Map<string, number>();
          for (const alloc of voucher.allocations ?? []) {
            if (alloc.allocatedAmount > 0) {
              explicit.set(alloc.challanNumber, (explicit.get(alloc.challanNumber) ?? 0) + alloc.allocatedAmount);
            }
          }
          paymentEntries.push({
            voucher,
            date: voucher.date,
            ref,
            chq,
            chqDt,
            amount: dr,
            remaining: dr,
            explicitAllocations: explicit,
          });
          totalPayments += dr;
        } else if (!isUnclearCheque && !challan) {
          otherEntries.push({ date: voucher.date, ref, chq, chqDt, dr, cr });
        }
      }
    }

    for (const cheque of cheques) {
      if (cheque.party !== partyCode || cheque.status === "CLEARED" || !onOrAfterStart(cheque.date)) continue;
      if (listedUnclearCheques.has(cheque.number)) continue;
      unclearChequeEntries.push({
        date: cheque.date,
        ref: chequeRefLabel(cheque),
        chq: cheque.checkNumber,
        chqDt: cheque.date,
        amount: cheque.amount,
        direction: cheque.direction === "PAYMENT" ? "PAYMENT" : "RECEIPT",
      });
    }

    for (const cheque of cheques) {
      if (
        cheque.party !== partyCode ||
        !isClearedChequeEntry(cheque) ||
        !onOrAfterStart(cheque.clearedDate) ||
        chequeHasLinkedVoucher(cheque, partyCode)
      ) continue;
      const entry: SettlementEntry = {
        date: cheque.clearedDate,
        ref: chequeRefLabel(cheque),
        chq: cheque.checkNumber || cheque.number,
        chqDt: cheque.clearedDate,
        amount: cheque.amount,
        remaining: cheque.amount,
        explicitAllocations: new Map(),
      };
      if (cheque.direction === "RECEIPT") {
        receiptEntries.push(entry);
        totalReceipts += cheque.amount;
      } else {
        paymentEntries.push(entry);
        totalPayments += cheque.amount;
      }
    }

    // Build Aging allocations for Sales bills vs Receipts, and Purchase bills vs Payments
    type BillBucket = {
      challan: Challan;
      remaining: number;
      settlements: Array<{
        date: string;
        ref: string;
        chq: string;
        chqDt: string;
        amount: number;
        balanceAfter: number;
      }>;
    };

    const saleBuckets: BillBucket[] = partyChallans
      .filter((c) => c.type === "SALE")
      .map((challan) => {
        totalSales += challan.total;
        return { challan, remaining: challan.total, settlements: [] };
      });
    const purchaseBuckets: BillBucket[] = partyChallans
      .filter((c) => c.type === "PURCHASE")
      .map((challan) => {
        totalPurchases += challan.total;
        return { challan, remaining: challan.total, settlements: [] };
      });

    const allocateSettlements = (buckets: BillBucket[], entries: SettlementEntry[]) => {
      // 1. Honor explicit allocations first
      for (const entry of entries) {
        for (const bucket of buckets) {
          if (entry.remaining <= 0 || bucket.remaining <= 0) continue;
          const explicit = entry.explicitAllocations.get(bucket.challan.number) ?? 0;
          if (explicit <= 0) continue;
          const applied = Math.min(explicit, entry.remaining, bucket.remaining);
          if (applied > 0) {
            bucket.remaining -= applied;
            entry.remaining -= applied;
            bucket.settlements.push({
              date: entry.date,
              ref: entry.ref,
              chq: entry.chq,
              chqDt: entry.chqDt,
              amount: applied,
              balanceAfter: bucket.remaining,
            });
          }
        }
      }
      // 2. FIFO allocation for any remaining settlement amount
      for (const entry of entries) {
        for (const bucket of buckets) {
          if (entry.remaining <= 0) break;
          if (bucket.remaining <= 0) continue;
          const applied = Math.min(entry.remaining, bucket.remaining);
          if (applied > 0) {
            bucket.remaining -= applied;
            entry.remaining -= applied;
            bucket.settlements.push({
              date: entry.date,
              ref: entry.ref,
              chq: entry.chq,
              chqDt: entry.chqDt,
              amount: applied,
              balanceAfter: bucket.remaining,
            });
          }
        }
      }
    };

    allocateSettlements(saleBuckets, receiptEntries);
    allocateSettlements(purchaseBuckets, paymentEntries);

    const visibleSaleBuckets = hasBillFilter
      ? saleBuckets.filter((b) => salesFilterSet.has(b.challan.number))
      : saleBuckets;
    const visiblePurchaseBuckets = hasBillFilter
      ? purchaseBuckets.filter((b) => purchaseFilterSet.has(b.challan.number))
      : purchaseBuckets;

    let agingRunningNet = agingOpening;
    for (const bucket of visibleSaleBuckets) {
      agingRunningNet += bucket.challan.total;
      agingRows.push({
        __isAgingBillRow: 1,
        Date: bucket.challan.date,
        Ref: billRefLabel(bucket.challan),
        Chq: "",
        "Chq Dt": "",
        Dr: bucket.challan.total,
        Cr: "",
        Balance: agingRunningNet,
      });
      for (const settlement of bucket.settlements) {
        agingRunningNet -= settlement.amount;
        agingRows.push({
          __isAgingSettlementRow: 1,
          __isCashReceipt: 1,
          __isSettled: settlement.balanceAfter === 0 ? 1 : 0,
          Date: settlement.date,
          Ref: settlement.ref,
          Chq: settlement.chq,
          "Chq Dt": settlement.chqDt,
          Dr: "",
          Cr: settlement.amount,
          Balance: agingRunningNet,
        });
      }
    }

    for (const bucket of visiblePurchaseBuckets) {
      const isMixedUnallocatedPurchase =
        visibleSaleBuckets.length > 0 && bucket.settlements.length === 0;
      if (isMixedUnallocatedPurchase) {
        agingRunningNet -= bucket.challan.total;
        agingRows.push({
          __isAgingBillRow: 1,
          Date: bucket.challan.date,
          Ref: billRefLabel(bucket.challan),
          Chq: "",
          "Chq Dt": "",
          Dr: "",
          Cr: bucket.challan.total,
          Balance: agingRunningNet,
        });
      } else {
        agingRows.push({
          __isAgingBillRow: 1,
          Date: bucket.challan.date,
          Ref: billRefLabel(bucket.challan),
          Chq: "",
          "Chq Dt": "",
          Dr: "",
          Cr: bucket.challan.total,
          Balance: agingRunningNet,
        });
        for (const settlement of bucket.settlements) {
          agingRows.push({
            __isAgingSettlementRow: 1,
            __isSettled: settlement.balanceAfter === 0 ? 1 : 0,
            Date: settlement.date,
            Ref: settlement.ref,
            Chq: settlement.chq,
            "Chq Dt": settlement.chqDt,
            Dr: settlement.amount,
            Cr: "",
            Balance: agingRunningNet,
          });
        }
      }
    }

    if (!hasBillFilter) {
      for (const entry of receiptEntries) {
        if (entry.remaining > 0) {
          agingRunningNet -= entry.remaining;
          agingRows.push({
            __isCashReceipt: 1,
            Date: entry.date,
            Ref: entry.ref,
            Chq: entry.chq,
            "Chq Dt": entry.chqDt,
            Dr: "",
            Cr: entry.remaining,
            Balance: agingRunningNet,
          });
        }
      }
      for (const entry of paymentEntries) {
        if (entry.remaining > 0) {
          agingRunningNet += entry.remaining;
          agingRows.push({
            Date: entry.date,
            Ref: entry.ref,
            Chq: entry.chq,
            "Chq Dt": entry.chqDt,
            Dr: entry.remaining,
            Cr: "",
            Balance: agingRunningNet,
          });
        }
      }
      for (const entry of otherEntries) {
        agingRunningNet += entry.dr - entry.cr;
        agingRows.push({
          Date: entry.date,
          Ref: entry.ref,
          Chq: entry.chq,
          "Chq Dt": entry.chqDt,
          Dr: entry.dr || "",
          Cr: entry.cr || "",
          Balance: agingRunningNet,
        });
      }
    }

    for (const entry of unclearChequeEntries) {
      totalUnclearedCheques += entry.amount;
    }
  }

  const summaryFigures = [
    { label: "Total Sales", value: money(totalSales) },
    { label: "Total Receipts", value: money(totalReceipts) },
    { label: "Total Purchases", value: money(totalPurchases) },
    { label: "Total Payments", value: money(totalPayments) },
    { label: "Net Balance", value: money((totalSales - totalPayments) - (totalReceipts - totalPurchases)) },
    { label: "Uncleared Cheques", value: money(totalUnclearedCheques) },
  ];

  return { ledgerRows, agingRows, summaryFigures };
}

const REPORT_COLUMNS: Record<string, string[]> = {
  "Purchase Challan Profitability": ["Sale Bill #", "Party", "Item Code", "Description", "Qty", "Cost Price", "Sale Price", "Amount", "Balance Qty", "Balance Amount"],
  "Yearly Report": ["Month", "Total", "Monthly"],
  "Aging Report": ["Date", "Ref", "Chq", "Chq Dt", "Dr", "Cr", "Balance"],
  "Account Activity Summary": [
    "A/C Code",
    "Description",
    "Balance",
    "Last Payment Date",
    "Last Payment Amount",
    "Last Sale/Purchase Ref #",
    "Last Sale/Purchase Date",
    "Last Sale/Purchase Amount",
  ],
  Transit: ["Date", "Document No.", "Item", "Location", "Quantity", "Movement"],
  "Company Profitability Report": [
    "Date",
    "Purchase",
    "Sale",
    "Sales less purchases",
  ],
  "Item Profitability Report": [
    "Item",
    "Purchase",
    "Sale",
    "Sales less purchases",
  ],
  "Trial Balance": [
    "Account",
    "Opening Debit",
    "Opening Credit",
    "Period Debit",
    "Period Credit",
    "Closing Debit",
    "Closing Credit",
  ],
  "General Ledger": [
    "Date",
    "Voucher",
    "Account",
    "Description",
    "Debit",
    "Credit",
    "Balance",
  ],
  "Balance Sheet": ["Account", "Description", "Type", "Amount"],
  "Profit & Loss": ["Account", "Description", "Type", "Amount"],
  "Stock Ledger": [
    "Date",
    "Document No.",
    "Item",
    "Location",
    "Unit",
    "Quantity In",
    "Quantity Out",
    "Final Quantity",
  ],
  "Stock Summary": ["Item", "Location", "Quantity on hand"],
  "Party Ledger": [
    "Date",
    "Document No.",
    "Description",
    "Cheque number",
    "Cheque date",
    "Debit",
    "Credit",
    "Balance",
  ],
  "Parchi Statement": ["Date", "Description", "S/P #", "Amount", "Cheque #", "Cheque date"],
  "Purchase Register": [
    "Date",
    "Document No.",
    "Party",
    "Location",
    "Lines",
    "Total",
  ],
  "Sales Register": ["Date", "Document No.", "Party", "Location", "Lines", "Total"],
  Receivables: ["Account", "Party", "Balance"],
  Payables: ["Account", "Party", "Balance"],
  "Cash Book": [
    "Date",
    "Voucher",
    "Account",
    "Particulars",
    "Receipt",
    "Payment",
    "Balance",
  ],
  "Bank Book": [
    "Date",
    "Voucher",
    "Account",
    "Particulars",
    "Receipt",
    "Payment",
    "Balance",
  ],
  Ledger: [
    "Date",
    "Voucher",
    "Account",
    "Description",
    "Debit",
    "Credit",
    "Balance",
  ],
  "Purchase Report Date Wise": [
    "Date",
    "Document No.",
    "Party",
    "Item",
    "Quantity",
    "Amount",
  ],
  "Trial Balance Date Wise": [
    "Date",
    "Voucher",
    "Account",
    "Description",
    "Debit",
    "Credit",
    "Balance",
  ],
  "Stock Ledger Date Wise": [
    "Date",
    "Item",
    "Location",
    "Quantity In",
    "Quantity Out",
    "Final Quantity",
  ],
  "Stock Ledger Item Wise": [
    "Item Code",
    "Description",
    "Type",
    "Document No.",
    "Balance Qty",
    "Cost Price",
    "Rate List",
    "Discount %",
    "Amount",
  ],
  "Party Wise Item Detail": ["Party", "Brand", "Category", "Item", "Type", "Ref #", "Date", "Quantity", "Rate list", "Discount %", "Amount"],
  "Sales Profitability Report": ["Date", "Ref #", "Purchase amount", "Sale amount", "Profit", "Profit %"],
  "Stock Valuation Summary": ["Brand", "Category", "Item", "Rate list", "Location", "Quantity", "Cost", "Amount", "Discount %"],
  "Post Dated Cheques": ["Number", "Date", "Party", "Bank", "Amount", "Status"],
  "Returned Cheques": ["Number", "Date", "Party", "Bank", "Amount", "Status"],
  "Item Ledger": [
    "Date",
    "Document No.",
    "Item",
    "Location",
    "Quantity In",
    "Quantity Out",
    "Final Quantity",
  ],
  "Party Item Detail": [
    "Party",
    "Item",
    "Date",
    "Document No.",
    "Quantity",
    "Rate",
    "Amount",
  ],
  "PC Profit Report": [
    "Date · Party",
    "Purchase",
    "Sale",
    "Sales less purchases",
  ],
  "OS Cheques": [
    "Number",
    "Date",
    "Party",
    "Bank",
    "Amount",
    "Status",
    "Days outstanding",
  ],
  "Party Activity Report": [
    "Date",
    "Party",
    "Activity",
    "Reference",
    "Reference date",
    "Debit",
    "Credit",
    "Balance",
  ],
};

const ACCOUNT_ACTIVITY_HEADER_GROUPS = [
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

export function ReportsPage({
  reportName,
  onSelectReport,
  challans,
  items,
  accounts,
  movements,
  locations,
  pendingGoods,
  cheques,
  vouchers,
  company,
  logo,
  onOpenRecord,
  canOpenItems,
  canOpenAccounts,
  onInspectRecord,
  onExit,
}: {
  reportName: string;
  onSelectReport?: (name: string) => void;
  challans: Challan[];
  items: Item[];
  accounts: Account[];
  movements: StockMovement[];
  locations: string[];
  pendingGoods: PendingGood[];
  cheques: Cheque[];
  vouchers: Voucher[];
  company: CompanyProfile | null;
  logo: string | null;
  onOpenRecord: (page: ReportDestination, code: string) => void;
  canOpenItems: boolean;
  canOpenAccounts: boolean;
  onInspectRecord?: (target: InspectRecordTarget) => void;
  onExit: () => void;
}) {
  const inspectChallanMap = new Map(challans.map((row) => [row.number, row]));
  const inspectVoucherMap = new Map(vouchers.map((row) => [row.number, row]));
  const inspectChequeMap = new Map(cheques.map((row) => [row.number, row]));
  const inspectChequeByCheckNo = new Map(
    cheques
      .filter((row) => row.checkNumber.trim())
      .map((row) => [row.checkNumber.trim(), row]),
  );
  const inspectAccountMap = new Map(accounts.map((row) => [row.code, row]));
  const inspectAccountByName = new Map(
    accounts.map((row) => [row.description.trim().toLowerCase(), row]),
  );
  const inspectItemMap = new Map(items.map((row) => [row.code, row]));
  const inspectItemByName = new Map(
    items.map((row) => [row.description.trim().toLowerCase(), row]),
  );

  const resolveReportCellTarget = (
    column: string,
    value: unknown,
    row?: ReportRow,
  ): InspectRecordTarget | null => {
    if (typeof value !== "string") return null;
    const raw = value.trim();
    if (
      !raw ||
      raw === "—" ||
      raw === "Total" ||
      row?.__isTotalRow ||
      row?.__isTrialBalanceParentTotal ||
      row?.__isPartyTypeTotal ||
      row?.__isRunningBalanceRow ||
      row?.__isAgingOpeningRow
    ) {
      return null;
    }
    const col = column.trim().toLowerCase();

    if (
      col === "bill #" ||
      col === "sale bill #" ||
      col === "s/p #" ||
      col === "challan" ||
      col === "challan #" ||
      col === "challan no" ||
      col === "document" ||
      col === "document no." ||
      col === "document no" ||
      col === "voucher" ||
      col === "voucher #" ||
      col === "voucher no" ||
      col === "reference" ||
      col === "ref" ||
      col === "ref #" ||
      col === "last sale/purchase ref #" ||
      col === "doc #"
    ) {
      if (inspectChallanMap.has(raw)) return { kind: "challan", number: raw };
      if (inspectVoucherMap.has(raw)) return { kind: "voucher", number: raw };
      if (inspectChequeMap.has(raw)) return { kind: "cheque", number: raw };
    }

    if (
      col === "number" ||
      col === "chq" ||
      col === "cheque" ||
      col === "cheque #" ||
      col === "cheque id" ||
      col === "cheque no" ||
      col === "cheque number"
    ) {
      const byId = inspectChequeMap.get(raw);
      if (byId) return { kind: "cheque", number: byId.number };
      const byCheck = inspectChequeByCheckNo.get(raw);
      if (byCheck) return { kind: "cheque", number: byCheck.number };
    }

    if (
      col === "account" ||
      col === "a/c code" ||
      col === "party" ||
      col === "party name" ||
      col === "bank" ||
      col === "account name" ||
      ((isAccountActivityReport || reportName === "Parchi Statement") && col === "description")
    ) {
      if (!canOpenAccounts) return null;
      const rowAccountCode =
        row && typeof row["A/C Code"] === "string"
          ? inspectAccountMap.get(row["A/C Code"].trim())
          : undefined;
      const byCode = inspectAccountMap.get(raw);
      const parenMatch = /\(([^)]+)\)$/.exec(raw);
      const byParen = parenMatch ? inspectAccountMap.get(parenMatch[1]) : undefined;
      const account =
        (isAccountActivityReport && col === "description" ? rowAccountCode : undefined) ??
        byCode ??
        byParen ??
        inspectAccountByName.get(raw.toLowerCase());
      if (!account) return null;
      return { kind: "account", code: account.code };
    }

    if (
      col === "item" ||
      col === "item code" ||
      col === "code" ||
      ((isStockLedgerReport || isPurchaseChallanProfitability) && col === "description")
    ) {
      if (!canOpenItems) return null;
      const rowCodeItem =
        row && typeof row["Item Code"] === "string"
          ? inspectItemMap.get(row["Item Code"].trim())
          : row && typeof row.__itemCode === "string"
            ? inspectItemMap.get(row.__itemCode.trim())
            : undefined;
      const byCode = inspectItemMap.get(raw);
      const parenMatch = /\(([^)]+)\)$/.exec(raw);
      const byParen = parenMatch ? inspectItemMap.get(parenMatch[1]) : undefined;
      const byName = inspectItemByName.get(raw.toLowerCase());
      const item = rowCodeItem ?? byCode ?? byParen ?? byName;
      if (!item) return null;
      return { kind: "item", code: item.code };
    }

    return null;
  };

  const renderInspectLink = (
    label: string,
    target: InspectRecordTarget,
    extraClassName = "",
  ) => (
    <button
      type="button"
      className={`inline cursor-pointer text-left text-inherit underline decoration-dotted decoration-foreground/50 underline-offset-4 hover:decoration-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${extraClassName}`}
      onClick={(event) => {
        event.stopPropagation();
        if (onInspectRecord) {
          onInspectRecord(target);
        } else if (target.kind === "account") {
          onOpenRecord("accounts", target.code);
        } else if (target.kind === "item") {
          onOpenRecord("items", target.code);
        }
      }}
    >
      {label}
    </button>
  );
  const isYearlyReport = reportName === "Yearly Report";
  const [filterDialogOpen, setFilterDialogOpen] = useState(!isYearlyReport);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [filter, setFilter] = useState("");
  const [partyFilter, setPartyFilter] = useState("");
  const [accountFilter, setAccountFilter] = useState("");
  const [itemFilter, setItemFilter] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [brandFilter, setBrandFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [challanFilter, setChallanFilter] = useState("");
  const [salesChallansFilter, setSalesChallansFilter] = useState<string[]>([]);
  const [purchaseChallansFilter, setPurchaseChallansFilter] = useState<string[]>([]);
  const [appliedSalesChallans, setAppliedSalesChallans] = useState<string[]>([]);
  const [appliedPurchaseChallans, setAppliedPurchaseChallans] = useState<string[]>([]);
  const [collapsedTrialAccounts, setCollapsedTrialAccounts] = useState<Set<string>>(
    () => new Set(),
  );
  const [itemAttributes, setItemAttributes] = useState<ItemAttributes>({
    brands: [],
    categories: [],
  });
  useEffect(() => {
    let active = true;
    void officeBridge.items
      .attributes()
      .then((attributes) => {
        if (active) setItemAttributes(attributes);
      })
      .catch(() => {
        if (active) setItemAttributes({ brands: [], categories: [] });
      });
    return () => {
      active = false;
    };
  }, []);
  const [appliedCriteria, setAppliedCriteria] = useState<ReportCriteria | null>(
    () =>
      isYearlyReport
        ? yearlyReportCriteria(
            reportMonthFromValue(karachiToday()) || karachiToday().slice(0, 7),
          )
        : null,
  );
  const [appliedChallanNumber, setAppliedChallanNumber] = useState("");
  const [nativeReport, setNativeReport] = useState<{ key: string; result: OfficeReportResult } | null>(null);
  const nativeReportKey = JSON.stringify([reportName, appliedCriteria]);
  useEffect(() => {
    const hasMulti = appliedCriteria
      ? [
          appliedCriteria.party,
          appliedCriteria.account,
          appliedCriteria.item,
          appliedCriteria.location,
          appliedCriteria.brand,
          appliedCriteria.category,
        ].some((val) => val.includes(MULTI_FILTER_SEP))
      : false;
    if (!appliedCriteria || reportName === "Purchase Challan Profitability" || reportName === "Aging Report" || hasMulti || !("__TAURI_INTERNALS__" in window)) {
      setNativeReport(null);
      return;
    }
    let active = true;
    void officeBridge.reports.run(reportName, appliedCriteria).then((result) => {
      if (active) setNativeReport({ key: JSON.stringify([reportName, appliedCriteria]), result });
    }).catch(() => {
      if (active) setNativeReport(null);
    });
    return () => { active = false; };
  }, [reportName, appliedCriteria]);
  const yearlySelectedMonth = isYearlyReport
    ? reportMonthFromValue(appliedCriteria?.from) ||
      reportMonthFromValue(appliedCriteria?.to) ||
      reportMonthFromValue(karachiToday())
    : "";
  const yearlyYearOptions = useMemo(() => {
    if (!isYearlyReport) return [];
    const years = new Set<number>();
    const currentYear = Number(reportMonthFromValue(karachiToday())?.slice(0, 4));
    if (currentYear) years.add(currentYear);
    const selectedYear = Number(yearlySelectedMonth.slice(0, 4));
    if (selectedYear) years.add(selectedYear);
    for (const value of [
      ...vouchers.map((voucher) => voucher.date),
      ...challans.map((challan) => challan.date),
      ...movements.map((movement) => movement.date),
      ...cheques.flatMap((cheque) => [cheque.date, cheque.clearedDate]),
    ]) {
      const year = Number(String(value ?? "").slice(0, 4));
      if (year >= 1900 && year <= 9999) years.add(year);
    }
    return [...years].sort((a, b) => b - a).map((year) => ({ value: String(year), label: String(year) }));
  }, [isYearlyReport, yearlySelectedMonth, vouchers, challans, movements, cheques]);
  const yearlySelectedYear = yearlySelectedMonth.slice(0, 4);
  const yearlySelectedMonthNumber = yearlySelectedMonth.slice(5, 7);
  const changeYearlySelection = (month: string, year: string) => {
    const monthKey = `${year}-${month}`;
    if (!reportMonthFromValue(monthKey)) return;
    const criteria = yearlyReportCriteria(monthKey);
    setAppliedCriteria(criteria);
    setFrom(criteria.from);
    setTo(criteria.to);
  };
  const stockReportLines = [
    ...challans.flatMap((challan) =>
      challan.lines.map((line) => ({
        itemCode: line.itemCode,
        brand: line.brand.trim(),
        category: line.category.trim(),
      })),
    ),
    ...movements.map((movement) => ({
      itemCode: movement.itemCode,
      brand: (movement.brand ?? "").trim(),
      category: (movement.category ?? "").trim(),
    })),
    ...items.flatMap((item) => {
      const itemBrands = (item.brands ?? []).map((b) => b.trim()).filter(Boolean);
      const itemCategories = (item.categories ?? []).map((c) => c.trim()).filter(Boolean);
      const brandsList = itemBrands.length ? itemBrands : [""];
      const categoriesList = itemCategories.length ? itemCategories : [""];
      return brandsList.flatMap((brand) =>
        categoriesList.map((category) => ({
          itemCode: item.code,
          brand,
          category,
        })),
      );
    }),
  ];
  const stockReportBrands = [
    ...new Set([
      ...itemAttributes.brands.map((brand) => brand.trim()),
      ...stockReportLines.map((line) => line.brand),
    ].filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b));
  const draftBrandSet = new Set(parseMultiFilter(brandFilter));
  const draftCategorySet = new Set(parseMultiFilter(categoryFilter));
  const stockReportCategories = [
    ...new Set([
      ...(draftBrandSet.size === 0 ? itemAttributes.categories.map((category) => category.trim()) : []),
      ...stockReportLines
        .filter((line) => draftBrandSet.size === 0 || draftBrandSet.has(line.brand))
        .map((line) => line.category),
    ].filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b));
  const stockReportItemCodes = new Set(
    stockReportLines
      .filter((line) =>
        (draftBrandSet.size === 0 || draftBrandSet.has(line.brand)) &&
        (draftCategorySet.size === 0 || draftCategorySet.has(line.category)),
      )
      .map((line) => line.itemCode),
  );
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [printVariant, setPrintVariant] = useState<"standard" | "quantity-only">("standard");
  const [pdfExporting, setPdfExporting] = useState(false);
  const isAsOfReport = AS_OF_REPORTS.includes(reportName);
  const isChallanRegister = reportName === "Party Wise Item Detail";
  const isPurchaseChallanProfitability = reportName === "Purchase Challan Profitability";
  const isAgingReport = reportName === "Aging Report";
  const isSalesProfitReport = reportName === "Sales Profitability Report";
  const isAccountActivityReport = reportName === "Account Activity Summary";
  const isStockLedgerReport =
    reportName === "Stock Ledger" || reportName === "Stock Ledger Item Wise" || reportName === "Stock Valuation Summary";
  const showStockLedgerPartyRate = reportName === "Stock Ledger";
  const usesLedgerSummaryStyle =
    isStockLedgerReport ||
    reportName === "Party Ledger" ||
    reportName === "Trial Balance" ||
    isChallanRegister ||
    isSalesProfitReport ||
    isPurchaseChallanProfitability ||
    isAgingReport ||
    isAccountActivityReport ||
    isYearlyReport;
  // Every report preview uses the compact table style so wide ledgers stay readable.
  const compactReportTable = Boolean(appliedCriteria);
  const fromDate = appliedCriteria?.from ?? "";
  const toDate = isAsOfReport
    ? appliedCriteria?.to || karachiToday()
    : appliedCriteria?.to ?? "";
  const invalidDateRange = Boolean(!isAsOfReport && from && to && from > to);
  const fallbackRows = useMemo(
    () =>
      !appliedCriteria
        ? []
        : buildReport(
            reportName,
            { challans, items, accounts, movements, pendingGoods, cheques, vouchers },
            fromDate,
            toDate,
            appliedCriteria.filter,
            appliedCriteria.party,
            appliedCriteria.account,
            appliedCriteria.item,
            appliedCriteria.location,
            appliedCriteria.brand,
            appliedCriteria.category,
            isPurchaseChallanProfitability ? appliedChallanNumber : "",
          ),
    [
      reportName,
      challans,
      items,
      accounts,
      movements,
      pendingGoods,
      cheques,
      vouchers,
      fromDate,
      toDate,
      appliedCriteria,
      appliedChallanNumber,
      invalidDateRange,
    ],
  );
  const agingReportData = useMemo(
    () =>
      isAgingReport && appliedCriteria
        ? buildAgingReportData(
            { challans, accounts, cheques, vouchers },
            appliedCriteria.to,
            appliedCriteria.party,
            appliedSalesChallans,
            appliedPurchaseChallans,
          )
        : null,
    [isAgingReport, appliedCriteria, challans, accounts, cheques, vouchers, toDate, appliedSalesChallans, appliedPurchaseChallans],
  );
  const rows: ReportRow[] = agingReportData
    ? agingReportData.agingRows
    : nativeReport?.key === nativeReportKey
      ? nativeReport.result.rows.map((row) => {
          const normalized = Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value ?? ""]));
          if (reportName === "Stock Ledger") {
            const item = items.find((entry) =>
              entry.code === String(normalized.__itemCode ?? "") ||
              entry.description === String(normalized.Item ?? ""),
            );
            normalized.Unit = item?.unit ?? "";
          }
          return normalized;
        })
      : fallbackRows;
  useEffect(() => {
    setCollapsedTrialAccounts(new Set());
  }, [appliedCriteria, reportName]);
  const accountFilterOptions = useMemo(() => {
    const orderedAccounts = [...accounts].sort(
      (a, b) =>
        a.code.localeCompare(b.code, undefined, {
          numeric: true,
          sensitivity: "base",
        }) ||
        a.description.localeCompare(b.description, undefined, {
          sensitivity: "base",
        }),
    );
    return buildAccountHierarchy(orderedAccounts).map(
      ({ account, depth }) => ({
        value: account.code,
        label: `${account.description} — ${account.code}`,
        depth,
      }),
    );
  }, [accounts]);
  const partyFilterOptions = useMemo(() => {
    const filteredAccounts =
      reportName === "Party Ledger" || reportName === "Aging Report"
        ? accounts
        : accounts.filter(
            (account) =>
              partyCodesForFilter(accounts, account) ||
              challans.some((challan) => challan.party === account.code) ||
              cheques.some((cheque) => cheque.party === account.code),
          );
    const orderedAccounts = [...filteredAccounts].sort(
      (a, b) =>
        a.code.localeCompare(b.code, undefined, {
          numeric: true,
          sensitivity: "base",
        }) ||
        a.description.localeCompare(b.description, undefined, {
          sensitivity: "base",
        }),
    );
    return buildAccountHierarchy(orderedAccounts).map(({ account, depth }) => ({
      value: account.code,
      label: `${account.description} — ${account.code}`,
      depth,
    }));
  }, [accounts, challans, cheques, reportName]);
  const trialBalanceTreeRows = useMemo(
    () =>
      reportName === "Trial Balance"
        ? buildTrialBalanceTreeRows(accounts, rows)
        : null,
    [reportName, accounts, rows],
  );
  // When one account branch is selected, the summary section carries the final
  // totals so the table does not repeat a total row.
  const showTrialBalanceTableTotals = !appliedCriteria?.account;
  const trialBalanceDisplayTreeRows = useMemo(
    () =>
      trialBalanceTreeRows
        ? addTrialBalanceParentTotals(
            trialBalanceTreeRows,
            showTrialBalanceTableTotals,
          )
        : null,
    [trialBalanceTreeRows, showTrialBalanceTableTotals],
  );
  const trialBalanceScreenRows = useMemo(() => {
    if (!trialBalanceDisplayTreeRows) return null;
    const hidden = new Set<string>();
    const visible: ReportRow[] = [];
    for (const row of trialBalanceDisplayTreeRows) {
      if (typeof row.__depth !== "number") {
        visible.push(row);
        continue;
      }
      const parentCode = String(row.__parentAccountCode ?? "");
      if (parentCode && hidden.has(parentCode)) {
        hidden.add(String(row.__accountCode));
        continue;
      }
      visible.push(row);
      if (
        Number(row.__hasChildren) > 0 &&
        collapsedTrialAccounts.has(String(row.__accountCode))
      ) {
        hidden.add(String(row.__accountCode));
      }
    }
    return visible;
  }, [trialBalanceDisplayTreeRows, collapsedTrialAccounts]);
  const columns = (isSalesProfitReport || isPurchaseChallanProfitability || isYearlyReport
    ? [...REPORT_COLUMNS[reportName]]
    : nativeReport?.key === nativeReportKey
    ? [...nativeReport.result.columns]
    : rows.length
    ? (() => {
        const seen = new Set<string>();
        for (const row of rows)
          for (const column of Object.keys(row))
            if (!column.startsWith("__")) seen.add(column);
        return [...seen];
    })()
    : (REPORT_COLUMNS[reportName] ?? ["Result"])).filter((column) =>
      !(reportName === "Stock Ledger" && column === "Item" && rows.length > 0 &&
        rows.every((row) => row.Item === rows[0].Item)) &&
      !(reportName === "Stock Ledger" && appliedCriteria?.location && column === "Location") &&
      !(reportName === "Stock Ledger" && rows.length > 0 && rows.every((row) => String(row.Unit ?? "").trim() && String(row.Unit ?? "").trim() === String(rows[0].Unit ?? "").trim()) && column === "Unit") &&
      !(reportName === "Stock Ledger Item Wise" && column === "Item Code") &&
      !(reportName === "Stock Ledger Item Wise" && column === "Rate List" && appliedCriteria?.item) &&
      !(reportName === "Stock Ledger Item Wise" && appliedCriteria?.item && column === "Description") &&
      !(reportName === "Party Wise Item Detail" && appliedCriteria?.brand && column === "Brand") &&
      !(reportName === "Party Wise Item Detail" && appliedCriteria?.category && column === "Category") &&
      !(reportName === "Party Wise Item Detail" && appliedCriteria?.item && column === "Item") &&
      !(reportName === "Party Wise Item Detail" && column === "Type"),
    );
  const stockLedgerHasSingleUnit = reportName === "Stock Ledger" && rows.length > 0 &&
    Boolean(String(rows[0].Unit ?? "").trim()) &&
    rows.every((row) => String(row.Unit ?? "").trim() === String(rows[0].Unit ?? "").trim());
  const hasStockAttributeColumns = ["Stock Ledger", "Stock Ledger Item Wise", "Stock Valuation Summary"].includes(reportName);
  const showStockBrandColumn = hasStockAttributeColumns && !appliedCriteria?.brand;
  const showStockCategoryColumn = hasStockAttributeColumns && !appliedCriteria?.category;
  if (hasStockAttributeColumns) {
    if (showStockBrandColumn && !columns.includes("Brand")) columns.push("Brand");
    if (showStockCategoryColumn && !columns.includes("Category")) columns.push("Category");
    if (reportName === "Stock Ledger Item Wise" && !columns.includes("Location")) columns.push("Location");
    if (reportName === "Stock Valuation Summary") {
      columns.splice(0, columns.length, ...REPORT_COLUMNS[reportName]);
    }
    if (reportName === "Stock Ledger") {
      if (!showStockLedgerPartyRate && !columns.includes("Item")) columns.push("Item");
      if (!appliedCriteria?.location && !columns.includes("Location")) columns.push("Location");
      if (!stockLedgerHasSingleUnit && !columns.includes("Unit")) columns.push("Unit");
      if (showStockLedgerPartyRate) {
        if (!columns.includes("Party")) columns.push("Party");
        if (!columns.includes("Rate")) columns.push("Rate");
      }
    }
    const order = reportName === "Stock Valuation Summary"
      ? [...REPORT_COLUMNS[reportName]]
      : reportName === "Stock Ledger"
      ? ["Brand", "Category", "Item", "Date", "Document No.", "Party", "Rate", "Location", "Unit"]
      : ["Brand", "Category", "Item Code", "Description", "Type", "Document No.", "Location"];
    columns.sort((a, b) => {
      const ai = order.indexOf(a), bi = order.indexOf(b);
      return ai < 0 && bi < 0 ? 0 : ai < 0 ? 1 : bi < 0 ? -1 : ai - bi;
    });
  }
  const isNumericColumn = (column: string) =>
    rows.some((row) => typeof row[column] === "number") ||
    /amount|balance|debit|credit|\bdr\b|\bcr\b|quantity|\bqty\b|cost price|rate|purchase|sale|total|receipt|payment|days outstanding|current|days|^lines$|^cost$/i.test(column);
  const formatValue = (column: string, value: number) => {
    if (
      (reportName === "Party Ledger" ||
        (reportName === "Trial Balance" &&
          TRIAL_BALANCE_TOTAL_COLUMNS.includes(column as (typeof TRIAL_BALANCE_TOTAL_COLUMNS)[number]))) &&
      Math.abs(value) < 1e-8
    )
      return "—";
    const stockBalance =
      [
        "Stock Ledger",
        "Item Ledger",
        "Stock Ledger Date Wise",
        "Stock Ledger Item Wise",
      ].includes(reportName) && column === "Balance";
    const isStockQuantityReport = [
      "Stock Ledger",
      "Stock Ledger",
      "Item Ledger",
      "Stock Ledger Date Wise",
      "Stock Ledger Item Wise",
      "Stock Valuation Summary",
    ].includes(reportName);
    if (column === "Balance" && !isStockQuantityReport) {
      if (Math.abs(value) < 1e-8) return "—";
      return `${money(Math.abs(value))} ${value < 0 ? "Cr." : "Dr."}`;
    }
    if (/quantity|\bqty\b|\blines\b|days outstanding/i.test(column) || stockBalance) {
      if (/quantity|\bqty\b|balance/i.test(column)) {
        // Accounting convention: a negative stock balance reads as (12), not -12.
        if ((column === "Final Quantity" || column === "Balance Qty" || column === "Bal. Qty") && value < -1e-8) {
          return `(${formatQuantity(Math.abs(value))})`;
        }
        return formatQuantity(value);
      }
      return new Intl.NumberFormat("en-US", {
        maximumFractionDigits: 0,
      }).format(value);
    }
    if (column === "Discount %") return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value);
    return money(value);
  };
  const formatPercent = (value: number) =>
    value < 0 ? `(${Math.abs(value).toFixed(2)}%)` : `${value.toFixed(2)}%`;
  const trialBalanceSummaryFigures =
    reportName === "Trial Balance"
      ? TRIAL_BALANCE_TOTAL_COLUMNS.map((column) => {
          const total = rows
            .filter(
              (row) =>
                typeof row.__accountCode === "string" && row.__accountCode,
            )
            .reduce(
              (sum, row) =>
                sum +
                (typeof row[column] === "number" ? (row[column] as number) : 0),
              0,
            );
          return { label: column, value: formatValue(column, total) };
        })
      : [];
  const selectedParty = accounts.find(
    (account) => account.code === appliedCriteria?.party,
  );
  const selectedItem = items.find(
    (item) => item.code === appliedCriteria?.item,
  );
  const repeatedRateList = (() => {
    if (reportName !== "Stock Ledger Item Wise" || appliedCriteria?.item) return null;
    const rates = [...new Set(
      rows
        .filter((row) => !row.__isTotalRow && typeof row["Rate List"] === "number")
        .map((row) => row["Rate List"] as number),
    )];
    return rates.length === 1 ? rates[0] : null;
  })();
  const exactFilterValues = [
    appliedCriteria?.party,
    appliedCriteria?.party ? selectedParty?.description : "",
    appliedCriteria?.party ? selectedParty?.code : "",
    appliedCriteria?.party && selectedParty
      ? `${selectedParty.description} (${selectedParty.code})`
      : "",
    appliedCriteria?.item,
    appliedCriteria?.item ? selectedItem?.description : "",
    appliedCriteria?.item ? selectedItem?.code : "",
    appliedCriteria?.item && selectedItem
      ? `${selectedItem.description} (${selectedItem.code})`
      : "",
    appliedCriteria?.location,
    appliedCriteria?.brand,
    appliedCriteria?.category,
    isAsOfReport ? (appliedCriteria?.to ? toDate : "") : "",
    appliedCriteria?.from && appliedCriteria.from === appliedCriteria.to
      ? appliedCriteria.from
      : "",
  ]
    .filter((value): value is string => Boolean(value?.trim()))
    .map((value) => value.trim().toLocaleLowerCase());
  const repeatedDescriptionColumns = new Set([
    "Party",
    "Item",
    "Location",
    "Brand",
    "Category",
    "Account",
    "Bank",
    "Type",
    "Activity",
    "Description",
    "Particulars",
  ]);
  const repeatedColumnFilters = rows.length > 1
    ? columns.flatMap((column) => {
        if (reportName === "Party Ledger" && column === "Description") return [];
        if (!repeatedDescriptionColumns.has(column)) return [];
        const values = rows.map((row) => String(row[column] ?? "").trim());
        if (!values.every(Boolean) || new Set(values.map((value) => value.toLocaleLowerCase())).size !== 1) return [];
        const normalized = values[0].toLocaleLowerCase();
        if (exactFilterValues.includes(normalized)) return [];
        return [`${column}: ${values[0]}`];
      })
    : [];
  const printColumns =
    ["Stock Ledger Item Wise", "Stock Valuation Summary", "Purchase Challan Profitability", "Yearly Report"].includes(reportName)
      ? columns
      : rows.length
        ? columns.filter((column) => {
            if (reportName === "Party Ledger" && column === "Description") return true;
            if (isAccountActivityReport && ["A/C Code", "Description"].includes(column)) return true;
            if (reportName === "Party Wise Item Detail" && ["Party", "Brand", "Category", "Item"].includes(column) && !(column === "Brand" && appliedCriteria?.brand) && !(column === "Category" && appliedCriteria?.category) && !(column === "Item" && appliedCriteria?.item)) return true;
            if (hasStockAttributeColumns && ["Brand", "Category", "Item", "Item Code", "Description", "Location"].includes(column)) return true;
            const exactlyFiltered = exactFilterValues.some((candidate) =>
              rows.every((row) => {
                const value = row[column];
                return value !== null && value !== undefined &&
                  String(value).trim() !== "" &&
                  String(value).trim().toLocaleLowerCase() === candidate;
              }),
            );
            const repeatedDescription = rows.length > 1 && repeatedDescriptionColumns.has(column) &&
              rows.every((row) => row[column] !== null && row[column] !== undefined && String(row[column]).trim() !== "") &&
              new Set(rows.map((row) => String(row[column]).trim().toLocaleLowerCase())).size === 1;
            return !exactlyFiltered && !repeatedDescription;
          })
        : columns;
  const quantityOnlyPrint =
    reportName === "Stock Ledger Item Wise" && printVariant === "quantity-only";
  const printableColumns = (printColumns.length ? printColumns : columns).filter(
    (column) =>
      !quantityOnlyPrint ||
      !["Cost Price", "Rate List", "Discount %", "Amount"].includes(column),
  );
  const purchaseReportTotals = isPurchaseChallanProfitability ? rows.reduce<{
    purchase: number;
    sold: number;
    balance: number;
    purchaseQty: number;
    soldQty: number;
  }>((totals, row) => {
    const isSaleRow = Boolean(row["Sale Bill #"]);
    return {
      purchase: totals.purchase + (isSaleRow ? 0 : Number(row.Amount ?? 0)),
      sold: totals.sold + (isSaleRow ? Number(row.Amount ?? 0) : 0),
      balance: totals.balance + Number(row["Balance Amount"] ?? 0),
      purchaseQty: totals.purchaseQty + (isSaleRow ? 0 : Number(row.Qty ?? 0)),
      soldQty: totals.soldQty + (isSaleRow ? Number(row.Qty ?? 0) : 0),
    };
  }, { purchase: 0, sold: 0, balance: 0, purchaseQty: 0, soldQty: 0 }) : { purchase: 0, sold: 0, balance: 0, purchaseQty: 0, soldQty: 0 };
  const reportFigures = (() => {
    if (!["Stock Ledger", "Stock Ledger Item Wise", "Stock Valuation Summary", "Aging Report", "Party Ledger"].includes(reportName)) return null;
    const sum = (key: string, sourceRows = rows) =>
      sourceRows.reduce((total, row) => total + (typeof row[key] === "number" ? row[key] as number : 0), 0);
    const ledgerRows = reportName === "Party Ledger"
      ? rows.filter((row) => !row.__isTotalRow)
      : rows;
    const endingBalances = new Map<string, number>();
    for (const row of rows) {
      const group = String(row.__partyCode ?? row.Party ?? "");
      if (group && typeof row.Balance === "number") endingBalances.set(group, row.Balance);
    }
    if (reportName === "Stock Valuation Summary") {
      const quantity = sum("Quantity");
      const amount = sum("Amount");
      const discountedRows = rows.filter((row) => Number(row["Discount %"] ?? 0) !== 0);
      const listValue = discountedRows.reduce((total, row) => total + Number(row.Quantity ?? 0) * Number(row["Rate list"] ?? 0), 0);
      const discountedAmount = discountedRows.reduce((total, row) => total + Number(row.Amount ?? 0), 0);
      return [
        { label: "Quantity", value: quantity },
        { label: "Cost", value: quantity ? amount / quantity : 0 },
        { label: "Amount", value: amount },
        { label: "Discount %", value: listValue ? ((listValue - discountedAmount) * 100) / listValue : 0 },
      ];
    }
    if (reportName === "Stock Ledger Item Wise") {
      const lotRows = rows.filter((row) => !row.__isTotalRow);
      const totalListValue = lotRows.reduce((total, row) => {
        const quantity = typeof row["Balance Qty"] === "number" ? row["Balance Qty"] : 0;
        const rateList = typeof row["Rate List"] === "number" ? row["Rate List"] : 0;
        return total + quantity * rateList;
      }, 0);
      const totalStockCost = sum("Amount", lotRows);
      return [
        { label: "Balance Qty", value: sum("Balance Qty", lotRows) },
        { label: "Average Cost Price", value: totalStockCost / (sum("Balance Qty", lotRows) || 1) },
        { label: "Discount %", value: totalListValue === 0 ? 0 : ((totalListValue - totalStockCost) * 100) / totalListValue },
        { label: "Amount", value: totalStockCost },
      ];
    }
    if (isStockLedgerReport) {
      const endingQuantities = new Map<string, number>();
      const latestMovementOrder = new Map<string, number>();
      for (const row of rows) {
        const group = String(row.Item ?? "");
        const movementOrder = typeof row.__stockMovementOrder === "number" ? row.__stockMovementOrder : -1;
        if (
          typeof row["Final Quantity"] === "number" &&
          movementOrder >= (latestMovementOrder.get(group) ?? -1)
        ) {
          endingQuantities.set(group, row["Final Quantity"]);
          latestMovementOrder.set(group, movementOrder);
        }
      }
      return [
        { label: "Quantity In", value: sum("Quantity In") },
        { label: "Quantity Out", value: sum("Quantity Out") },
        { label: "Final Quantity", value: [...endingQuantities.values()].reduce((total, value) => total + value, 0) },
      ];
    }
    if (reportName === "Party Ledger") {
      const ledgerPartyCodes = new Set<string>();
      const selectedLedgerParties = parseMultiFilter(appliedCriteria?.party ?? "");
      if (selectedLedgerParties.length) {
        for (const code of selectedLedgerParties) {
          for (const descendant of accountDescendantCodes(accounts, code)) {
            ledgerPartyCodes.add(descendant);
          }
        }
      } else {
        for (const row of rows) {
          if (typeof row.__partyCode === "string" && row.__partyCode) {
            ledgerPartyCodes.add(row.__partyCode);
          }
        }
      }
      const matchesLedgerParty = (party: string) => {
        const trimmed = party.trim();
        const bare = trimmed.replace(/^Party:\s*/i, "");
        return (
          ledgerPartyCodes.has(trimmed) ||
          ledgerPartyCodes.has(bare) ||
          ledgerPartyCodes.has(`Party: ${bare}`)
        );
      };
      const unclearedChequeAmount = cheques
        .filter(
          (cheque) =>
            cheque.status.trim().toUpperCase() === "PENDING" &&
            matchesLedgerParty(cheque.party),
        )
        .reduce((total, cheque) => total + Number(cheque.amount ?? 0), 0);
      return [
        { label: "Debit", value: sum("Debit", ledgerRows) },
        { label: "Credit", value: sum("Credit", ledgerRows) },
        { label: "Final Balance", value: [...endingBalances.values()].reduce((total, value) => total + value, 0) },
        { label: "Uncleared Cheques", value: unclearedChequeAmount },
      ];
    }
    return [
      { label: "Debit", value: sum("Debit", ledgerRows) },
      { label: "Credit", value: sum("Credit", ledgerRows) },
      { label: "Final Balance", value: [...endingBalances.values()].reduce((total, value) => total + value, 0) },
    ];
  })();
  const hasMultipleStockItems = reportName === "Stock Ledger Item Wise" &&
    new Set(rows
      .filter((row) => !row.__isTotalRow)
      .map((row) => String(row["Item Code"] ?? ""))
      .filter(Boolean),
    ).size > 1;
  const accountActivityTotalRow: ReportRow | null =
    isAccountActivityReport && rows.length
      ? (() => {
          const total = (column: string) =>
            rows.reduce(
              (sum, row) =>
                sum +
                (typeof row[column] === "number" ? (row[column] as number) : 0),
              0,
            );
          return {
            "A/C Code": "Total",
            Description: "",
            Balance: total("Balance"),
            "Last Payment Date": "",
            "Last Payment Amount": total("Last Payment Amount"),
            "Last Sale/Purchase Ref #": "",
            "Last Sale/Purchase Date": "",
            "Last Sale/Purchase Amount": total("Last Sale/Purchase Amount"),
            __isAccountActivityTotal: 1,
          };
        })()
      : null;
  const screenRows = isAccountActivityReport
    ? accountActivityTotalRow
      ? [...rows, accountActivityTotalRow]
      : rows
    : reportName === "Stock Ledger"
    ? (() => {
        const groups = new Map<string, ReportRow[]>();
        for (const row of rows) {
          const key = [row.__itemCode ?? row.Item ?? "", row.Brand ?? "", row.Category ?? ""]
            .map(String)
            .join("\u0000");
          groups.set(key, [...(groups.get(key) ?? []), row]);
        }
        return [...groups.values()].flatMap((group) => {
          const movements = group.filter((row) => !row.__isOpeningBalanceRow);
          const latest = [...group].reverse().find((row) => typeof row["Final Quantity"] === "number");
          return [...group, {
            "Quantity In": movements.reduce((total, row) => total + Number(row["Quantity In"] ?? 0), 0),
            "Quantity Out": movements.reduce((total, row) => total + Number(row["Quantity Out"] ?? 0), 0),
            "Final Quantity": latest?.["Final Quantity"] ?? 0,
            __isTotalRow: 1,
          }];
        });
      })()
    : reportName === "Stock Valuation Summary"
    ? (() => {
        const grouped = new Map<string, ReportRow[]>();
        for (const row of rows) {
          const key = `${row.Brand ?? ""}\u0000${row.Category ?? ""}\u0000${row.Item ?? ""}`;
          grouped.set(key, [...(grouped.get(key) ?? []), row]);
        }
        return [...grouped.values()].flatMap((group) => {
          const visibleRows = group.map((row, index) => index === 0 ? row : {
            ...row, Brand: "", Category: "", Item: "",
          });
          const quantity = group.reduce((sum, row) => sum + Number(row.Quantity ?? 0), 0);
          const amount = group.reduce((sum, row) => sum + Number(row.Amount ?? 0), 0);
          const listValue = group.reduce((sum, row) => sum + Number(row.Quantity ?? 0) * Number(row["Rate list"] ?? 0), 0);
          return [...visibleRows, {
            Brand: "", Category: "", Item: "", Location: "Item Total:",
            Quantity: quantity, Cost: quantity ? amount / quantity : 0, Amount: amount,
            "Discount %": listValue ? ((listValue - amount) * 100) / listValue : 0,
            __isTotalRow: 1,
          }];
        });
      })()
    : reportName === "Party Wise Item Detail"
      ? (() => {
          const ordered = [...rows].sort((a, b) => (a.Type === b.Type ? 0 : a.Type === "SC" ? -1 : 1) || String(a["Ref #"]).localeCompare(String(b["Ref #"]), undefined, { numeric: true }) || String(a.Date).localeCompare(String(b.Date)));
          const result: ReportRow[] = [];
          for (const [type, label] of [["SC", "Total Sales"], ["PC", "Total Purchases"]] as const) {
            const group = ordered.filter((row) => row.Type === type);
            if (!group.length) continue;
            result.push(...group);
            result.push({ __isPartyTypeTotal: 1, __partyTotalLabel: label, Quantity: group.reduce((sum, row) => sum + Number(row.Quantity ?? 0), 0), Amount: group.reduce((sum, row) => sum + Number(row.Amount ?? 0), 0) });
          }
          return result;
        })()
      : trialBalanceScreenRows ?? rows;
  const secondTrialBalanceMainParentIndex = (() => {
    if (reportName !== "Trial Balance") return -1;
    let mainParents = 0;
    for (let index = 0; index < screenRows.length; index += 1) {
      const row = screenRows[index];
      if (
        typeof row.__depth === "number" &&
        row.__depth === 0 &&
        !row.__isTrialBalanceParentTotal
      ) {
        mainParents += 1;
        if (mainParents === 2) return index;
      }
    }
    return -1;
  })();
  const trialBalanceRowClassName = (row: ReportRow, index: number) => {
    if (reportName !== "Trial Balance") return "";
    const classes: string[] = [];
    if (
      row.__isTrialBalanceParentTotal ||
      (typeof row.__depth !== "number" && row.Account === "Total")
    ) {
      classes.push("trial-balance-total-row");
    }
    if (
      typeof row.__depth === "number" &&
      row.__depth === 0 &&
      !row.__isTrialBalanceParentTotal &&
      secondTrialBalanceMainParentIndex >= 0 &&
      index >= secondTrialBalanceMainParentIndex
    ) {
      classes.push("trial-balance-parent-break");
    }
    if (Number(row.__hasChildren) > 0 && !trialBalanceRowHasValues(row)) {
      classes.push("trial-balance-blank-parent");
    }
    return classes.join(" ");
  };
  const printSourceRows =
    reportName === "Trial Balance" && trialBalanceDisplayTreeRows
      ? trialBalanceDisplayTreeRows
      : screenRows;
  const yearlySelectedRow = isYearlyReport
    ? rows.find((row) => String(row.__month ?? "") === yearlySelectedMonth) ??
      rows.find((row) => String(row.Month ?? "") === formatReportMonth(yearlySelectedMonth))
    : undefined;
  const yearlyMetric = (key: string) =>
    typeof yearlySelectedRow?.[key] === "number"
      ? (yearlySelectedRow[key] as number)
      : 0;
  const yearlyReceivable = yearlyMetric("__receivable");
  const yearlyStock = yearlyMetric("__stock");
  const yearlyTotal = yearlyMetric("__total");
  const yearlyPayable = yearlyMetric("__payable");
  const yearlyNetPf = yearlyMetric("__netPf");
  const yearlyMonthFrom = isYearlyReport && yearlySelectedMonth
    ? `${yearlySelectedMonth}-01`
    : "";
  const yearlyMonthTo = isYearlyReport && yearlySelectedMonth
    ? reportMonthEnd(yearlySelectedMonth)
    : "";
  const yearlyProfitabilityReportRows = useMemo(
    () => isYearlyReport
      ? buildSalesProfitabilityRows(challans, items, yearlyMonthFrom, yearlyMonthTo)
      : [],
    [isYearlyReport, challans, items, yearlyMonthFrom, yearlyMonthTo],
  );
  const yearlySales = yearlyProfitabilityReportRows.reduce(
    (sum, row) => sum + Number(row["Sale amount"] ?? 0),
    0,
  );
  const yearlyCostOfSales = useMemo(
    () => isYearlyReport
      ? buildFifoCostOfSales(movements, challans, items, yearlyMonthFrom, yearlyMonthTo)
      : 0,
    [isYearlyReport, movements, challans, items, yearlyMonthFrom, yearlyMonthTo],
  );
  const yearlyGrossProfit = yearlySales - yearlyCostOfSales;
  const yearlyPaymentExpenses = useMemo(
    () => isYearlyReport
      ? buildPaymentExpenseBreakdown(vouchers, accounts, yearlyMonthFrom, yearlyMonthTo)
      : { expenses: 0, subExpenses: [], zakat: 0 },
    [isYearlyReport, vouchers, accounts, yearlyMonthFrom, yearlyMonthTo],
  );
  const yearlyExpenses = yearlyPaymentExpenses.expenses;
  const yearlyZakat = yearlyPaymentExpenses.zakat;
  const yearlyOperatingNet = yearlyGrossProfit - yearlyExpenses - yearlyZakat;
  const yearlySalesPercent = (value: number) => yearlySales ? value * 100 / yearlySales : 0;
  const yearlyProfitabilityRows: Array<{ measure: string; amount: number; percent: number; isSubExpense?: boolean }> = [
    { measure: "Gross Profit", amount: yearlyGrossProfit, percent: yearlySalesPercent(yearlyGrossProfit) },
    ...yearlyPaymentExpenses.subExpenses.map((entry) => ({
      measure: entry.description,
      amount: entry.amount,
      percent: yearlySalesPercent(entry.amount),
      isSubExpense: true,
    })),
    { measure: "Zakat", amount: yearlyZakat, percent: yearlySalesPercent(yearlyZakat), isSubExpense: false },
    { measure: "Net P/F", amount: yearlyOperatingNet, percent: yearlySalesPercent(yearlyOperatingNet), isSubExpense: false },
  ];
  const yearlyMonthlyTotal = isYearlyReport
    ? (() => {
        const backendTotal = rows.find(
          (row) => typeof row.__monthlyTotal === "number",
        )?.__monthlyTotal;
        if (typeof backendTotal === "number") return backendTotal;
        return rows.reduce(
          (sum, row) => sum + (typeof row.Monthly === "number" ? row.Monthly : 0),
          0,
        );
      })()
    : 0;
  const yearlyMonthlyRows = rows.filter((row) =>
    (typeof row.Total === "number" && Number.isFinite(row.Total)) ||
    (typeof row.Monthly === "number" && Number.isFinite(row.Monthly)),
  );
  const yearlySummaryFigures = isYearlyReport
    ? [
        { label: "Receivable", value: money(yearlyReceivable) },
        { label: "Stock", value: money(yearlyStock) },
        { label: "Total", value: money(yearlyTotal) },
        { label: "Payable", value: money(yearlyPayable) },
        { label: "Net PF", value: money(yearlyNetPf) },
      ]
    : [];
  const yearlyBrandStock = isYearlyReport && Array.isArray(yearlySelectedRow?.__brandStock)
    ? yearlySelectedRow.__brandStock as Array<{ brand: string; quantity: number; amount: number }>
    : [];
  const yearlyBrandStockTotals = yearlyBrandStock.reduce(
    (totals, entry) => ({ quantity: totals.quantity + Number(entry.quantity || 0), amount: totals.amount + Number(entry.amount || 0) }),
    { quantity: 0, amount: 0 },
  );
  const yearlyMonthlyPrintRows = isYearlyReport
    ? [
        ...yearlyMonthlyRows.map((row) => [
          String(row.Month ?? ""),
          typeof row.Total === "number" ? formatValue("Total", row.Total) : "",
          typeof row.Monthly === "number" ? formatValue("Monthly", row.Monthly) : "",
        ]),
        ["Total", "", formatValue("Monthly", yearlyMonthlyTotal)],
      ]
    : [];
  const yearlyBrandPrintRows = isYearlyReport
    ? [
        ...(yearlyBrandStock.length
          ? yearlyBrandStock.map((entry) => [String(entry.brand || "Unspecified"), formatQuantity(Number(entry.quantity ?? 0)), formatValue("Total", Number(entry.amount ?? 0))])
          : [["No stock", "", ""]]),
        ["Total", formatQuantity(yearlyBrandStockTotals.quantity), formatValue("Total", yearlyBrandStockTotals.amount)],
      ]
    : [];
  const yearlyPrintTables = isYearlyReport
    ? [
        { title: "Monthly", columns: ["Month", "Total", "Monthly"], rows: yearlyMonthlyPrintRows },
        { title: "Stock by Brand", columns: ["Brand", "Quantity", "Stock Value"], rows: yearlyBrandPrintRows },
        {
          title: "Selected Month Profitability",
          headingRight: `Sales: ${money(yearlySales)}`,
          columns: ["Measure", "Amount", "% of Sales"],
          rows: yearlyProfitabilityRows.map(({ measure, amount, percent }) => [
            String(measure ?? ""),
            money(Number(amount ?? 0)),
            formatPercent(Number(percent ?? 0)),
          ]),
        },
      ]
    : undefined;
  const basePrintRows = isYearlyReport && rows.length
    ? [...yearlyMonthlyPrintRows, ...yearlyBrandPrintRows]
    : isPurchaseChallanProfitability && rows.length
    ? (() => {
        const purchaseRows = rows.filter((row) => !row["Sale Bill #"]);
        const saleRows = rows.filter((row) => row["Sale Bill #"]);
        const descriptionFor = (row: ReportRow) =>
          [row.Brand, row.Category, row.Item ?? row.Description]
            .map((part) => String(part ?? "").trim())
            .filter(Boolean)
            .join(" ");
        const purchaseCells = purchaseRows.map((row) => [
          String(row["Item Code"] ?? ""),
          descriptionFor(row),
          formatValue("Qty", Number(row.Qty ?? 0)),
          formatValue("Cost Price", Number(row["Cost Price"] ?? 0)),
          formatValue("Amount", Number(row.Amount ?? 0)),
          formatValue("Balance Qty", Number(row["Balance Qty"] ?? 0)),
          formatValue("Balance Amount", Number(row["Balance Amount"] ?? 0)),
        ]);
        const saleCells = saleRows.map((row) => [
          String(row["Sale Bill #"] ?? ""),
          String(row.Party ?? ""),
          String(row["Item Code"] ?? ""),
          descriptionFor(row),
          formatValue("Qty", Number(row.Qty ?? 0)),
          formatValue("Sale Price", Number(row["Sale Price"] ?? 0)),
          formatValue("Amount", Number(row.Amount ?? 0)),
        ]);
        return [
          ...purchaseCells,
          ["Total:", "", formatValue("Qty", purchaseReportTotals.purchaseQty), "", formatValue("Amount", purchaseReportTotals.purchase), "", formatValue("Balance Amount", purchaseReportTotals.balance)],
          ["Sale Bill #", "", "", "", "", "", ""],
          ...saleCells,
          ["Total:", "", "", "", formatValue("Qty", purchaseReportTotals.soldQty), "", formatValue("Amount", purchaseReportTotals.sold)],
        ];
      })()
    : reportName === "Stock Valuation Summary" && screenRows.length
    ? (() => {
        const printRows: string[][] = [];
        for (const row of screenRows) {
          if (row.__isTotalRow) {
            printRows.push(printableColumns.map((column, index) => {
              if (index === 0) return "Item Total:";
              if (column === "Quantity") return formatValue(column, Number(row.Quantity ?? 0));
              if (column === "Cost") return formatValue(column, Number(row.Cost ?? 0));
              if (column === "Amount") return formatValue(column, Number(row.Amount ?? 0));
              if (column === "Discount %") return `${formatValue(column, Number(row["Discount %"] ?? 0))}%`;
              return "";
            }));
            continue;
          }
          printRows.push(printableColumns.map((column) => {
            const value = row[column];
            if (column === "Discount %" && typeof value === "number") return `${formatValue(column, value)}%`;
            return typeof value === "number" ? formatValue(column, value) : String(value ?? "");
          }));
        }
        return printRows;
      })()
    : printSourceRows.length
    ? printSourceRows.map((row) =>
        printableColumns.map((column) => {
          if (row.__isPartyTypeTotal) return column === printableColumns[0] ? String(row.__partyTotalLabel) : column === "Quantity" || column === "Amount" ? formatValue(column, Number(row[column] ?? 0)) : "";
          if (row.__isTotalRow && printableColumns[0] === column) {
            return reportName === "Party Ledger" ? "Party Total:" : "Item Total:";
          }
          const value = row[column];
          if (reportName === "Trial Balance" && column === "Account") {
            return typeof value === "number" ? formatValue(column, value) : String(value ?? "");
          }
          if (
            reportName === "Trial Balance" &&
            !row.__isTrialBalanceParentTotal &&
            row.Account !== "Total" &&
            typeof value === "number" &&
            value === 0
          ) {
            return "—";
          }
          if (
            (["Stock Ledger Item Wise", "Stock Valuation Summary"].includes(reportName) && column === "Discount %" || ["Party Wise Item Detail", "Sales Profitability Report"].includes(reportName) && column.endsWith("%")) &&
            typeof value === "number"
          ) {
            return formatPercent(value);
          }
          return typeof value === "number"
            ? formatValue(column, value)
            : String(value ?? "");
        }),
      )
    : [
        printableColumns.map((_, index) =>
          index === 0 ? "No records match the selected report filters." : "",
        ),
      ];
  const reportFiguresRow = reportFigures
    ? columns.reduce<ReportRow>((figureRow, column, index) => {
        const figure = reportFigures.find((entry) => entry.label === column || (column === "Balance" && entry.label === "Final Balance"));
        figureRow[column] = figure?.value ?? (index === 0 ? "Final figures" : "");
        return figureRow;
      }, {})
    : null;
  const trialBalancePrint =
    reportName === "Trial Balance" && trialBalanceDisplayTreeRows && printSourceRows.length > 0
      ? (() => {
          let mainParents = 0;
          const rowsOut: string[][] = [];
          const classNamesOut: string[] = [];
          printSourceRows.forEach((row, index) => {
            const depth = typeof row.__depth === "number" ? Math.max(0, row.__depth) : null;
            const hasChildren = Number(row.__hasChildren) > 0;
            const isMainParent = depth === 0 && !row.__isTrialBalanceParentTotal;
            if (isMainParent) {
              mainParents += 1;
              if (mainParents >= 2) {
                rowsOut.push(printableColumns.map(() => ""));
                classNamesOut.push("trial-balance-print-break-row");
              }
            }
            rowsOut.push(basePrintRows[index] ?? []);
            const classes: string[] = [];
            if (depth !== null) {
              classes.push(`trial-balance-print-depth-${depth}`);
            }
            if (hasChildren) {
              classes.push("trial-balance-print-has-children");
              if (!trialBalanceRowHasValues(row)) {
                classes.push("trial-balance-print-blank-parent");
              }
            }
            if (isMainParent) {
              classes.push("trial-balance-print-main-parent");
              if (mainParents >= 2) {
                classes.push("trial-balance-print-parent-break");
              }
            }
            if (
              row.__isTrialBalanceParentTotal ||
              (depth === null && row.Account === "Total")
            ) {
              classes.push("trial-balance-print-total");
            }
            classNamesOut.push(classes.join(" "));
          });
          return { rows: rowsOut, rowClassNames: classNamesOut };
        })()
      : null;
  const printRows = isAgingReport && agingReportData
    ? agingReportData.agingRows.map((row) =>
          printableColumns.map((column) => {
            const value = row[column];
            if (typeof value === "number") return formatValue(column, value);
            return String(value ?? "");
          }),
        )
    : trialBalancePrint
      ? trialBalancePrint.rows
      : basePrintRows;
  const printRowClassNames = isAgingReport && agingReportData
    ? agingReportData.agingRows.map((row) =>
          [
            row.__isAgingPartyHeader ? "aging-print-party-header" : "",
            row.__isAgingBillRow ? "aging-print-bill-row" : "",
            row.__isAgingSettlementRow ? "aging-print-settlement-row" : "",
            row.__isSettled && !row.__isCashReceipt ? "aging-print-settled-row" : "",
          ].filter(Boolean).join(" "),
        )
    : trialBalancePrint
      ? trialBalancePrint.rowClassNames
      : undefined;
  const partyItemDetailTotals = reportName === "Party Wise Item Detail" ? (() => {
    const salesAmount = rows.filter((row) => row.Type === "SC").reduce((sum, row) => sum + Number(row.Amount ?? 0), 0);
    const purchaseAmount = rows.filter((row) => row.Type === "PC").reduce((sum, row) => sum + Number(row.Amount ?? 0), 0);
    const profit = purchaseAmount - salesAmount;
    return [
      { label: "Total purchase amount", value: purchaseAmount },
      { label: "Total sales amount", value: salesAmount },
      { label: "Total profit", value: profit },
      { label: "Avg profit %", value: purchaseAmount ? profit * 100 / purchaseAmount : 0 },
      { label: "Total sales quantity", value: rows.filter((row) => row.Type === "SC").reduce((sum, row) => sum + Number(row.Quantity ?? 0), 0) },
      { label: "Total purchase quantity", value: rows.filter((row) => row.Type === "PC").reduce((sum, row) => sum + Number(row.Quantity ?? 0), 0) },
    ];
  })() : [];
  const salesProfitTotals = isSalesProfitReport ? rows.reduce<{
    purchaseAmount: number;
    saleAmount: number;
    profit: number;
  }>(
    (totals, row) => ({
      purchaseAmount: totals.purchaseAmount + Number(row["Purchase amount"] ?? 0),
      saleAmount: totals.saleAmount + Number(row["Sale amount"] ?? 0),
      profit: totals.profit + Number(row.Profit ?? 0),
    }),
    { purchaseAmount: 0, saleAmount: 0, profit: 0 },
  ) : { purchaseAmount: 0, saleAmount: 0, profit: 0 };
  const salesProfitPercent = salesProfitTotals.purchaseAmount
    ? salesProfitTotals.profit * 100 / salesProfitTotals.purchaseAmount
    : 0;
  const printSummaryFigures = isYearlyReport ? yearlySummaryFigures : isAgingReport && agingReportData ? agingReportData.summaryFigures : reportName === "Trial Balance" ? trialBalanceSummaryFigures : isPurchaseChallanProfitability ? [
    { label: "PC Total Amount", value: formatValue("Amount", purchaseReportTotals.purchase) },
    { label: "Balance Amount", value: formatValue("Amount", purchaseReportTotals.balance) },
    { label: "Cost of Goods", value: formatValue("Amount", purchaseReportTotals.purchase - purchaseReportTotals.balance) },
    { label: "Goods Sold", value: formatValue("Amount", purchaseReportTotals.sold) },
    { label: "Profit/Loss", value: formatValue("Amount", purchaseReportTotals.sold - (purchaseReportTotals.purchase - purchaseReportTotals.balance)) },
  ] : reportName === "Party Wise Item Detail" ? [] : isSalesProfitReport
    ? [
        { label: "Total purchase amount", value: formatValue("Amount", salesProfitTotals.purchaseAmount) },
        { label: "Total sale amount", value: formatValue("Amount", salesProfitTotals.saleAmount) },
        { label: "Total profit", value: formatValue("Amount", salesProfitTotals.profit) },
        { label: "Profit %", value: formatPercent(salesProfitPercent) },
      ]
    : reportName === "Party Wise Item Detail"
    ? partyItemDetailTotals.map((figure) => ({ label: figure.label, value: `${formatValue(figure.label.endsWith("quantity") ? "Quantity" : "Amount", figure.value)}${figure.label.endsWith("%") ? "%" : ""}` }))
    : reportFigures?.map((figure) => ({
    label: figure.label,
    value: figure.label === "Uncleared Cheques"
      ? formatPakistaniNumber(figure.value)
      : `${formatValue(figure.label === "Final Balance" ? "Balance" : figure.label, figure.value)}${figure.label === "Discount %" ? "%" : ""}`,
  })) ?? [];
  if (reportName === "Stock Valuation Summary") printSummaryFigures.length = 0;
  if (reportName === "Stock Ledger") printSummaryFigures.length = 0;
  if (quantityOnlyPrint) {
    printSummaryFigures.splice(
      0,
      printSummaryFigures.length,
      ...printSummaryFigures.filter((figure) => figure.label === "Balance Qty"),
    );
  }
  if (reportName === "Stock Valuation Summary") {
    const discountFigure = printSummaryFigures.find((figure) => figure.label === "Discount %");
    if (discountFigure) {
      const amountFigureIndex = printSummaryFigures.findIndex((figure) => figure.label === "Amount");
      printSummaryFigures.splice(amountFigureIndex + 1, 0, discountFigure);
      printSummaryFigures.splice(printSummaryFigures.findIndex((figure, index) => figure.label === "Discount %" && index !== amountFigureIndex + 1), 1);
    }
  }
  const salesProfitTotalRow: ReportRow | null = isSalesProfitReport ? {
    Date: "Final totals",
    "Purchase amount": salesProfitTotals.purchaseAmount,
    "Sale amount": salesProfitTotals.saleAmount,
    Profit: salesProfitTotals.profit,
    "Profit %": salesProfitPercent,
  } : null;
  const trialBalanceExportRows =
    reportName === "Trial Balance" && trialBalanceDisplayTreeRows
      ? trialBalanceDisplayTreeRows.map<ReportRow>((row) => {
          const depth = typeof row.__depth === "number" ? Math.max(0, row.__depth) : 0;
          return {
            ...row,
            Account: `${"  ".repeat(depth)}${String(row.Account ?? "")}`,
          };
        })
      : null;
  const yearlyExportRow: ReportRow = {
    Month: "Total",
    Total: "",
    Monthly: yearlyMonthlyTotal,
  };
  const yearlySummaryExportRows: ReportRow[] = isYearlyReport
    ? [
        { Month: "Selected month sales", Total: yearlySales },
        ...yearlyProfitabilityRows.map(({ measure, amount, percent }) => ({
          Month: measure,
          Total: amount,
          [`${measure} %`]: percent,
        })),
      ]
    : [];
  const exportRows = isYearlyReport
    ? [...rows, yearlyExportRow, ...yearlySummaryExportRows]
    : isPurchaseChallanProfitability
    ? rows
    : isAccountActivityReport && accountActivityTotalRow
    ? [...rows, accountActivityTotalRow]
    : salesProfitTotalRow
    ? [...rows, salesProfitTotalRow]
    : trialBalanceExportRows ?? (reportFiguresRow ? [...rows, reportFiguresRow] : rows);
  const selectedPartyLabels = parseMultiFilter(appliedCriteria?.party ?? "").map(
    (code) => accounts.find((account) => account.code === code)?.description ?? code,
  );
  const selectedAccountLabels = parseMultiFilter(appliedCriteria?.account ?? "").map((code) => {
    const account = accounts.find((entry) => entry.code === code);
    return account ? `${account.description} (${account.code})` : code;
  });
  const selectedItemValues = parseMultiFilter(appliedCriteria?.item ?? "");
  const selectedItemLabels = selectedItemValues.map((code) => {
    const item = items.find((entry) => entry.code === code);
    return item ? `${item.description} (${item.code})` : code;
  });
  const selectedBrandValues = parseMultiFilter(appliedCriteria?.brand ?? "");
  const selectedCategoryValues = parseMultiFilter(appliedCriteria?.category ?? "");
  const selectedLocationValues = parseMultiFilter(appliedCriteria?.location ?? "");
  const singleStockLedgerUnit = reportName === "Stock Ledger" && rows.length > 0
    ? (() => {
        const units = rows.map((row) => String(row.Unit ?? "").trim());
        return units[0] && units.every((unit) => unit === units[0]) ? units[0] : "";
      })()
    : "";
  const selectedBrand = selectedBrandValues.join(", ");
  const selectedCategory = selectedCategoryValues.join(", ");
  const partyWiseItemDetailFilters = [
    selectedPartyLabels.length
      ? `Party: ${selectedPartyLabels.join(", ")}`
      : "",
    appliedCriteria?.from && appliedCriteria?.to
      ? `Date: ${formatDate(appliedCriteria.from)} - ${formatDate(appliedCriteria.to)}`
      : appliedCriteria?.from
        ? `Date from: ${formatDate(appliedCriteria.from)}`
        : appliedCriteria?.to
          ? `Date to: ${formatDate(appliedCriteria.to)}`
          : "",
    selectedBrand ? `Brand: ${selectedBrand}` : "",
    selectedCategory ? `Category: ${selectedCategory}` : "",
    selectedItemLabels.length
      ? `Item: ${selectedItemLabels.join(", ")}`
      : "",
    selectedItemValues.length === 1 && selectedItem
      ? `Rate list: ${money(selectedItem.purchaseRate)}`
      : "",
  ].filter(Boolean);
  const selectedPurchaseChallan = isPurchaseChallanProfitability && appliedChallanNumber
    ? challans.find((challan) => challan.number === appliedChallanNumber)
    : undefined;
  const purchaseChallanFilters = isPurchaseChallanProfitability && appliedChallanNumber
    ? [
        `P/C: ${appliedChallanNumber}`,
        selectedPurchaseChallan ? `Date: ${formatDate(selectedPurchaseChallan.date)}` : "",
        selectedPurchaseChallan
          ? `Party: ${accounts.find((account) => account.code === selectedPurchaseChallan.party)?.description ?? selectedPurchaseChallan.party}`
          : "",
      ].filter(Boolean)
    : [];
  const yearlyMonthFilter = isYearlyReport
    ? `Month: ${formatReportMonth(yearlySelectedMonth)}`
    : "";
  const appliedFilters = [
    yearlyMonthFilter,
    !isYearlyReport && isPurchaseChallanProfitability && appliedChallanNumber ? `P/C: ${appliedChallanNumber}` : "",
    !isYearlyReport && isAsOfReport
      ? appliedCriteria?.to ? `${isAgingReport ? "Date from" : "As of"}: ${formatDate(toDate)}` : ""
      : !isYearlyReport && appliedCriteria?.from ? `Date from: ${formatDate(appliedCriteria.from)}` : "",
    !isYearlyReport && !isAsOfReport && appliedCriteria?.to ? `Date to: ${formatDate(appliedCriteria.to)}` : "",
    selectedPartyLabels.length
      ? `Party: ${selectedPartyLabels.join(", ")}`
      : "",
    isAgingReport && appliedSalesChallans.length > 0
      ? `Sales challan: ${appliedSalesChallans.join(", ")}`
      : "",
    isAgingReport && appliedPurchaseChallans.length > 0
      ? `Purchase challans: ${appliedPurchaseChallans.join(", ")}`
      : "",
    selectedAccountLabels.length
      ? `Account: ${selectedAccountLabels.join(", ")}`
      : "",
    selectedBrand ? `Brand: ${selectedBrand}` : "",
    selectedCategory ? `Category: ${selectedCategory}` : "",
    selectedItemLabels.length
      ? `Item: ${selectedItemLabels.join(", ")}`
      : "",
    reportName === "Stock Ledger Item Wise" && (selectedItemValues.length === 1 && selectedItem || repeatedRateList !== null)
      ? `Rate List: ${money(selectedItem?.purchaseRate ?? repeatedRateList ?? 0)}`
      : "",
    selectedLocationValues.length ? `Location: ${selectedLocationValues.join(", ")}` : "",
    appliedCriteria?.filter.trim()
      ? `Text contains “${appliedCriteria.filter.trim()}”`
      : "",
    ...repeatedColumnFilters,
  ].filter(Boolean);
  const visibleFilters = isChallanRegister
    ? partyWiseItemDetailFilters
    : isYearlyReport
      ? [yearlyMonthFilter]
      : isPurchaseChallanProfitability
        ? purchaseChallanFilters
        : appliedFilters;
  const stockLedgerPrintFilters = [
    singleStockLedgerUnit ? `Unit: ${singleStockLedgerUnit}` : "",
    selectedBrand ? `Brand: ${selectedBrand}` : "",
    selectedCategory ? `Category: ${selectedCategory}` : "",
    selectedItemLabels.length
      ? `Item: ${selectedItemLabels.join(", ")}`
      : "",
    reportName === "Stock Ledger Item Wise" && (selectedItemValues.length === 1 && selectedItem || repeatedRateList !== null)
      ? `Rate List: ${money(selectedItem?.purchaseRate ?? repeatedRateList ?? 0)}`
      : "",
    selectedLocationValues.length ? `Location: ${selectedLocationValues.join(", ")}` : "",
    appliedCriteria?.from ? `Date from: ${formatDate(appliedCriteria.from)}` : "",
    appliedCriteria?.to ? `Date to: ${formatDate(appliedCriteria.to)}` : "",
  ].filter(Boolean);
  const reportPrintFilters = isChallanRegister
    ? partyWiseItemDetailFilters
    : isYearlyReport
    ? [yearlyMonthFilter]
    : isPurchaseChallanProfitability
    ? purchaseChallanFilters
    : isStockLedgerReport
    ? stockLedgerPrintFilters
    : [
        isAsOfReport
          ? appliedCriteria?.to ? `${isAgingReport ? "Date from" : "As of date"}: ${formatDate(toDate)}` : ""
          : appliedCriteria?.from ? `Date from: ${formatDate(appliedCriteria.from)}` : "",
        !isAsOfReport && appliedCriteria?.to ? `Date to: ${formatDate(appliedCriteria.to)}` : "",
        selectedPartyLabels.length ? `Party: ${selectedPartyLabels.join(", ")}` : "",
        isAgingReport && appliedSalesChallans.length > 0 ? `Sales challan: ${appliedSalesChallans.join(", ")}` : "",
        isAgingReport && appliedPurchaseChallans.length > 0 ? `Purchase challans: ${appliedPurchaseChallans.join(", ")}` : "",
        selectedAccountLabels.length ? `Account: ${selectedAccountLabels.join(", ")}` : "",
        selectedBrand ? `Brand: ${selectedBrand}` : "",
        selectedCategory ? `Category: ${selectedCategory}` : "",
        selectedItemLabels.length ? `Item: ${selectedItemLabels.join(", ")}` : "",
        reportName === "Stock Ledger Item Wise" && (selectedItemValues.length === 1 && selectedItem || repeatedRateList !== null)
          ? `Rate List: ${money(selectedItem?.purchaseRate ?? repeatedRateList ?? 0)}`
          : "",
        selectedLocationValues.length ? `Location: ${selectedLocationValues.join(", ")}` : "",
        appliedCriteria?.filter.trim() ? `Search: ${appliedCriteria.filter.trim()}` : "",
        ...repeatedColumnFilters,
      ].filter(Boolean);
  const printSubtitle =
    ["Stock Ledger Item Wise", "Stock Valuation Summary"].includes(reportName) && appliedCriteria
      ? `${appliedCriteria.location || "All Locations"} As On ${formatDate(toDate)}`
      : "";
  const exportSubtitle = [...appliedFilters, `Records: ${rows.length}`].join("  |  ");
  const caution = isYearlyReport
    ? "Receivable, stock, payable, and net position are shown for the selected month across the year."
    : isPurchaseChallanProfitability
    ? "Purchase cost and remaining stock are matched with later sales of the same items."
    : reportName === "Party Ledger"
      ? "Transactions include readable party and item details, references, and a running balance."
      : isChallanRegister
        ? "Shows challan entries matching the selected filters."
      : isSalesProfitReport
        ? "Shows sales quantity, resolved purchase cost, and profit for each sale line in the selected period."
      : reportName === "Aging Report"
        ? "Entries start on the selected date. The opening balance carries forward earlier party activity; Due Date is informational only."
        : isAccountActivityReport
          ? "Balance is shown as of the date to filter. Last payment and last sale/purchase use transactions inside the selected date range."
        : ["Stock Ledger Item Wise", "Stock Valuation Summary"].includes(reportName)
          ? `${appliedCriteria?.location || "All Locations"} As On ${formatDate(toDate)}`
          : isStockLedgerReport
            ? "Calculates running quantity from stock movements matching the selected item, brand, category, location, and period."
            : "Shows party transactions through the selected date. Payments are not allocated to individual bills.";
  const exportCsv = () => {
    if ("__TAURI_INTERNALS__" in window) {
      void officeBridge.reports.exportCsv(
        reportName.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-"),
        reportName,
        exportSubtitle,
        columns,
        exportRows,
      ).then((result) => {
        if (!result.canceled && result.path) toast.success(`CSV file saved · ${result.path}`);
      }).catch((error) => toast.error(error instanceof Error ? error.message : "Could not export report as CSV"));
      return;
    }
    const safeCell = (value: string | number) => {
      const text = String(value);
      const safe =
        typeof value === "string" && /^[\s]*[=+@-]/.test(text)
          ? `'${text}`
          : text;
      return `"${safe.replaceAll('"', '""')}"`;
    };
    const csv = [
      [reportName],
      [exportSubtitle],
      [],
      columns,
      ...exportRows.map((row) => columns.map((column) => row[column] ?? "")),
    ]
      .map((cells) => cells.map(safeCell).join(","))
      .join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
    );
    link.download = `${reportName.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 0);
  };
  const exportExcel = async () => {
    if ("__TAURI_INTERNALS__" in window) {
      try {
        const result = await officeBridge.reports.exportExcel(
          reportName.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-"),
          reportName,
          exportSubtitle,
          columns,
          exportRows,
        );
        if (!result.canceled && result.path) toast.success(`Excel file saved · ${result.path}`);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not export report as Excel");
      }
      return;
    }
    const blob = createXlsx(reportName, exportSubtitle, columns, exportRows);
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${reportName.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}.xlsx`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const exportPdf = async () => {
    if (typeof officeBridge?.reports?.exportPdf !== "function") {
      toast.info("PDF export is unavailable in this app session. Use Print preview, then choose Save as PDF.");
      setPrintVariant("standard");
      setPrintPreviewOpen(true);
      return;
    }
    setPdfExporting(true);
    const needsBrowserPrintStyles = !("__TAURI_INTERNALS__" in window);
    if (needsBrowserPrintStyles) document.body.classList.add("printing-document");
    try {
      if (needsBrowserPrintStyles) {
        await new Promise((resolve) => window.setTimeout(resolve, 120));
      }
      const pdfRows = isYearlyReport ? exportRows : trialBalanceExportRows ?? rows;
      const content = [reportName, appliedFilters.join(" | "), columns.join(" | "), ...pdfRows.map((row) => columns.map((column) => String(row[column] ?? "")).join(" | "))].join("\n");
      const result = await officeBridge.reports.exportPdf(reportName.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-"), false, content);
      if (!result.canceled && result.path) toast.success(`PDF saved · ${result.path}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not export report as PDF");
    } finally {
      if (needsBrowserPrintStyles) document.body.classList.remove("printing-document");
      setPdfExporting(false);
    }
  };
  const shareReportToWhatsApp = () => {
    if (!appliedCriteria) return;
    if ("__TAURI_INTERNALS__" in window) {
      void (async () => {
        setPdfExporting(true);
        try {
          const pdfRows = isYearlyReport ? exportRows : trialBalanceExportRows ?? rows;
          const content = [reportName, appliedFilters.join(" | "), columns.join(" | "), ...pdfRows.map((row) => columns.map((column) => String(row[column] ?? "")).join(" | "))].join("\n");
          const result = await officeBridge.reports.exportPdf(reportName.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-"), false, content, true);
          if (result.canceled || !result.path) return;
          await shareNativePdf(result.path, displayReportName(reportName));
        } catch (error) {
          await shareToWhatsAppWeb({
            company,
            title: displayReportName(reportName),
            subtitle: printSubtitle || undefined,
            columns: printableColumns,
            rows: printRows,
            reportFilters: reportPrintFilters,
          });
          toast.error(error instanceof Error ? error.message : "Could not share report PDF");
        } finally {
          setPdfExporting(false);
        }
      })();
      return;
    }
    void shareToWhatsAppWeb({
      company,
      title: displayReportName(reportName),
      subtitle: printSubtitle || undefined,
      columns: printableColumns,
      rows: printRows,
      reportFilters: reportPrintFilters,
      summaryFigures: printSummaryFigures,
    });
  };
  const restoreDraftFilters = (criteria: ReportCriteria | null = appliedCriteria) => {
    setFrom(criteria?.from ?? "");
    setTo(criteria?.to ?? "");
    setFilter(criteria?.filter ?? "");
    setPartyFilter(criteria?.party ?? "");
    setAccountFilter(criteria?.account ?? "");
    setItemFilter(criteria?.item ?? "");
    setLocationFilter(criteria?.location ?? "");
    setBrandFilter(criteria?.brand ?? "");
    setCategoryFilter(criteria?.category ?? "");
    setChallanFilter(reportName === "Purchase Challan Profitability" ? appliedChallanNumber : "");
    setSalesChallansFilter(reportName === "Aging Report" ? appliedSalesChallans : []);
    setPurchaseChallansFilter(reportName === "Aging Report" ? appliedPurchaseChallans : []);
  };
  const openFilters = () => {
    restoreDraftFilters();
    setFilterDialogOpen(true);
  };
  return (
    <section className="flex flex-col gap-4">
      <PageHeader
        title={displayReportName(reportName || "Reports")}
        description="Set report filters to preview the data, then refine or export results."
        commandBar={{
          showLabels: true,
          primary: [
            {
              id: "filters",
              label: "Edit filters",
              icon: "filter",
              onSelect: openFilters,
            },
            {
              id: "print",
              label: "Print",
              icon: "print",
              disabled: !appliedCriteria,
              onSelect: () => {
                setPrintVariant("standard");
                setPrintPreviewOpen(true);
              },
            },
            {
              id: "whatsapp",
              label: "Share on WhatsApp",
              icon: "share",
              disabled: !appliedCriteria,
              onSelect: shareReportToWhatsApp,
            },
            ...(reportName === "Stock Ledger Item Wise"
              ? [{
                  id: "print-quantity-only",
                  label: "Print qty only",
                  icon: "print" as const,
                  disabled: !appliedCriteria,
                  onSelect: () => {
                    setPrintVariant("quantity-only");
                    setPrintPreviewOpen(true);
                  },
                }]
              : []),
          ],
          secondary: [
            {
              id: "csv",
              label: "Export CSV",
              icon: "download",
              disabled: !appliedCriteria,
              onSelect: exportCsv,
            },
            {
              id: "excel",
              label: "Export Excel",
              icon: "grid",
              disabled: !appliedCriteria,
              onSelect: exportExcel,
            },
            {
              id: "pdf",
              label: pdfExporting ? "Preparing PDF…" : "Export PDF",
              icon: "document",
              disabled: !appliedCriteria || pdfExporting,
              onSelect: () => void exportPdf(),
            },
          ],
        }}
      />
      {onSelectReport && (
        <div className="flex items-center gap-3 border-b border-border pb-3">
          <span className="shrink-0 text-sm font-medium text-muted-foreground">Switch report</span>
          <FormSelect id="report-page-picker" value={reportName} onChange={onSelectReport} options={REPORT_NAMES.map((name) => ({ value: name, label: displayReportName(name) }))} placeholder="Choose a report" ariaLabel="Switch report" clearable={false} searchable triggerClassName="h-10 max-w-sm" />
        </div>
      )}
      <Dialog
        open={filterDialogOpen}
        onOpenChange={(open) => {
          if (open) {
            setFilterDialogOpen(true);
          } else if (appliedCriteria) {
            restoreDraftFilters();
            setFilterDialogOpen(false);
          } else {
            onExit();
          }
        }}
      >
        <DialogContent
          className={`${isChallanRegister ? "w-[min(94vw,52rem)]" : "w-[min(94vw,36rem)]"} flex max-h-[calc(100dvh-2rem)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none`}
          showCloseButton
        >
          <DialogHeader className="shrink-0">
            <DialogTitle>{displayReportName(reportName)}</DialogTitle>
            <DialogDescription>
              Choose criteria for this report. Your results appear after you apply them.
            </DialogDescription>
          </DialogHeader>
          <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-5">
            <FormSectionHeading
              title={isStockLedgerReport ? "Stock criteria" : isPurchaseChallanProfitability ? "Purchase challan" : isYearlyReport ? "Report month" : "Report criteria"}
              className="w-full"
            />
            <FieldGroup className={`-m-1 grid grid-cols-1 gap-4 p-1 sm:grid-cols-2 ${isChallanRegister ? "xl:grid-cols-3" : ""}`}>
            {isYearlyReport ? <div className="grid gap-4 sm:col-span-2 sm:grid-cols-2">
              <Field label="Month" id="dialog-report-month">
                <FormSelect
                  id="dialog-report-month"
                  value={(reportMonthFromValue(from) || yearlySelectedMonth).slice(5, 7)}
                  onChange={(month) => {
                    const year = (reportMonthFromValue(from) || yearlySelectedMonth).slice(0, 4);
                    const criteria = yearlyReportCriteria(`${year}-${month}`);
                    setFrom(criteria.from);
                    setTo(criteria.to);
                  }}
                  options={REPORT_MONTH_NAMES.map((label, index) => ({ value: String(index + 1).padStart(2, "0"), label }))}
                  placeholder="Choose a month"
                  clearable={false}
                />
              </Field>
              <Field label="Year" id="dialog-report-year">
                <FormSelect
                  id="dialog-report-year"
                  value={(reportMonthFromValue(from) || yearlySelectedMonth).slice(0, 4)}
                  onChange={(year) => {
                    const month = (reportMonthFromValue(from) || yearlySelectedMonth).slice(5, 7);
                    const criteria = yearlyReportCriteria(`${year}-${month}`);
                    setFrom(criteria.from);
                    setTo(criteria.to);
                  }}
                  options={yearlyYearOptions}
                  placeholder="Choose a year"
                  clearable={false}
                  searchable
                />
              </Field>
            </div> : null}
            {isPurchaseChallanProfitability ? <Field label="Purchase challan" id="dialog-report-challan" className="sm:col-span-2">
              <FormSelect id="dialog-report-challan" value={challanFilter} onChange={setChallanFilter}
                options={[{ value: "", label: "Choose a purchase challan" }, ...challans.filter((challan) => challan.type === "PURCHASE")
                  .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number, undefined, { numeric: true }))
                  .map((challan) => ({ value: challan.number, label: `${challan.number} · ${formatDate(challan.date)} · ${accounts.find((account) => account.code === challan.party)?.description ?? challan.party}` }))]}
                placeholder="Choose a purchase challan" clearable={false} searchable />
            </Field> : null}
            {!isPurchaseChallanProfitability && !isYearlyReport && (["Party Activity Report", "Party Ledger", "Parchi Statement", "Aging Report"].includes(reportName) || isChallanRegister) ? (
              <Field label="Party" id="dialog-report-party" className={isChallanRegister ? "sm:col-span-2 xl:col-span-3" : "sm:col-span-2"}>
                <FormMultiSelect
                  id="dialog-report-party"
                  values={parseMultiFilter(partyFilter)}
                  onChange={(rawNextParties) => {
                    const availableCodes = new Set(partyFilterOptions.map((option) => option.value));
                    const nextParties = resolveHierarchicalMultiSelect(
                      parseMultiFilter(partyFilter),
                      rawNextParties,
                      accounts,
                      availableCodes,
                    );
                    setPartyFilter(joinMultiFilter(nextParties));
                    if (isAgingReport) {
                      const validCodes = new Set<string>();
                      for (const code of nextParties) {
                        for (const descendant of accountDescendantCodes(accounts, code)) {
                          validCodes.add(descendant);
                        }
                      }
                      setSalesChallansFilter((current) =>
                        nextParties.length > 0
                          ? current.filter((num) => challans.some((c) => c.number === num && c.type === "SALE" && validCodes.has(c.party)))
                          : current,
                      );
                      setPurchaseChallansFilter((current) =>
                        nextParties.length > 0
                          ? current.filter((num) => challans.some((c) => c.number === num && c.type === "PURCHASE" && validCodes.has(c.party)))
                          : current,
                      );
                    }
                  }}
                  options={partyFilterOptions}
                  placeholder="All parties"
                  emptyLabel="No parties"
                  escapeFocusId={
                    isAgingReport
                      ? "dialog-report-sales-challans"
                      : isChallanRegister
                        ? "dialog-report-brand"
                        : isAsOfReport
                          ? "dialog-report-to"
                          : "dialog-report-from"
                  }
                />
              </Field>
            ) : null}
            {!isPurchaseChallanProfitability && !isYearlyReport && isAgingReport ? (() => {
              const selectedParties = parseMultiFilter(partyFilter);
              const validPartyCodes = new Set<string>();
              for (const code of selectedParties) {
                for (const descendant of accountDescendantCodes(accounts, code)) {
                  validPartyCodes.add(descendant);
                }
              }
              const buildChallanOptions = (type: "SALE" | "PURCHASE") =>
                challans
                  .filter((challan) =>
                    String(challan.type).trim().toUpperCase() === type &&
                    (selectedParties.length === 0 || validPartyCodes.has(challan.party)),
                  )
                  .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number, undefined, { numeric: true }))
                  .map((challan) => ({
                    value: challan.number,
                    label: `${challan.number} · ${formatDate(challan.date)} · ${accounts.find((account) => account.code === challan.party)?.description ?? challan.party} · ${money(challan.total)}`,
                  }));
              return (
                <>
                  <Field label="Sales challan" id="dialog-report-sales-challans" className="sm:col-span-2">
                    <FormMultiSelect
                      id="dialog-report-sales-challans"
                      values={salesChallansFilter}
                      onChange={setSalesChallansFilter}
                      options={buildChallanOptions("SALE")}
                      placeholder="All sales challans"
                      emptyLabel="No sales challans"
                      escapeFocusId="dialog-report-purchase-challans"
                    />
                  </Field>
                  <Field label="Purchase challans" id="dialog-report-purchase-challans" className="sm:col-span-2">
                    <FormMultiSelect
                      id="dialog-report-purchase-challans"
                      values={purchaseChallansFilter}
                      onChange={setPurchaseChallansFilter}
                      options={buildChallanOptions("PURCHASE")}
                      placeholder="All purchase challans"
                      emptyLabel="No purchase challans"
                      escapeFocusId="dialog-report-to"
                    />
                  </Field>
                </>
              );
            })() : null}
            {!isPurchaseChallanProfitability && !isYearlyReport && (reportName === "Trial Balance" || isAccountActivityReport) ? (
              <Field label="Account" id="dialog-report-account" className="sm:col-span-2">
                <FormMultiSelect
                  id="dialog-report-account"
                  values={parseMultiFilter(accountFilter)}
                  onChange={(rawNextAccounts) => {
                    const nextAccounts = resolveHierarchicalMultiSelect(
                      parseMultiFilter(accountFilter),
                      rawNextAccounts,
                      accounts,
                    );
                    setAccountFilter(joinMultiFilter(nextAccounts));
                  }}
                  options={accountFilterOptions}
                  placeholder="All accounts"
                  emptyLabel="No accounts"
                  escapeFocusId={isAsOfReport ? "dialog-report-to" : "dialog-report-from"}
                />
              </Field>
            ) : null}
            {!isPurchaseChallanProfitability && !isYearlyReport && (isStockLedgerReport || isChallanRegister) ? (
              <>
                <Field label="Brand" id="dialog-report-brand">
                  <FormMultiSelect
                    id="dialog-report-brand"
                    values={parseMultiFilter(brandFilter)}
                    onChange={(nextBrands) => {
                      setBrandFilter(joinMultiFilter(nextBrands));
                      setCategoryFilter("");
                      setItemFilter("");
                    }}
                    options={stockReportBrands.map((brand) => ({ value: brand, label: brand }))}
                    placeholder="All brands"
                    emptyLabel="No brands"
                    escapeFocusId="dialog-report-category"
                  />
                </Field>
                <Field label="Category" id="dialog-report-category">
                  <FormMultiSelect
                    id="dialog-report-category"
                    values={parseMultiFilter(categoryFilter)}
                    onChange={(nextCategories) => {
                      setCategoryFilter(joinMultiFilter(nextCategories));
                      setItemFilter("");
                    }}
                    options={stockReportCategories.map((category) => ({ value: category, label: category }))}
                    placeholder="All categories"
                    emptyLabel="No categories"
                    escapeFocusId="dialog-report-item"
                  />
                </Field>
                <Field label="Item" id="dialog-report-item">
                  <FormMultiSelect
                    id="dialog-report-item"
                    values={parseMultiFilter(itemFilter)}
                    onChange={(nextItems) => setItemFilter(joinMultiFilter(nextItems))}
                    options={items.filter((item) => stockReportItemCodes.has(item.code)).map((item) => ({
                      value: item.code,
                      label: item.description,
                    }))}
                    placeholder="All items"
                    emptyLabel="No items"
                    escapeFocusId={
                      isStockLedgerReport
                        ? "dialog-report-location"
                        : isAsOfReport
                          ? "dialog-report-to"
                          : "dialog-report-from"
                    }
                  />
                </Field>
                {isStockLedgerReport ? <Field label="Location" id="dialog-report-location">
                  <FormMultiSelect
                    id="dialog-report-location"
                    values={parseMultiFilter(locationFilter)}
                    onChange={(nextLocations) => setLocationFilter(joinMultiFilter(nextLocations))}
                    options={[...new Set([...locations, ...movements.map((movement) => movement.location)])]
                      .sort((a, b) => a.localeCompare(b))
                      .map((location) => ({
                        value: location,
                        label: movements.some((movement) => movement.location === location)
                          ? location
                          : `${location} (No items)`,
                      }))}
                    placeholder="All locations"
                    emptyLabel="No locations"
                    escapeFocusId={isAsOfReport ? "dialog-report-to" : "dialog-report-from"}
                  />
                </Field> : null}
              </>
            ) : null}
            {!isPurchaseChallanProfitability && !isYearlyReport ? <div className={isChallanRegister ? "grid gap-4 sm:col-span-2 sm:grid-cols-2 xl:col-span-3" : "contents"}>
              {!isAsOfReport && !isPurchaseChallanProfitability ? (
                <Field label="Date from:" id="dialog-report-from" className={isChallanRegister ? "" : "sm:col-span-2"}>
                  <DatePicker
                    id="dialog-report-from"
                    value={from}
                    onChange={setFrom}
                    nextFocusId="dialog-report-to"
                  />
                </Field>
              ) : null}
              {!isPurchaseChallanProfitability ? <Field label={isAgingReport ? "Entries from" : isAsOfReport ? "As of date" : "Date to:"} id="dialog-report-to" className={isChallanRegister ? "" : "sm:col-span-2"}>
                <DatePicker
                  id="dialog-report-to"
                  value={to}
                  onChange={setTo}
                  nextFocusId="dialog-report-apply"
                />
              </Field> : null}
            </div> : null}
            {invalidDateRange ? (
              <p className="text-sm text-destructive sm:col-span-2">
                Start date must be on or before the end date.
              </p>
            ) : null}
            </FieldGroup>
          </div>
          <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t px-5 py-4">
            <Button
              variant="outline"
              onClick={() => {
                if (isYearlyReport) {
                  const criteria = yearlyReportCriteria(
                    reportMonthFromValue(karachiToday()) ||
                      karachiToday().slice(0, 7),
                  );
                  setFrom(criteria.from);
                  setTo(criteria.to);
                  return;
                }
                setPartyFilter("");
                setAccountFilter("");
                setItemFilter("");
                setLocationFilter("");
                setBrandFilter("");
                setCategoryFilter("");
                setChallanFilter("");
                setSalesChallansFilter([]);
                setPurchaseChallansFilter([]);
                setFrom("");
                setTo("");
                setFilter("");
              }}
            >
              Clear filters
            </Button>
            <Button
              id="dialog-report-apply"
              disabled={invalidDateRange || (isPurchaseChallanProfitability && !challanFilter)}
              onClick={() => {
                setAppliedCriteria({
                  from: isAsOfReport ? "" : from,
                  to,
                  filter,
                  party: partyFilter,
                  account: accountFilter,
                  item: itemFilter,
                  location: locationFilter,
                  brand: brandFilter,
                  category: categoryFilter,
                });
                setAppliedChallanNumber(challanFilter);
                setAppliedSalesChallans(salesChallansFilter);
                setAppliedPurchaseChallans(purchaseChallansFilter);
                setFilterDialogOpen(false);
              }}
            >
              Apply filters
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {appliedCriteria ? (
        <div className="flex flex-col gap-4">
        <Card className="min-w-0">
          <CardHeader className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1">
              <CardTitle className="text-base">{rows.length} result{rows.length === 1 ? "" : "s"}</CardTitle>
              <CardDescription className="mt-1">{caution}</CardDescription>
            </div>
            {!usesLedgerSummaryStyle && visibleFilters.length > 0 && (
              <section className="w-full shrink-0 border border-border bg-muted/20 sm:w-72" aria-label="Applied report filters">
                <h3 className="border-b border-border bg-muted/50 px-3 py-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  Applied filters
                </h3>
                <dl className="divide-y divide-border">
                  {visibleFilters.map((appliedFilter) => {
                    const separator = appliedFilter.indexOf(":");
                    const label = separator >= 0
                      ? appliedFilter.slice(0, separator)
                      : appliedFilter.startsWith("As of ") ? "As of" : "";
                    const value = separator >= 0
                      ? appliedFilter.slice(separator + 1).trim()
                      : appliedFilter.startsWith("As of ") ? appliedFilter.slice(6) : appliedFilter;
                    return (
                      <div key={appliedFilter} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3 px-3 py-2">
                        <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
                        <dd className="min-w-0 break-words text-sm font-medium text-foreground">{value}</dd>
                      </div>
                    );
                  })}
                </dl>
              </section>
            )}
          </CardHeader>
          <CardContent className="flex flex-col gap-4 px-4 pb-4 pt-0">
            {isYearlyReport ? (
              <div className="yearly-report-layout grid gap-4">
                <div className="yearly-report-month-bar flex flex-wrap items-center gap-3 rounded-md border border-primary/40 bg-primary/10 px-3 py-2">
                  <span className="text-sm font-semibold text-primary">Report month</span>
                  <FormSelect
                    id="yearly-report-month-number"
                    value={yearlySelectedMonthNumber}
                    onChange={(month) => changeYearlySelection(month, yearlySelectedYear)}
                    options={REPORT_MONTH_NAMES.map((label, index) => ({ value: String(index + 1).padStart(2, "0"), label }))}
                    placeholder="Month"
                    ariaLabel="Report month"
                    clearable={false}
                    triggerClassName="h-9 w-32 bg-background font-semibold"
                  />
                  <FormSelect
                    id="yearly-report-year"
                    value={yearlySelectedYear}
                    onChange={(year) => changeYearlySelection(yearlySelectedMonthNumber, year)}
                    options={yearlyYearOptions}
                    placeholder="Year"
                    ariaLabel="Report year"
                    clearable={false}
                    searchable
                    triggerClassName="h-9 w-28 bg-background font-semibold"
                  />
                </div>
                <div className="yearly-report-summary-grid">
                  <dl className="purchase-profit-summary yearly-report-summary" aria-label="Yearly position">
                  {printSummaryFigures.filter((figure) => !["Sales", "Gross Profit", "Expenses", "Net P/F"].includes(figure.label)).map((figure) => (
                    <div key={figure.label} className={figure.label === "Net PF" ? "yearly-report-net" : undefined}>
                      <dt>{figure.label}</dt>
                      <dd>{figure.value}</dd>
                    </div>
                  ))}
                  </dl>
                  <section className="yearly-report-metrics-table" aria-label="Selected month profitability">
                    <div className="yearly-report-metrics-heading">
                      <h3>Selected Month Profitability</h3>
                      <span className="yearly-report-metrics-sales">Sales: {money(yearlySales)}</span>
                    </div>
                    <Table managed={false} className="purchase-profit-screen-table yearly-report-screen-table">
                      <TableHeader><TableRow><TableHead>Measure</TableHead><TableHead>Amount</TableHead><TableHead>% of Sales</TableHead></TableRow></TableHeader>
                      <TableBody>
                        {yearlyProfitabilityRows.map(({ measure, amount, percent }, index) => (
                          <TableRow key={String(index)} className={measure === "Net P/F" ? "purchase-profit-total" : undefined}>
                            <TableCell>{measure}</TableCell>
                            <TableCell className="text-right tabular-nums">{money(amount)}</TableCell>
                            <TableCell className="text-right tabular-nums">{formatPercent(percent)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </section>
                </div>
                <div className="yearly-report-month-table overflow-x-auto">
                  <h3 className="mb-2 text-sm font-semibold text-foreground">Monthly</h3>
                  <Table managed={false} className="purchase-profit-screen-table yearly-report-screen-table">
                    <colgroup>
                      <col style={{ width: "34%" }} />
                      <col style={{ width: "33%" }} />
                      <col style={{ width: "33%" }} />
                    </colgroup>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Month</TableHead>
                        <TableHead>Total</TableHead>
                        <TableHead>Monthly</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {yearlyMonthlyRows.map((row, index) => (
                        <TableRow key={String(index)}>
                          <TableCell className="text-center">{String(row.Month ?? "")}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {typeof row.Total === "number" ? formatValue("Total", row.Total) : ""}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {typeof row.Monthly === "number" ? formatValue("Monthly", row.Monthly) : ""}
                          </TableCell>
                        </TableRow>
                      ))}
                      <TableRow className="purchase-profit-total yearly-report-total">
                        <TableCell>Total</TableCell>
                        <TableCell />
                        <TableCell className="text-right tabular-nums">
                          {formatValue("Monthly", yearlyMonthlyTotal)}
                        </TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>
                <section className="yearly-report-brand-table grid gap-2" aria-label="Stock by brand">
                  <h3 className="text-sm font-semibold text-foreground">Stock by Brand</h3>
                  <div className="overflow-x-auto">
                    <Table managed={false} className="purchase-profit-screen-table yearly-report-screen-table">
                      <TableHeader><TableRow><TableHead>Brand</TableHead><TableHead>Quantity</TableHead><TableHead>Stock Value</TableHead></TableRow></TableHeader>
                      <TableBody>
                        {yearlyBrandStock.length ? yearlyBrandStock.map((entry, index) => <TableRow key={String(index)}><TableCell>{entry.brand || "Unspecified"}</TableCell><TableCell className="text-right tabular-nums">{formatQuantity(entry.quantity)}</TableCell><TableCell className="text-right tabular-nums">{formatValue("Total", entry.amount)}</TableCell></TableRow>) : <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground">No stock</TableCell></TableRow>}
                        <TableRow className="purchase-profit-total yearly-report-brand-total"><TableCell>Total</TableCell><TableCell className="text-right tabular-nums">{formatQuantity(yearlyBrandStockTotals.quantity)}</TableCell><TableCell className="text-right tabular-nums">{formatValue("Total", yearlyBrandStockTotals.amount)}</TableCell></TableRow>
                      </TableBody>
                    </Table>
                  </div>
                </section>
              </div>
            ) : isAgingReport && agingReportData ? (() => {
              const agingColumns = ["Date", "Ref", "Chq", "Chq Dt", "Dr", "Cr", "Balance"];
              const renderAgingTable = (
                sectionTitle: string,
                sectionRows: ReportRow[],
                emptyText: string,
              ) => (
                <section className="grid gap-2" aria-label={sectionTitle}>
                  <h3 className="text-sm font-semibold text-foreground">{sectionTitle}</h3>
                  <div className="overflow-x-auto border border-border">
                    <Table managed={false} className="w-full">
                      <TableHeader>
                        <TableRow>
                          {agingColumns.map((column) => (
                            <TableHead
                              key={column}
                              className={`px-3 py-2 ${["Dr", "Cr", "Balance"].includes(column) ? "text-right" : ["Date", "Chq", "Chq Dt"].includes(column) ? "text-center" : "text-left"}`}
                            >
                              {column}
                            </TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {sectionRows.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={agingColumns.length} className="py-5 text-center text-muted-foreground">
                              {emptyText}
                            </TableCell>
                          </TableRow>
                        ) : (
                          sectionRows.map((row, rowIndex) => {
                            if (row.__isAgingPartyHeader) {
                              const partyLabel = String(row.Date ?? "");
                              const partyTarget = resolveReportCellTarget("Party", partyLabel, row);
                              return (
                                <TableRow key={rowIndex} className="bg-muted/50 font-semibold">
                                  <TableCell colSpan={agingColumns.length} className="px-3 py-2 text-left">
                                    {partyTarget ? renderInspectLink(partyLabel, partyTarget) : partyLabel}
                                  </TableCell>
                                </TableRow>
                              );
                            }
                            return (
                              <TableRow
                                key={rowIndex}
                                className={[
                                  row.__isAgingOpeningRow ? "bg-muted/40 font-semibold [&>td]:border-t [&>td]:border-t-foreground/30" : "",
                                  row.__isAgingBillRow ? "bg-muted/20 font-semibold" : "",
                                  row.__isSettled && !row.__isCashReceipt ? "text-muted-foreground" : "",
                                ].filter(Boolean).join(" ") || undefined}
                              >
                                {agingColumns.map((column) => {
                                  const val = row[column];
                                  const isMoney = ["Dr", "Cr", "Balance"].includes(column);
                                  const isDateCol = column === "Date" || column === "Chq Dt";
                                  const cellTarget = resolveReportCellTarget(column, val, row);
                                  return (
                                    <TableCell
                                      key={column}
                                      className={`px-3 py-2 ${isMoney ? "text-right tabular-nums" : isDateCol || column === "Chq" ? "text-center tabular-nums" : "text-left"}`}
                                    >
                                      {typeof val === "number"
                                        ? row.__isAgingOpeningRow && val === 0
                                          ? money(0)
                                          : formatValue(column, val)
                                        : isDateCol && typeof val === "string" && /^\d{4}-\d{2}-\d{2}/.test(val)
                                          ? formatDate(val)
                                          : cellTarget
                                            ? renderInspectLink(String(val ?? ""), cellTarget)
                                            : String(val ?? "")}
                                    </TableCell>
                                  );
                                })}
                              </TableRow>
                            );
                          })
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </section>
              );
              return (
                <div className="grid gap-5">
                  {visibleFilters.length > 0 && (
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5" aria-label="Applied report filters">
                      {visibleFilters.map((appliedFilter) => {
                        const separator = appliedFilter.indexOf(":");
                        const label = separator >= 0 ? appliedFilter.slice(0, separator) : appliedFilter.startsWith("As of ") ? "As of" : "";
                        const value = separator >= 0 ? appliedFilter.slice(separator + 1).trim() : appliedFilter.startsWith("As of ") ? appliedFilter.slice(6) : appliedFilter;
                        return (
                          <span key={appliedFilter} className="inline-flex max-w-full items-center gap-1.5 border border-primary/30 bg-primary/10 px-2 py-1 text-xs text-foreground">
                            {label ? <span className="font-bold text-primary">{label}</span> : null}
                            <span className="break-words">{value}</span>
                          </span>
                        );
                      })}
                    </div>
                  )}
                  {renderAgingTable("Aging Report", agingReportData.agingRows, "No aging entries match the selected filters.")}
                  {agingReportData.summaryFigures.length > 0 && (
                    <section className="flex flex-wrap gap-6 border-t border-border pt-3" aria-label="Aging summary">
                      {agingReportData.summaryFigures.map((figure) => (
                        <div key={figure.label} className="grid gap-0.5">
                          <span className="text-xs font-semibold text-muted-foreground">{figure.label}</span>
                          <span className="text-sm font-bold tabular-nums text-foreground">{figure.value}</span>
                        </div>
                      ))}
                    </section>
                  )}
                </div>
              );
            })() : isPurchaseChallanProfitability && appliedChallanNumber ? (() => {
              const purchaseRows = rows.filter((row) => !row["Sale Bill #"]);
              const saleRows = rows.filter((row) => row["Sale Bill #"]);
              const purchaseColumns = ["Item Code", "Description", "Qty", "Cost Price", "Amount", "Bal. Qty", "Balance Amount"];
              const saleColumns = ["Sale Bill #", "Party", "Item Code", "Description", "Qty", "Sale Price", "Amount"];
              const columnWidths = { "Item Code": "8.5%", Description: "24.5%", Qty: "7%", "Cost Price": "11.5%", Amount: "17%", "Bal. Qty": "12.5%", "Balance Amount": "19%", "Sale Bill #": "8.5%", Party: "20.5%", "Sale Price": "14%" };
              const renderRows = (sectionRows: ReportRow[], sectionColumns: string[]) => sectionRows.map((row, index) => <TableRow key={String(index)}>{sectionColumns.map((column) => {
          const value = column === "Bal. Qty" ? row["Balance Qty"] : column === "Description" ? [row.Brand, row.Category, row.Item ?? row.Description].filter((part) => String(part ?? "").trim()).join(" ") : row[column];
                const cellTarget = resolveReportCellTarget(column, value, row);
                return <TableCell key={column} className={`${column === "Qty" || column === "Bal. Qty" ? "text-center tabular-nums" : isNumericColumn(column) ? "text-right tabular-nums" : "text-center"}`}>{typeof value === "number" ? formatValue(column, value) : cellTarget ? renderInspectLink(String(value ?? ""), cellTarget) : String(value ?? "")}</TableCell>;
              })}</TableRow>);
              const table = (sectionColumns: string[], body: React.ReactNode) => <Table managed={false} className="purchase-profit-screen-table"><colgroup>{sectionColumns.map((column) => <col key={column} style={{ width: columnWidths[column as keyof typeof columnWidths] ?? "20.5%" }} />)}</colgroup><TableHeader><TableRow>{sectionColumns.map((column) => <TableHead key={column}>{column}</TableHead>)}</TableRow></TableHeader><TableBody>{body}</TableBody></Table>;
              const totalCellClass = "text-right tabular-nums";
              const totalQtyCellClass = "text-center tabular-nums";
              const purchaseTotalCells = <TableRow className="purchase-profit-total"><TableCell>Total:</TableCell><TableCell /><TableCell className={totalQtyCellClass}>{formatValue("Qty", purchaseReportTotals.purchaseQty)}</TableCell><TableCell /><TableCell className={totalCellClass}>{formatValue("Amount", purchaseReportTotals.purchase)}</TableCell><TableCell /><TableCell className={totalCellClass}>{formatValue("Balance Amount", purchaseReportTotals.balance)}</TableCell></TableRow>;
              const saleTotalCells = <TableRow className="purchase-profit-total"><TableCell>Total:</TableCell><TableCell /><TableCell /><TableCell /><TableCell className={totalQtyCellClass}>{formatValue("Qty", purchaseReportTotals.soldQty)}</TableCell><TableCell /><TableCell className={totalCellClass}>{formatValue("Amount", purchaseReportTotals.sold)}</TableCell></TableRow>;
              return <div className="grid gap-4">
                {visibleFilters.length > 0 && (
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5" aria-label="Applied report filters">
                    {visibleFilters.map((appliedFilter) => {
                      const separator = appliedFilter.indexOf(":");
                      const label = separator >= 0 ? appliedFilter.slice(0, separator) : "";
                      const value = separator >= 0 ? appliedFilter.slice(separator + 1).trim() : appliedFilter;
                      return (
                        <span key={appliedFilter} className="inline-flex max-w-full items-center gap-1.5 border border-primary/30 bg-primary/10 px-2 py-1 text-xs text-foreground">
                          {label ? <span className="font-bold text-primary">{label}</span> : null}
                          <span className="break-words">
                            {label === "Challan" && inspectChallanMap.has(appliedChallanNumber)
                              ? renderInspectLink(value, { kind: "challan", number: appliedChallanNumber })
                              : value}
                          </span>
                        </span>
                      );
                    })}
                  </div>
                )}
                <div className="grid gap-5">
                  {table(purchaseColumns, <>{renderRows(purchaseRows, purchaseColumns)}{purchaseTotalCells}</>)}
                  {table(saleColumns, <>{saleRows.length ? renderRows(saleRows, saleColumns) : <TableRow><TableCell colSpan={saleColumns.length} className="py-5 text-center text-muted-foreground">No sale challans contain these items.</TableCell></TableRow>}{saleTotalCells}</>)}
                </div>
                <dl className="purchase-profit-summary">{printSummaryFigures.map((figure) => <div key={figure.label}><dt>{figure.label}</dt><dd>{figure.value}</dd></div>)}</dl>
              </div>;
            })() : <div className="overflow-x-auto">
              <Table
                className={`min-w-3xl ${reportName === "Party Wise Item Detail" ? "party-item-detail-table" : reportName === "Parchi Statement" ? "parchi-statement-table" : ""} ${isStockLedgerReport ? "[&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide" : ""}`}
                filterable={false}
                sorting={reportName !== "Trial Balance" && !isAccountActivityReport}
                groupStartIndices={reportName === "Party Ledger" || reportName === "Stock Ledger"
                  ? screenRows.flatMap((row, index) => row.__isOpeningBalanceRow || index === 0 ? [index] : [])
                  : []}
                sortWithinSingleGroup={reportName === "Stock Ledger Item Wise" || reportName === "Party Ledger"}
                sortGroupsByColumn={reportName === "Party Ledger" ? "Party" : undefined}
                preserveOrder={reportName === "Party Wise Item Detail" || reportName === "Parchi Statement"}
                suppressRepeatedColumns={reportName === "Stock Ledger"
                    ? ["Brand", "Category", "Item"]
                    : reportName === "Stock Ledger Item Wise"
                      ? ["Brand", "Category"]
                      : []
                }
                toolbarStart={usesLedgerSummaryStyle && visibleFilters.length > 0 ? (
                  <div className="flex min-w-0 flex-1 flex-wrap gap-1.5" aria-label="Applied report filters">
                    {visibleFilters.map((appliedFilter) => {
                      const separator = appliedFilter.indexOf(":");
                      const label = separator >= 0
                        ? appliedFilter.slice(0, separator)
                        : appliedFilter.startsWith("As of ") ? "As of" : "";
                      const value = separator >= 0
                        ? appliedFilter.slice(separator + 1).trim()
                        : appliedFilter.startsWith("As of ") ? appliedFilter.slice(6) : appliedFilter;
                      return (
                        <span key={appliedFilter} className="inline-flex max-w-full items-center gap-1.5 border border-primary/30 bg-primary/10 px-2 py-1 text-xs text-foreground">
                          {label ? <span className="font-bold text-primary">{label}</span> : null}
                          <span className="break-words">
                            {label === "Challan" && inspectChallanMap.has(appliedChallanNumber)
                              ? renderInspectLink(value, { kind: "challan", number: appliedChallanNumber })
                              : value}
                          </span>
                        </span>
                      );
                    })}
                  </div>
                ) : undefined}
              >
                <TableHeader>
                  {isAccountActivityReport ? (
                    <>
                      <TableRow>
                        {columns
                          .filter((column) => !ACCOUNT_ACTIVITY_HEADER_GROUPS.some((group) => group.columns.includes(column)))
                          .map((column) => (
                            <TableHead
                              rowSpan={2}
                              className={`px-4 py-3 ${isNumericColumn(column) || column === "Location" ? "text-center" : ""}`}
                              key={column}
                            >
                              {column}
                            </TableHead>
                          ))}
                        {ACCOUNT_ACTIVITY_HEADER_GROUPS.map((group) => (
                          <TableHead
                            colSpan={group.columns.length}
                            className="px-4 py-3 text-center"
                            key={group.label}
                          >
                            {group.label}
                          </TableHead>
                        ))}
                      </TableRow>
                      <TableRow>
                        {ACCOUNT_ACTIVITY_HEADER_GROUPS.flatMap((group) =>
                          group.columns.map((column, index) => (
                            <TableHead
                              className={`px-4 py-2 text-center ${isNumericColumn(column) ? "tabular-nums" : ""}`}
                              key={column}
                            >
                              {group.labels[index]}
                            </TableHead>
                          )),
                        )}
                      </TableRow>
                    </>
                  ) : (
                    <TableRow>
                      {columns.map((column) => (
                        <TableHead className={`px-4 py-3 ${isNumericColumn(column) || column === "Location" ? "text-center" : ""}`} key={column}>
                          {column}
                        </TableHead>
                      ))}
                    </TableRow>
                  )}
                </TableHeader>
                <TableBody>
                  {screenRows.map((row, index) => {
                    const showTrialBalanceBreak =
                      reportName === "Trial Balance" &&
                      typeof row.__depth === "number" &&
                      row.__depth === 0 &&
                      !row.__isTrialBalanceParentTotal &&
                      secondTrialBalanceMainParentIndex >= 0 &&
                      index >= secondTrialBalanceMainParentIndex;
                    const isTrialBalanceBlankParent =
                      reportName === "Trial Balance" &&
                      Number(row.__hasChildren) > 0 &&
                      !trialBalanceRowHasValues(row);
                    return (
                    <Fragment key={index}>
                      {showTrialBalanceBreak && (
                        <TableRow className="trial-balance-break-row" aria-hidden="true">
                          <TableCell colSpan={columns.length} />
                        </TableRow>
                      )}
                      <TableRow
                      data-group-start={row.__isOpeningBalanceRow ? "true" : undefined}
                      data-summary-group-end={["Stock Ledger", "Stock Ledger Item Wise", "Stock Valuation Summary", "Party Ledger"].includes(reportName) && row.__isTotalRow ? "true" : undefined}
                      className={[row.__isAccountActivityTotal ? "bg-muted/30 font-bold" : row.__isPartyTypeTotal ? "bg-transparent font-bold [&>td]:!border-0 [&>td]:!pt-1 [&>td]:!pb-2" : row.__isTotalRow
                        ? reportName === "Party Ledger"
                          ? "report-party-total bg-transparent font-bold"
                          : "bg-transparent"
                        : row.__isOpeningBalanceRow ? reportName === "Parchi Statement" ? "parchi-opening-row bg-muted/40 font-bold" : "bg-muted/40 font-bold [&>td]:border-t-2 [&>td]:border-t-foreground/30 [&>td]:pt-4" : "", trialBalanceRowClassName(row, index)].filter(Boolean).join(" ") || undefined}
                    >
                      {row.__isPartyTypeTotal ? columns.map((column, columnIndex) => columnIndex === 0 ? <TableCell key={column} colSpan={Math.max(1, columns.length - 2)} className="!border-0 px-4 py-1 font-bold">{row.__partyTotalLabel}</TableCell> : column === "Quantity" || column === "Amount" ? <TableCell key={column} className="!border-0 px-4 py-1 text-center font-bold tabular-nums">{formatValue(column, Number(row[column] ?? 0))}</TableCell> : null) : columns.map((column, columnIndex) => {
                        if (isTrialBalanceBlankParent && columnIndex > 0) return null;
                        const totalLabelSpan = row.__isTotalRow
                          ? columns.findIndex((candidate) => reportName === "Party Ledger" ? candidate === "Debit" : reportName === "Stock Valuation Summary" ? candidate === "Quantity" : reportName === "Stock Ledger" ? candidate === "Quantity In" : ["Balance Qty", "Cost Price", "Amount"].includes(candidate))
                          : -1;
                        if (row.__isTotalRow && columnIndex > 0 && columnIndex < totalLabelSpan) return null;
                        if (row.__isTotalRow && columnIndex === 0) {
                          return (
                            <TableCell key={column} colSpan={Math.max(1, totalLabelSpan)} className="border-0 px-4 py-2">
                              {reportName === "Party Ledger" ? "Party Total:" : "Item Total:"}
                            </TableCell>
                          );
                        }
                        if (reportName === "Trial Balance" && column === "Account") {
                          const accountCode = String(row.__accountCode ?? "");
                          const depth = typeof row.__depth === "number" ? Math.max(0, row.__depth) : null;
                          const hasChildren = Number(row.__hasChildren) > 0;
                          const collapsed = collapsedTrialAccounts.has(accountCode);
                          const label = String(row[column] ?? "");
                          const record = accounts.find((account) => account.code === accountCode);
                          if (row.__isTrialBalanceParentTotal) {
                            return (
                              <TableCell key={column} className="px-4 py-3 align-top">
                                <span
                                  className="font-bold"
                                  style={{ paddingLeft: `${(depth ?? 0) * 18}px` }}
                                >
                                  {label}
                                </span>
                              </TableCell>
                            );
                          }
                          if (depth === null) {
                            return (
                              <TableCell key={column} className="px-4 py-3 align-top font-semibold">
                                {label}
                              </TableCell>
                            );
                          }
                          return (
                            <TableCell
                              key={column}
                              colSpan={isTrialBalanceBlankParent ? columns.length : undefined}
                              className="px-4 py-3 align-top"
                            >
                              <div
                                className="flex min-w-40 items-center gap-1"
                                style={{ paddingLeft: `${depth * 18}px` }}
                              >
                                {depth > 0 ? (
                                  <Mdl2Icon
                                    name="cornerDownRight"
                                    className="size-4 shrink-0 text-muted-foreground"
                                  />
                                ) : null}
                                {hasChildren ? (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    className="size-7 shrink-0"
                                    aria-label={`${collapsed ? "Expand" : "Collapse"} ${label}`}
                                    aria-expanded={!collapsed}
                                    onClick={() =>
                                      setCollapsedTrialAccounts((current) => {
                                        const next = new Set(current);
                                        if (next.has(accountCode)) next.delete(accountCode);
                                        else next.add(accountCode);
                                        return next;
                                      })
                                    }
                                  >
                                    <Mdl2Icon name={collapsed ? "chevronRight" : "chevronDown"} />
                                  </Button>
                                ) : null}
                                {record && canOpenAccounts ? (
                                  renderInspectLink(
                                    label,
                                    { kind: "account", code: record.code },
                                    hasChildren ? "min-w-0 font-semibold" : "min-w-0",
                                  )
                                ) : (
                                  <span className={hasChildren ? "min-w-0 font-semibold" : "min-w-0"}>
                                    {label}
                                  </span>
                                )}
                              </div>
                            </TableCell>
                          );
                        }
                        const value = row[column];
                        const partyItemReferences = reportName === "Party Ledger" && column === "Description"
                          ? parseReportItemReferences(row.__itemRefs)
                          : [];
                        const reference =
                          typeof value === "string" && column === "Item"
                            ? (() => {
                                const record = items.find(
                                  (item) =>
                                    value === item.code ||
                                    value.endsWith(`(${item.code})`) ||
                                    (isStockLedgerReport && value === item.description),
                                );
                                return record
                                  ? {
                                      code: record.code,
                                      description: isStockLedgerReport
                                        ? record.description
                                        : `${record.description} · ${record.unit}`,
                                      destination: "items" as const,
                                      enabled: canOpenItems,
                                      showCode: !isStockLedgerReport,
                                    }
                                  : null;
                              })()
                            : typeof value === "string" && column === "Account"
                              ? (() => {
                                  const record = accounts.find(
                                    (account) => account.code === value,
                                  );
                                  return record
                                    ? {
                                        code: record.code,
                                        description: record.description,
                                        destination: "accounts" as const,
                                        enabled: canOpenAccounts,
                                        showCode: true,
                                      }
                                    : null;
                                })()
                              : typeof value === "string" && column === "Bank"
                                ? (() => {
                                    const record = accounts.find(
                                      (account) => account.code === value,
                                    );
                                    return record
                                      ? {
                                          code: record.code,
                                          description: record.description,
                                          destination: "accounts" as const,
                                          enabled: canOpenAccounts,
                                          showCode: true,
                                        }
                                      : null;
                                  })()
                                : null;
                        return (
                          <TableCell
                          className={`px-4 py-3 align-top ${(["Brand", "Category", "Item", "Description"].includes(column) && !value) ? "border-0" : ""} ${reportName === "Party Wise Item Detail" || isNumericColumn(column) || column === "Location" || reportName === "Party Ledger" && ["Date", "Cheque number"].includes(column) ? "text-center" : ""} ${isNumericColumn(column) ? "tabular-nums" : ""} ${row.__isRunningBalanceRow && column === "Amount" ? "parchi-running-amount font-bold" : ""} ${row.__isTotalRow ? "border-0 font-bold" : ""}`}
                            key={column}
                          >
                            {partyItemReferences.length ? (
                              <div className="flex min-w-32 flex-col items-start gap-0.5">
                                {partyItemReferences.map((itemReference, itemIndex) => (
                                  <div key={`${itemReference.code}-${itemIndex}`} className="flex flex-col items-start gap-0.5">
                                    {canOpenItems && itemReference.code ? (
                                      renderInspectLink(
                                        `${itemReference.label}${itemReference.unit ? ` · ${itemReference.unit}` : ""}`,
                                        { kind: "item", code: itemReference.code },
                                        "font-medium",
                                      )
                                    ) : <span className="font-medium">{itemReference.label}{itemReference.unit ? ` · ${itemReference.unit}` : ""}</span>}
                                    {itemReference.code && <span className="text-xs leading-relaxed text-muted-foreground">Code: {itemReference.code}</span>}
                                  </div>
                                ))}
                              </div>
                            ) : reference ? (
                              <div className="flex min-w-32 flex-col items-start gap-0.5">
                                {reference.enabled ? (
                                  renderInspectLink(
                                    reference.description,
                                    reference.destination === "items"
                                      ? { kind: "item", code: reference.code }
                                      : { kind: "account", code: reference.code },
                                    "font-medium",
                                  )
                                ) : (
                                  <span className="font-medium">{reference.description}</span>
                                )}
                                {reference.showCode && <span className="text-xs leading-relaxed text-muted-foreground">
                                  Code: {reference.code}
                                </span>}
                              </div>
                            ) : (["Stock Ledger Item Wise", "Stock Valuation Summary"].includes(reportName) && column === "Discount %" || ["Party Wise Item Detail", "Sales Profitability Report"].includes(reportName) && column.endsWith("%")) && typeof value === "number" ? (
                              <span className="tabular-nums">
                                {formatPercent(value)}
                              </span>
                            ) : typeof value === "number" ? (
                              reportName === "Trial Balance" &&
                              !row.__isTrialBalanceParentTotal &&
                              row.Account !== "Total" &&
                              value === 0 ? (
                                <span className="text-muted-foreground/45 tabular-nums">—</span>
                              ) : (
                                <span className="tabular-nums">
                                  {formatValue(column, value)}
                                </span>
                              )
                            ) : (
                              typeof value === "string" && /date/i.test(column) && /^\d{4}-\d{2}-\d{2}/.test(value)
                                ? formatDate(value)
                                : (() => {
                                    const cellTarget = resolveReportCellTarget(column, value, row);
                                    return cellTarget ? renderInspectLink(String(value), cellTarget) : value;
                                  })()
                            )}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                    </Fragment>
                    );
                  })}
                  {!rows.length && (
                    <TableRow>
                      <TableCell
                        colSpan={columns.length}
                        className="h-20 text-center text-muted-foreground"
                      >
                        No records match this report and filter.
                      </TableCell>
                    </TableRow>
                  )}
                  {isSalesProfitReport && <TableRow data-summary-row="true" className="bg-muted/30 font-bold [&>td]:border [&>td]:border-border">
                    <TableCell>Master totals</TableCell>
                    <TableCell className="text-center tabular-nums">Purchase amount: {formatValue("Amount", salesProfitTotals.purchaseAmount)}</TableCell>
                    <TableCell className="text-center tabular-nums">Sale amount: {formatValue("Amount", salesProfitTotals.saleAmount)}</TableCell>
                    <TableCell className="text-center tabular-nums">Profit: {formatValue("Amount", salesProfitTotals.profit)}</TableCell>
                    <TableCell colSpan={2} className="text-center tabular-nums">Profit %: {formatPercent(salesProfitPercent)}</TableCell>
                  </TableRow>}
                  {(hasMultipleStockItems || reportName === "Stock Ledger Item Wise") && reportFigures && (
                    <TableRow data-summary-row="true" className="bg-transparent">
                      {columns.map((column, index) => {
                        const figure = reportFigures.find((entry) => entry.label === column);
                        const averageCost = reportFigures.find((entry) => entry.label === "Average Cost Price");
                        const firstTotalColumn = columns.findIndex((candidate) => ["Balance Qty", "Cost Price", "Amount"].includes(candidate));
                        if (index > 0 && index < firstTotalColumn) return null;
                        return (
                          <TableCell
                            key={column}
                            colSpan={index === 0 ? Math.max(1, firstTotalColumn) : undefined}
                            className={`border-x-0 border-b-0 border-t-2 border-t-foreground/30 px-4 py-2 ${isNumericColumn(column) ? "text-center tabular-nums font-bold" : ""}`}
                          >
                            {figure ? `${formatValue(column, figure.value)}${column === "Discount %" ? "%" : ""}` : column === "Cost Price" && averageCost ? formatValue(column, averageCost.value) : ""}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>}
            {reportName === "Trial Balance" && trialBalanceSummaryFigures.length > 0 && (
              <section className="trial-balance-summary" aria-label="Summary quantities">
                <h3>Summary quantities</h3>
                <dl>
                  {trialBalanceSummaryFigures.map((figure) => (
                    <div key={figure.label}>
                      <dt>{figure.label}</dt>
                      <dd>{figure.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}
          </CardContent>
        </Card>
        </div>
      ) : null}
      <PrintDocument
        company={company}
        logo={logo}
        title={reportName}
        subtitle={printSubtitle}
        columns={printableColumns}
        rows={printRows}
        yearlyTables={yearlyPrintTables}
        numericColumns={printableColumns.filter(isNumericColumn)}
        reportLayout
        reportFilters={reportPrintFilters}
        summaryFigures={printSummaryFigures}
        rowClassNames={printRowClassNames}
        pageSize={quantityOnlyPrint ? "narrow" : undefined}
      />
      <PrintPreviewDialog
        open={printPreviewOpen}
        onOpenChange={setPrintPreviewOpen}
        onPrint={requestPrint}
        onExportPdf={() => exportPdf()}
        pdfExporting={pdfExporting}
        company={company}
        logo={logo}
        title={reportName}
        subtitle={undefined}
        columns={printableColumns}
        rows={printRows}
        yearlyTables={yearlyPrintTables}
        numericColumns={printableColumns.filter(isNumericColumn)}
        reportLayout
        compactTable={compactReportTable}
        reportFilters={reportPrintFilters}
        summaryFigures={printSummaryFigures}
        rowClassNames={printRowClassNames}
        pageSize={quantityOnlyPrint ? "narrow" : undefined}
      />
    </section>
  );
}

function buildReport(
  name: string,
  data: {
    challans: Challan[];
    items: Item[];
    accounts: Account[];
    movements: StockMovement[];
    pendingGoods: PendingGood[];
    cheques: Cheque[];
    vouchers: Voucher[];
  },
  from: string,
  to: string,
  filter: string,
  partyFilter = "",
  accountFilter = "",
  itemFilter = "",
  locationFilter = "",
  brandFilter = "",
  categoryFilter = "",
  selectedChallanNumber = "",
): ReportRow[] {
  const { challans, items, accounts, movements, pendingGoods, cheques, vouchers } =
    data;
  const dated = (date: string) =>
    (!from || date >= from) && (!to || date <= to);
  const beforeFrom = (date: string) => Boolean(from) && date < from;
  const throughTo = (date: string) => !to || date <= to;
  const filterTerm = filter.trim().toLocaleLowerCase();
  const has = (value: unknown) =>
    String(value ?? "")
      .toLocaleLowerCase()
      .includes(filterTerm);
  const accountDescription = (code: string) =>
    accounts.find((account) => account.code === code)?.description ??
    code.replace(/^Party: /, "");
  const pendingParty = (movement: StockMovement) => {
    if (movement.type !== "PENDING GOODS") return "";
    const id = movement.document.replace(/^PENDING-/, "");
    return pendingGoods.find((record) => String(record.id) === id)?.partyName ?? "";
  };
  const partyFilterValues = parseMultiFilter(partyFilter);
  const accountFilterValues = parseMultiFilter(accountFilter);
  const itemFilterSet = new Set(parseMultiFilter(itemFilter));
  const locationFilterSet = new Set(parseMultiFilter(locationFilter));
  const brandFilterSet = new Set(parseMultiFilter(brandFilter));
  const categoryFilterSet = new Set(parseMultiFilter(categoryFilter));
  const selectedAccountCodes = accountFilterValues.length
    ? (() => {
        const codes = new Set<string>();
        for (const code of accountFilterValues) {
          for (const descendant of accountDescendantCodes(accounts, code)) {
            codes.add(descendant);
          }
        }
        return codes;
      })()
    : null;
  const docs = challans.filter(
    (row) =>
      dated(row.date) &&
      has(
        `${row.number} ${row.party} ${accountDescription(row.party)} ${row.location} ${row.lines.map((line) => `${line.itemCode} ${line.itemLabel ?? ""} ${items.find((item) => item.code === line.itemCode)?.description ?? ""}`).join(" ")}`,
      ),
  );
  if (name === "Purchase Challan Profitability") {
    const purchase = challans.find((challan) => challan.number === selectedChallanNumber && challan.type === "PURCHASE");
    if (!purchase) return [];
    const salesByItem = new Map<string, Array<{ challan: Challan; quantity: number; amount: number; brand: string; category: string; party: string }>>();
    for (const sale of challans.filter((challan) => challan.type === "SALE" && challan.date >= purchase.date)) {
      for (const line of sale.lines) {
        const matches = purchase.lines.some((purchaseLine) => purchaseLine.itemCode === line.itemCode);
        if (!matches) continue;
        const list = salesByItem.get(line.itemCode) ?? [];
        list.push({
          challan: sale,
          quantity: line.quantity,
          amount: line.amount,
          brand: line.brand,
          category: line.category,
          party: accountDescription(sale.party),
        });
        salesByItem.set(line.itemCode, list);
      }
    }
    const purchaseRows: ReportRow[] = [];
    const saleRows: ReportRow[] = [];
    for (const line of purchase.lines) {
      const item = items.find((record) => record.code === line.itemCode);
      const description = item?.description ?? line.itemLabel ?? line.itemCode;
      const brand = line.brand?.trim() || item?.brands?.[0] || "";
      const category = line.category?.trim() || item?.categories?.[0] || "";
      const sales = salesByItem.get(line.itemCode) ?? [];
      const qtySold = sales.reduce((sum, sale) => sum + sale.quantity, 0);
      const balanceQty = line.quantity - qtySold;
      const cost = line.purchaseRate || line.rate;
      purchaseRows.push({
        "Item Code": line.itemCode,
        Brand: brand,
        Category: category,
        Description: description,
        Qty: line.quantity,
        "Cost Price": cost,
        Amount: line.quantity * cost,
        "Balance Qty": balanceQty,
        "Balance Amount": balanceQty * cost,
      });
      for (const sale of sales) saleRows.push({
        "Sale Bill #": sale.challan.number,
        Party: sale.party,
        "Item Code": line.itemCode,
        Brand: sale.brand?.trim() || brand,
        Category: sale.category?.trim() || category,
        Description: description,
        Qty: sale.quantity,
        "Cost Price": cost,
        "Sale Price": sale.amount / (sale.quantity || 1),
        Amount: sale.amount,
        "Balance Qty": "",
        "Balance Amount": "",
      });
    }
    saleRows.sort((a, b) =>
      String(a["Sale Bill #"] ?? "").localeCompare(String(b["Sale Bill #"] ?? ""), undefined, { numeric: true }));
    return [...purchaseRows, ...saleRows];
  }
  if (name === "Yearly Report") {
    const monthKey =
      reportMonthFromValue(from) ||
      reportMonthFromValue(to) ||
      reportMonthFromValue(karachiToday());
    if (!monthKey) return [];
    const yearString = monthKey.slice(0, 4);
    const accountsByCode = new Map(accounts.map((account) => [account.code, account]));
    const salesParties = new Set(
      challans.filter((challan) => challan.type === "SALE").map((challan) => challan.party),
    );
    const purchaseParties = new Set(
      challans.filter((challan) => challan.type === "PURCHASE").map((challan) => challan.party),
    );
    const classifiedAccounts = accounts.map((account) => {
      const pathParts: string[] = [];
      const seen = new Set<string>();
      let current: Account | undefined = account;
      let partyGroup = false;
      while (current && !seen.has(current.code)) {
        seen.add(current.code);
        const label = current.description.trim().toLowerCase();
        if (label === "party" || label === "parties") partyGroup = true;
        pathParts.push(label);
        current = current.parentCode ? accountsByCode.get(current.parentCode) : undefined;
      }
      const pathText = pathParts.join(" ");
      const own = account.description.trim().toLowerCase();
      const code = account.code.trim().toUpperCase();
      const receivable =
        /receiv|reciev|debtor|customer/.test(pathText) ||
        own === "ar" || own === "a/r" || pathText.includes("a/r");
      const payable =
        /payable|creditor|supplier|vender|vendor/.test(pathText) ||
        own === "ap" || own === "a/p" || pathText.includes("a/p");
      let kind: 1 | -1 | 0 = receivable ? 1 : payable ? -1 : 0;
      if (!kind) {
        if (code.startsWith("CUS") || code.startsWith("CUST")) kind = 1;
        else if (code.startsWith("SUP") || code.startsWith("VEND") || code.startsWith("VEN")) kind = -1;
        else if (partyGroup) {
          if (salesParties.has(account.code) && !purchaseParties.has(account.code)) kind = 1;
          else if (purchaseParties.has(account.code) && !salesParties.has(account.code)) kind = -1;
        }
      }
      return { account, kind, partyGroup };
    });
    const purchaseAccount =
      accounts.find((account) => /purchase/i.test(account.description))?.code ?? "Purchases";
    const salesAccount =
      accounts.find((account) => /\bsales\b/i.test(account.description))?.code ?? "Sales Revenue";
    const balanceAsOf = (account: Account, asOf: string) => {
      let balance = account.openingBalanceSide === "CREDIT"
        ? -account.openingBalance
        : account.openingBalance;
      for (const voucher of vouchers) {
        if (voucher.date > asOf) continue;
        for (const line of voucher.lines) {
          if (line.accountCode === account.code) balance += line.debit - line.credit;
        }
      }
      for (const challan of challans) {
        if (challan.voucherNumber || challan.date > asOf) continue;
        if (account.code === purchaseAccount && challan.type === "PURCHASE") balance += challan.total;
        if (account.code === salesAccount && challan.type === "SALE") balance -= challan.total;
        if (challan.party === account.code) {
          balance += challan.type === "PURCHASE" ? -challan.total : challan.total;
        }
      }
      for (const cheque of cheques) {
        if (
          cheque.status !== "CLEARED" ||
          !["PAYMENT", "RECEIPT"].includes(cheque.direction) ||
          !cheque.clearedDate ||
          cheque.clearedDate > asOf
        ) continue;
        if (cheque.direction === "PAYMENT" && cheque.party === account.code) balance += cheque.amount;
        else if (cheque.direction === "RECEIPT" && cheque.party === account.code) balance -= cheque.amount;
        else if (cheque.direction === "PAYMENT" && cheque.bankAccountCode === account.code) balance -= cheque.amount;
        else if (cheque.direction === "RECEIPT" && cheque.bankAccountCode === account.code) balance += cheque.amount;
      }
      return balance;
    };
    const stockByBrandAsOf = (asOf: string) => {
      const sorted = movements
        .filter((movement) => movement.date <= asOf)
        .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
      const queues = new Map<string, Array<{ qty: number; cost: number; brand: string }>>();
      const transferCosts = new Map<string, number>();
      for (const movement of sorted) {
        const key = `${movement.itemCode}\u0000${movement.location}`;
        const queue = queues.get(key) ?? [];
        queues.set(key, queue);
        if (movement.quantity > 0) {
          const sourceChallan = challans.find((challan) => challan.number === movement.document);
          const sourceLine = sourceChallan?.lines.find((line) => line.itemCode === movement.itemCode);
          const item = items.find((record) => record.code === movement.itemCode);
          const transferKey = `${movement.document}\u0000${movement.itemCode}`;
          const cost =
            movement.rate > 0
              ? movement.rate
              : movement.type === "TRANSFER IN"
                ? (transferCosts.get(transferKey) ?? item?.purchaseRate ?? 0)
                : (sourceLine?.purchaseRate ?? sourceLine?.rate ?? item?.purchaseRate ?? 0);
          const brand = (
            sourceLine?.brand ||
            movement.brand ||
            item?.brands?.[0] ||
            ""
          ).trim();
          queue.push({ qty: movement.quantity, cost, brand });
        } else if (
          movement.quantity < 0 &&
          (movement.type === "SALE" || movement.type === "TRANSFER OUT")
        ) {
          let remaining = Math.abs(movement.quantity);
          let usedQty = 0;
          let usedAmount = 0;
          for (const lot of queue) {
            const take = Math.min(lot.qty, remaining);
            if (take <= 1e-8) break;
            lot.qty -= take;
            remaining -= take;
            usedQty += take;
            usedAmount += take * lot.cost;
            if (remaining <= 1e-8) break;
          }
          if (movement.type === "TRANSFER OUT" && usedQty > 1e-8) {
            transferCosts.set(
              `${movement.document}\u0000${movement.itemCode}`,
              usedAmount / usedQty,
            );
          }
        }
      }
      const brandTotals = new Map<string, { quantity: number; amount: number }>();
      for (const queue of queues.values()) {
        for (const lot of queue) {
          if (lot.qty <= 1e-8) continue;
          const brand = lot.brand.trim();
          const total = brandTotals.get(brand) ?? { quantity: 0, amount: 0 };
          total.quantity += lot.qty;
          total.amount += lot.qty * lot.cost;
          brandTotals.set(brand, total);
        }
      }
      return [...brandTotals.entries()].map(([brand, total]) => ({ brand, ...total })).sort((a, b) => a.brand.localeCompare(b.brand));
    };
    const result: ReportRow[] = [];
    let previousNet = 0;
    let previousHasData = false;
    let monthlyTotal = 0;
    for (let month = 1; month <= 12; month += 1) {
      const currentMonthKey = `${yearString}-${String(month).padStart(2, "0")}`;
      const asOf = reportMonthEnd(currentMonthKey);
      const hasData =
        vouchers.some((voucher) => voucher.date.startsWith(currentMonthKey)) ||
        challans.some((challan) => challan.date.startsWith(currentMonthKey)) ||
        movements.some((movement) => movement.date.startsWith(currentMonthKey)) ||
        cheques.some(
          (cheque) =>
            (cheque.clearedDate && cheque.clearedDate.startsWith(currentMonthKey)) ||
            (cheque.date && cheque.date.startsWith(currentMonthKey)),
        );
      let receivable = 0;
      let payable = 0;
      for (const classified of classifiedAccounts) {
        if (classified.kind === 0 && !classified.partyGroup) continue;
        const balance = balanceAsOf(classified.account, asOf);
        if (classified.kind === 1) receivable += balance;
        else if (classified.kind === -1) payable -= balance;
        else if (classified.partyGroup) {
          if (balance > 0) receivable += balance;
          else payable -= balance;
        }
      }
      const brandStock = stockByBrandAsOf(asOf);
      const stock = brandStock.reduce((sum, entry) => sum + entry.amount, 0);
      const total = receivable + stock;
      const netPf = total - payable;
      const previous = month === 1 || !previousHasData ? 0 : previousNet;
      const monthly = hasData ? netPf - previous : 0;
      if (hasData) monthlyTotal += monthly;
      result.push({
        __month: currentMonthKey,
        Month: `${REPORT_MONTH_NAMES[month - 1]}-${yearString.slice(-2)}`,
        Total: hasData ? netPf : "",
        Monthly: hasData ? monthly : "",
        __receivable: receivable,
        __stock: stock,
        __brandStock: brandStock as unknown as string | number,
        __total: total,
        __payable: payable,
        __netPf: netPf,
        __hasData: hasData ? 1 : 0,
      });
      if (hasData) {
        previousNet = netPf;
        previousHasData = true;
      } else {
        previousNet = 0;
        previousHasData = false;
      }
    }
    for (const row of result) row.__monthlyTotal = monthlyTotal;
    return result;
  }
  if (name === "Sales Profitability Report") {
    return buildSalesProfitabilityRows(challans, items, from, to);
  }
  if (name === "Party Wise Item Detail") {
    return challans
      .filter((challan) =>
        (challan.type === "SALE" || challan.type === "PURCHASE") &&
        dated(challan.date) &&
        (partyFilterValues.length === 0 || partyFilterValues.includes(challan.party)),
      )
      .flatMap((challan) => {
        const matchingLines = challan.lines.filter((line) => {
          const item = items.find((record) => record.code === line.itemCode);
          return (itemFilterSet.size === 0 || itemFilterSet.has(line.itemCode)) &&
            (brandFilterSet.size === 0 || brandFilterSet.has(line.brand.trim()) || (!line.brand.trim() && Boolean(item?.brands?.some((b) => brandFilterSet.has(b))))) &&
            (categoryFilterSet.size === 0 || categoryFilterSet.has(line.category.trim()) || (!line.category.trim() && Boolean(item?.categories?.some((c) => categoryFilterSet.has(c))))) &&
            has(`${line.itemCode} ${line.itemLabel ?? ""} ${item?.description ?? ""} ${line.brand} ${line.category}`);
        });
        if (!matchingLines.length || !has(`${challan.number} ${challan.party} ${accountDescription(challan.party)} ${challan.date} ${challan.type}`)) return [];
        return matchingLines.map((line) => {
          const item = items.find((record) => record.code === line.itemCode);
          return {
            __itemCode: line.itemCode,
            Party: accountDescription(challan.party),
            Brand: line.brand || item?.brands?.[0] || "",
            Category: line.category || item?.categories?.[0] || "",
            Item: item?.description || line.itemLabel || line.itemCode,
            Type: challan.type === "PURCHASE" ? "PC" : "SC",
            "Ref #": challan.number,
            Date: challan.date,
            Quantity: line.quantity,
            "Rate list": challan.type === "PURCHASE" ? line.purchaseRate : line.saleRate,
            "Discount %": line.discountPercent,
            Amount: line.amount,
          };
        });
      })
      .sort((a, b) => (a.Type === b.Type ? 0 : a.Type === "SC" ? -1 : 1) || String(a["Ref #"]).localeCompare(String(b["Ref #"]), undefined, { numeric: true }) || String(a.Date).localeCompare(String(b.Date)));
  }
  const allMoves = movements;
  const allVoucherLines = vouchers
    .filter((voucher) => !voucher.isAuto)
    .flatMap((voucher) =>
      voucher.lines.map((line) => ({
        date: voucher.date,
        voucher: voucher.number,
        reference: voucher.reference,
        narration: voucher.narration,
        type: voucher.type,
        ...line,
      })),
    );
  const clearedChequeLines = cheques
    .filter(
      (cheque) =>
        cheque.status === "CLEARED" &&
        ["PAYMENT", "RECEIPT"].includes(cheque.direction) &&
        cheque.clearedDate &&
        cheque.bankAccountCode &&
        accounts.some((account) => account.code === cheque.party) &&
        accounts.some((account) => account.code === cheque.bankAccountCode),
    )
    .flatMap((cheque) => {
      const common = {
        date: cheque.clearedDate,
        voucher: cheque.number,
        reference: cheque.checkNumber,
        narration: `${cheque.direction === "PAYMENT" ? "Cheque payment to" : "Cheque receipt from"} ${accountDescription(cheque.party)}`,
        type: `CHEQUE ${cheque.direction}`,
      };
      return cheque.direction === "PAYMENT"
        ? [
            {
              ...common,
              accountCode: cheque.party,
              debit: cheque.amount,
              credit: 0,
            },
            {
              ...common,
              accountCode: cheque.bankAccountCode,
              debit: 0,
              credit: cheque.amount,
            },
          ]
        : [
            {
              ...common,
              accountCode: cheque.bankAccountCode,
              debit: cheque.amount,
              credit: 0,
            },
            {
              ...common,
              accountCode: cheque.party,
              debit: 0,
              credit: cheque.amount,
            },
          ];
    });
  const purchaseAccount =
    accounts.find((account) => /purchases?/i.test(account.description))?.code ??
    "Purchases";
  const salesAccount =
    accounts.find((account) =>
      /sales? revenue|\bsales?\b/i.test(account.description),
    )?.code ?? "Sales Revenue";
  const challanLines = challans.flatMap((challan) => {
    const partyAccount = accounts.some(
      (account) => account.code === challan.party,
    )
      ? challan.party
      : `Party: ${challan.party}`;
    const total = challan.total;
    const common = {
      date: challan.date,
      voucher: challan.number,
      reference: challan.number,
      narration: `${challan.type === "PURCHASE" ? "Purchase from" : "Sale to"} ${accountDescription(partyAccount)}`,
      type: challan.type,
    };
    return challan.type === "PURCHASE"
      ? [
          { ...common, accountCode: purchaseAccount, debit: total, credit: 0 },
          { ...common, accountCode: partyAccount, debit: 0, credit: total },
        ]
      : [
          { ...common, accountCode: partyAccount, debit: total, credit: 0 },
          { ...common, accountCode: salesAccount, debit: 0, credit: total },
        ];
  });
  const financialLines = [
    ...allVoucherLines,
    ...challanLines,
    ...clearedChequeLines,
  ];
  const periodLines = financialLines.filter((line) => dated(line.date));
  const classifyFromAccountHierarchy = (code: string) => {
    let account = accounts.find((candidate) => candidate.code === code);
    const path: string[] = [];
    while (account) {
      path.push(account.description.trim().toLowerCase());
      account = account.parentCode
        ? accounts.find((candidate) => candidate.code === account?.parentCode)
        : undefined;
    }
    for (const description of path.reverse()) {
      if (/\bassets?\b/.test(description)) return "ASSET";
      if (/\bliabilit(?:y|ies)\b/.test(description)) return "LIABILITY";
      if (/\b(equity|capital)\b/.test(description)) return "EQUITY";
      if (/\b(income|revenue|sales?)\b/.test(description)) return "INCOME";
      if (/\b(expenses?|purchases?|costs?)\b/.test(description)) return "EXPENSE";
    }
    return "UNCLASSIFIED";
  };
  const accountCodes = new Set([
    ...accounts.map((account) => account.code),
    ...financialLines.map((line) => line.accountCode),
  ]);
  const partyCodes = new Set(
    name === "Party Ledger"
      ? accounts.map((account) => account.code)
      : accounts
          .filter((account) => partyCodesForFilter(accounts, account))
          .map((account) => account.code),
  );
  const cashBankCodes = cashAndBankAccountCodes(accounts);
  let addedPartyChild = true;
  while (addedPartyChild) {
    addedPartyChild = false;
    for (const account of accounts) {
      if (
        account.parentCode &&
        partyCodes.has(account.parentCode) &&
        !partyCodes.has(account.code)
      ) {
        partyCodes.add(account.code);
        addedPartyChild = true;
      }
    }
  }
  for (const document of challans) {
    if (!cashBankCodes.has(document.party) && !/cash|bank/i.test(accountDescription(document.party))) {
      partyCodes.add(
        accounts.some((account) => account.code === document.party)
          ? document.party
          : `Party: ${document.party}`,
      );
    }
  }
  for (const cheque of cheques) {
    if (!cashBankCodes.has(cheque.party) && !/cash|bank/i.test(accountDescription(cheque.party))) {
      partyCodes.add(
        accounts.some((account) => account.code === cheque.party)
          ? cheque.party
          : `Party: ${cheque.party}`,
      );
    }
  }
  const selectedPartyCodes = new Set<string>();
  for (const code of partyFilterValues) {
    selectedPartyCodes.add(code);
    let addedPartyDescendant = true;
    while (addedPartyDescendant) {
      addedPartyDescendant = false;
      for (const account of accounts) {
        if (
          account.parentCode &&
          selectedPartyCodes.has(account.parentCode) &&
          partyCodes.has(account.code) &&
          !selectedPartyCodes.has(account.code)
        ) {
          selectedPartyCodes.add(account.code);
          addedPartyDescendant = true;
        }
      }
    }
  }
  const openingBalance = (code: string) => {
    const account = accounts.find((candidate) => candidate.code === code);
    const initial = account
      ? account.openingBalanceSide === "CREDIT"
        ? -account.openingBalance
        : account.openingBalance
      : 0;
    return (
      initial +
      financialLines
        .filter((line) => line.accountCode === code && beforeFrom(line.date))
        .reduce((balance, line) => balance + line.debit - line.credit, 0)
    );
  };
  const closingBalance = (code: string) => {
    const account = accounts.find((candidate) => candidate.code === code);
    const initial = account
      ? account.openingBalanceSide === "CREDIT"
        ? -account.openingBalance
        : account.openingBalance
      : 0;
    return (
      initial +
      financialLines
        .filter((line) => line.accountCode === code && throughTo(line.date))
        .reduce((balance, line) => balance + line.debit - line.credit, 0)
    );
  };
  const partyStatementRows = (asOfOnly: boolean): ReportRow[] => {
    const running = new Map(
      [...partyCodes].map((code) => {
        const account = accounts.find((candidate) => candidate.code === code);
        return [
          code,
          account
            ? account.openingBalanceSide === "CREDIT"
              ? -account.openingBalance
              : account.openingBalance
            : 0,
        ] as const;
      }),
    );
    const partyLines = [...financialLines]
      .filter((line) => partyCodes.has(line.accountCode))
      .filter(
        (line) => !partyFilter || selectedPartyCodes.has(line.accountCode),
      )
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) || a.voucher.localeCompare(b.voucher),
      );
    const transactionRows: ReportRow[] = [];
    const rowsByParty = new Map<string, ReportRow[]>();
    for (const line of partyLines) {
      const balance =
        (running.get(line.accountCode) ?? 0) + line.debit - line.credit;
      running.set(line.accountCode, balance);
      if (asOfOnly ? !throughTo(line.date) : !dated(line.date)) continue;
      const challan = challans.find(
        (record) =>
          record.number === line.voucher &&
          (record.party === line.accountCode ||
            `Party: ${record.party}` === line.accountCode),
      );
      const cheque = cheques.find(
        (record) =>
          record.number === line.voucher ||
          Boolean(record.checkNumber && record.checkNumber === line.reference),
      );
      const party = accountDescription(line.accountCode);
      const itemReferences = (challan?.lines ?? []).reduce<ReportItemReference[]>((references, itemLine) => {
        const item = items.find((record) => record.code === itemLine.itemCode);
        const label = item?.description || itemLine.itemLabel || itemLine.itemCode;
        if (label && !references.some((reference) => reference.label === label))
          references.push({ code: itemLine.itemCode, label, unit: item?.unit ?? "" });
        return references;
      }, []);
      const itemDetails = itemReferences.map((reference) => reference.label).join(", ");
      const kind = challan
        ? challan.type === "PURCHASE"
          ? "Purchase bill"
          : "Sales invoice"
        : line.type.replace("JOURNAL VOUCHER", "Journal voucher");
      const particulars = name === "Party Ledger" ? challan?.description || line.narration || "" : [
        kind,
        party,
        challan?.description,
        itemDetails ? `Items: ${itemDetails}` : "",
        challan?.location ? `Location: ${challan.location}` : "",
        !challan && line.narration !== party ? line.narration : "",
      ]
        .filter(Boolean)
        .join(" · ");
      const reference = name === "Parchi Statement"
        ? cheque?.checkNumber || "—"
        : name === "Party Ledger"
          ? cheque?.checkNumber ?? ""
          : cheque
          ? cheque.checkNumber
          : line.reference && line.reference !== line.voucher
            ? line.reference
            : "";
      if (
        !has(
          `${line.accountCode} ${party} ${line.voucher} ${particulars} ${reference} ${cheque?.number ?? ""} ${cheque?.checkNumber ?? ""} ${cheque?.date ?? ""}`,
        )
      )
        continue;
      const row: ReportRow = asOfOnly
        ? {
            __partyCode: line.accountCode,
            "Bill #": challan?.number ?? "",
            Date: line.date,
            "Cheque ID": cheque?.number ?? "",
            "Cheque #": cheque?.checkNumber ?? "",
            "Cheque date": cheque?.date ?? "",
            Particulars: particulars,
            Debit: line.debit,
            Credit: line.credit,
            Balance: balance,
          }
        : {
            __partyCode: line.accountCode,
            __salesPurchaseNumber: challan?.number ?? "",
            Party: party,
            Date: line.date,
            "Document No.": line.voucher,
            Description: particulars,
            "Cheque number": reference,
            "Cheque date": cheque?.date ?? "",
            Debit: line.debit,
            Credit: line.credit,
            Balance: balance,
          };
      transactionRows.push(row);
      const partyRows = rowsByParty.get(line.accountCode) ?? [];
      partyRows.push(row);
      rowsByParty.set(line.accountCode, partyRows);
    }
    if (name !== "Party Ledger") {
      const rows: ReportRow[] = [];
      if (!asOfOnly && (from || name === "Parchi Statement")) {
        for (const code of partyCodes) {
          if (partyFilter && !selectedPartyCodes.has(code)) continue;
          const balance = openingBalance(code);
          if ((!balance && !(rowsByParty.get(code)?.length)) || !has(`${accountDescription(code)} opening balance`)) continue;
          rows.push({
            Date: from,
            Party: accountDescription(code),
            __partyCode: code,
            __isOpeningBalanceRow: 1,
            "Document No.": "",
            Description: "",
            "Cheque number": "",
            "Cheque date": "",
            Debit: 0,
            Credit: 0,
            Balance: balance,
          });
        }
      }
      if (name === "Parchi Statement") {
        const orderedCodes = [...partyCodes]
          .filter((code) => !partyFilter || selectedPartyCodes.has(code))
          .sort((a, b) => accountDescription(a).localeCompare(accountDescription(b), undefined, { sensitivity: "base" }) || a.localeCompare(b));
        return orderedCodes.flatMap((code) => [
          ...rows.filter((row) => row.__partyCode === code),
          ...(rowsByParty.get(code) ?? []),
        ]);
      }
      return [...rows, ...transactionRows];
    }
    const orderedPartyCodes = [...partyCodes]
      .filter((code) => !partyFilter || selectedPartyCodes.has(code))
      .sort(
        (a, b) =>
          accountDescription(a).localeCompare(accountDescription(b), undefined, {
            sensitivity: "base",
          }) || a.localeCompare(b),
      );
    const rows: ReportRow[] = [];
    for (const code of orderedPartyCodes) {
      const partyRows = rowsByParty.get(code) ?? [];
      const balance = openingBalance(code);
      const hasOpeningRow = !asOfOnly && Boolean(balance || partyRows.length) &&
        has(`${accountDescription(code)} opening balance`);
      if (hasOpeningRow) {
        rows.push({
          Date: from,
          Party: accountDescription(code),
          __partyCode: code,
          __isOpeningBalanceRow: 1,
          "Document No.": "",
          Description: "Opening balance",
          "Cheque number": "",
          "Cheque date": "",
          Debit: 0,
          Credit: 0,
          Balance: balance,
        });
      }
      rows.push(...partyRows);
      if (!hasOpeningRow && !partyRows.length) continue;
      const debitTotal = partyRows.reduce(
        (total, row) => total + (typeof row.Debit === "number" ? row.Debit : 0),
        0,
      );
      const creditTotal = partyRows.reduce(
        (total, row) => total + (typeof row.Credit === "number" ? row.Credit : 0),
        0,
      );
      const lastBalance = [...partyRows]
        .reverse()
        .find((row) => typeof row.Balance === "number")?.Balance;
      rows.push({
        Date: "",
        Party: accountDescription(code),
        __partyCode: code,
        __isTotalRow: 1,
        "Document No.": "",
        Description: "",
        "Cheque number": "",
        "Cheque date": "",
        Debit: debitTotal,
        Credit: creditTotal,
        Balance: typeof lastBalance === "number" ? lastBalance : balance,
      });
    }
    return rows;
  };
  const periodTotals = (code: string) =>
    periodLines
      .filter((line) => line.accountCode === code)
      .reduce(
        (total, line) => ({
          debit: total.debit + line.debit,
          credit: total.credit + line.credit,
        }),
        { debit: 0, credit: 0 },
      );
  const accountBalances = () =>
    [...accountCodes].map((code) => {
      const opening = openingBalance(code);
      const movement = periodTotals(code);
      const closing = opening + movement.debit - movement.credit;
      return {
        code,
        description: accountDescription(code),
        type: classifyFromAccountHierarchy(code),
        opening,
        debit: movement.debit,
        credit: movement.credit,
        closing,
      };
    });
  if (["Stock Ledger Item Wise", "Stock Valuation Summary"].includes(name)) {
    type StockLot = {
      itemCode: string;
      location: string;
      type: string;
      docNo: string;
      qty: number;
      originalQty: number;
      costPrice: number;
      brand: string;
      category: string;
      date: string;
      order: number;
      deductions: StockLot[];
    };
    const sorted = [...allMoves]
      .filter((movement) => throughTo(movement.date))
      .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    const queues = new Map<string, StockLot[]>();
    const transferCosts = new Map<string, number>();
    const pendingSales = new Map<string, number>();

    for (const movement of sorted) {
      const key = `${movement.itemCode}\u0000${movement.location}`;
      const queue = queues.get(key) ?? [];
      queues.set(key, queue);

      if (movement.quantity > 0) {
        const sourceChallan = challans.find((challan) => challan.number === movement.document);
        const sourceLine = sourceChallan?.lines.find((line) => line.itemCode === movement.itemCode);
        const item = items.find((record) => record.code === movement.itemCode);
        const transferKey = `${movement.document}\u0000${movement.itemCode}`;
        const rawCost =
          movement.rate > 0
            ? movement.rate
            : movement.type === "TRANSFER IN"
              ? (transferCosts.get(transferKey) ?? item?.purchaseRate ?? 0)
              : (sourceLine?.purchaseRate ?? sourceLine?.rate ?? item?.purchaseRate ?? 0);
        const typeLabel =
          movement.type === "PURCHASE"
            ? "PC"
            : movement.type === "OPENING"
              ? "OP"
              : movement.type === "TRANSFER IN"
                ? "TR"
                : movement.type;
        const pending = movement.type === "TRANSFER IN" ? pendingSales.get(key) ?? 0 : 0;
        const available = Math.max(0, movement.quantity - pending);
        pendingSales.set(key, Math.max(0, pending - movement.quantity));
        if (available <= 1e-8) continue;
        queue.push({
          itemCode: movement.itemCode,
          location: movement.location,
          type: typeLabel,
          docNo: movement.document,
          qty: available,
          originalQty: available,
          costPrice: rawCost,
          brand: (sourceLine?.brand ?? movement.brand ?? "").trim(),
          category: (sourceLine?.category ?? movement.category ?? "").trim(),
          date: movement.date,
          order: movement.id,
          deductions: [],
        });
      } else if (
        movement.quantity < 0 &&
        (movement.type === "SALE" || movement.type === "TRANSFER OUT")
      ) {
        let remaining = Math.abs(movement.quantity);
        let consumedQty = 0;
        let consumedAmount = 0;
        const sourceChallan = challans.find((challan) => challan.number === movement.document);
        const sourceLine = sourceChallan?.lines.find((line) => line.itemCode === movement.itemCode);
        const item = items.find((record) => record.code === movement.itemCode);
        const brand = (sourceLine?.brand ?? movement.brand ?? item?.brands?.[0] ?? "").trim();
        const category = (sourceLine?.category ?? movement.category ?? item?.categories?.[0] ?? "").trim();
        for (const lot of queue) {
          const take = Math.min(lot.qty, remaining);
          if (take <= 1e-8) break;
          lot.qty -= take;
          remaining -= take;
          consumedQty += take;
          consumedAmount += take * lot.costPrice;
          lot.deductions.push({
            itemCode: lot.itemCode,
            location: lot.location,
            type: movement.type === "SALE" ? "SALE" : "TRANSFER OUT",
            docNo: movement.document,
            qty: -take,
            originalQty: -take,
            costPrice: lot.costPrice,
            brand,
            category,
            date: movement.date,
            order: movement.id,
            deductions: [],
          });
          if (remaining <= 1e-8) break;
        }
        if (movement.type === "TRANSFER OUT" && consumedQty > 1e-8) {
          transferCosts.set(
            `${movement.document}\u0000${movement.itemCode}`,
            consumedAmount / consumedQty,
          );
        }
      }
    }

    if (name === "Stock Valuation Summary") {
      const summary = new Map<string, ReportRow>();
      for (const queue of queues.values()) {
        for (const lot of queue) {
          if (lot.qty <= 1e-8 || (itemFilterSet.size > 0 && !itemFilterSet.has(lot.itemCode)) || (locationFilterSet.size > 0 && !locationFilterSet.has(lot.location))) continue;
          const sourceChallan = challans.find((challan) => challan.number === lot.docNo);
          const sourceLine = sourceChallan?.lines.find((line) => line.itemCode === lot.itemCode);
          const movement = sorted.find((entry) => entry.document === lot.docNo && entry.itemCode === lot.itemCode && entry.quantity > 0);
          const item = items.find((record) => record.code === lot.itemCode);
          // Stored movement/challan attributes may be empty strings. Treat those
          // as missing so opening lots can inherit the item's saved attributes.
          const brand = [sourceLine?.brand, movement?.brand, lot.brand, item?.brands?.[0]]
            .find((value) => value?.trim())?.trim() ?? "";
          const category = [sourceLine?.category, movement?.category, lot.category, item?.categories?.[0]]
            .find((value) => value?.trim())?.trim() ?? "";
          if ((brandFilterSet.size > 0 && !brandFilterSet.has(brand)) || (categoryFilterSet.size > 0 && !categoryFilterSet.has(category))) continue;
          const description = item?.description ?? lot.itemCode;
          if (!has(`${brand} ${category} ${lot.itemCode} ${description} ${lot.location}`)) continue;
          const key = `${brand}\u0000${category}\u0000${lot.itemCode}\u0000${lot.location}`;
          const row = summary.get(key) ?? {
            Brand: brand, Category: category, Item: `${description} (${lot.itemCode})`,
            "Rate list": item?.purchaseRate ?? 0, Location: lot.location,
            Quantity: 0, Cost: 0, Amount: 0, "Discount %": 0,
          };
          row.Quantity = Number(row.Quantity) + lot.qty;
          row.Amount = Number(row.Amount) + lot.qty * lot.costPrice;
          summary.set(key, row);
        }
      }
      return [...summary.values()].map((row) => {
        const quantity = Number(row.Quantity), amount = Number(row.Amount), rateList = Number(row["Rate list"]);
        row.Cost = quantity ? amount / quantity : 0;
        row["Discount %"] = rateList ? ((rateList * quantity - amount) * 100) / (rateList * quantity) : 0;
        return row;
      }).sort((a, b) => String(a.Brand).localeCompare(String(b.Brand)) || String(a.Category).localeCompare(String(b.Category)) || String(a.Item).localeCompare(String(b.Item), undefined, { numeric: true }) || String(a.Location).localeCompare(String(b.Location)));
    }

    const entriesByItem = new Map<string, StockLot[]>();
    for (const queue of queues.values()) {
      for (const lot of queue) {
        if (lot.originalQty <= 1e-8) continue;
        if (itemFilterSet.size > 0 && !itemFilterSet.has(lot.itemCode)) continue;
        if (locationFilterSet.size > 0 && !locationFilterSet.has(lot.location)) continue;
        const existing = entriesByItem.get(lot.itemCode) ?? [];
        existing.push(lot);
        entriesByItem.set(lot.itemCode, existing);
      }
    }

    // Attribute labels describe the item. Carry the item's saved attributes
    // onto entries (such as opening lots) that did not store them.
    for (const [itemCode, entries] of entriesByItem) {
      const item = items.find((record) => record.code === itemCode);
      const allEntries = entries.flatMap((entry) => [entry, ...entry.deductions]);
      const firstBrand = allEntries.find((entry) => entry.brand)?.brand ?? item?.brands?.[0] ?? "";
      const firstCategory = allEntries.find((entry) => entry.category)?.category ?? item?.categories?.[0] ?? "";
      for (const entry of allEntries) {
        entry.brand ||= firstBrand;
        entry.category ||= firstCategory;
      }
    }

    const lotsByItem = new Map<string, StockLot[]>();
    for (const [itemCode, entries] of entriesByItem) {
      const item = items.find((record) => record.code === itemCode);
      const filtered = entries.filter((entry) => {
        const matchesBrand = brandFilterSet.size === 0 || brandFilterSet.has(entry.brand) ||
          (!entry.brand && Boolean(item?.brands?.some((value) => brandFilterSet.has(value.trim()))));
        const matchesCategory = categoryFilterSet.size === 0 || categoryFilterSet.has(entry.category) ||
          (!entry.category && Boolean(item?.categories?.some((value) => categoryFilterSet.has(value.trim()))));
        if (!matchesBrand || !matchesCategory) return false;
        const matchesSearch = (candidate: StockLot) =>
          has(`${itemCode} ${item?.description ?? ""} ${candidate.docNo} ${candidate.type} ${candidate.location}`);
        return matchesSearch(entry) || entry.deductions.some(matchesSearch);
      });
      if (filtered.length) lotsByItem.set(itemCode, filtered);
    }

    const rows: ReportRow[] = [];
    const sortText = (a: string, b: string) =>
      a.localeCompare(b, undefined, { sensitivity: "base" });
    const sortedItemCodes = [...lotsByItem.keys()].sort((a, b) => {
      const aLot = lotsByItem.get(a)?.[0];
      const bLot = lotsByItem.get(b)?.[0];
      return (
        sortText(aLot?.brand ?? "", bLot?.brand ?? "") ||
        sortText(aLot?.category ?? "", bLot?.category ?? "") ||
        a.localeCompare(b, undefined, { numeric: true })
      );
    });
    for (const itemCode of sortedItemCodes) {
      const lots = [...(lotsByItem.get(itemCode) ?? [])].sort((a, b) =>
        a.date.localeCompare(b.date) ||
        a.order - b.order ||
        a.docNo.localeCompare(b.docNo, undefined, { numeric: true }),
      );
      const item = items.find((record) => record.code === itemCode);
      const itemDescription = item?.description ?? itemCode;
      const rateList = item?.purchaseRate ?? 0;
      let totalQty = 0;
      let totalAmount = 0;
      const pushEntry = (entry: StockLot, isFirstForItem: boolean) => {
        const amount = entry.qty * entry.costPrice;
        totalQty += entry.qty;
        totalAmount += amount;
        rows.push({
          ...(!brandFilter ? { Brand: entry.brand } : {}),
          ...(!categoryFilter ? { Category: entry.category } : {}),
          Location: entry.location,
          "Item Code": isFirstForItem ? itemCode : "",
          Description: isFirstForItem ? itemDescription : "",
          Type: entry.type,
          "Document No.": entry.docNo,
          "Balance Qty": entry.qty,
          "Cost Price": entry.costPrice,
          "Rate List": rateList,
          "Discount %": (() => {
            if (rateList === 0) return 0;
            return ((rateList - entry.costPrice) * 100) / rateList;
          })(),
          Amount: amount,
        });
      };
      lots.forEach((lot, lotIndex) => {
        pushEntry({ ...lot, qty: lot.originalQty }, lotIndex === 0);
        const deductions = [...lot.deductions].sort(
          (a, b) =>
            a.date.localeCompare(b.date) ||
            a.order - b.order ||
            a.docNo.localeCompare(b.docNo, undefined, { numeric: true }),
        );
        for (const deduction of deductions) pushEntry(deduction, false);
      });
      rows.push({
        ...(!brandFilter ? { Brand: "" } : {}),
        ...(!categoryFilter ? { Category: "" } : {}),
        Location: "",
        "Item Code": "",
        Description: "",
        Type: "",
        "Document No.": "",
        "Balance Qty": totalQty,
        "Cost Price": totalQty > 0 ? totalAmount / totalQty : 0,
        "Rate List": "",
        "Discount %": rateList === 0
          ? 0
          : ((rateList * totalQty - totalAmount) * 100) / (rateList * totalQty),
        Amount: totalAmount,
        __isTotalRow: 1,
      });
    }
    return rows;
  }
  if (
    ["Transit", "Stock Ledger", "Item Ledger", "Stock Ledger Date Wise"].includes(name)
  ) {
    const sorted = [...allMoves].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    if (name === "Stock Ledger") {
      const grouped = new Map<string, { opening: number; entries: StockMovement[]; brand: string; category: string; description: string }>();
      const openingByItem = new Map<string, number>();
      for (const movement of sorted) {
        if (movement.type === "OPENING") {
          openingByItem.set(movement.itemCode, (openingByItem.get(movement.itemCode) ?? 0) + movement.quantity);
        } else if (beforeFrom(movement.date)) {
          openingByItem.set(movement.itemCode, (openingByItem.get(movement.itemCode) ?? 0) + movement.quantity);
        }
      }
      for (const movement of sorted) {
        if (itemFilterSet.size > 0 && !itemFilterSet.has(movement.itemCode)) continue;
        if (locationFilterSet.size > 0 && !locationFilterSet.has(movement.location)) continue;
        const sourceChallan = challans.find((challan) => challan.number === movement.document);
        const sourceLine = sourceChallan?.lines.find((line) => line.itemCode === movement.itemCode);
        const item = items.find((record) => record.code === movement.itemCode);
        const brand = (sourceLine?.brand ?? movement.brand ?? item?.brands?.[0] ?? "").trim();
        const category = (sourceLine?.category ?? movement.category ?? item?.categories?.[0] ?? "").trim();
        if ((brandFilter && brand !== brandFilter) || (categoryFilter && category !== categoryFilter)) continue;
        const key = `${movement.itemCode}\u0000${movement.location}`;
        const group = grouped.get(key) ?? { opening: 0, entries: [], brand, category, description: item?.description ?? movement.itemCode };
        group.opening = openingByItem.get(movement.itemCode) ?? 0;
        if (movement.type !== "OPENING" && !beforeFrom(movement.date) && dated(movement.date) && has(`${movement.document} ${movement.itemCode} ${group.description} ${movement.location} ${movement.type} ${pendingParty(movement)}`)) group.entries.push(movement);
        grouped.set(key, group);
      }
      for (const item of items) {
        if (itemFilterSet.size > 0 && !itemFilterSet.has(item.code)) continue;
        const itemMovements = sorted.filter((movement) => movement.itemCode === item.code);
        const locations = locationFilterSet.size > 0
          ? [...locationFilterSet]
          : itemMovements.length
            ? [...new Set(itemMovements.map((movement) => movement.location))]
            : [""];
        for (const location of locations) {
          const key = `${item.code}\u0000${location}`;
          if (grouped.has(key)) continue;
          const brand = (item.brands?.[0] ?? "").trim();
          const category = (item.categories?.[0] ?? "").trim();
          if ((brandFilterSet.size > 0 && !brandFilterSet.has(brand)) || (categoryFilterSet.size > 0 && !categoryFilterSet.has(category))) continue;
          grouped.set(key, { opening: 0, entries: [], brand, category, description: item.description || item.code });
        }
      }
      const finalQuantityByMovement = new Map<number, number>();
      const runningQuantityByItem = new Map(openingByItem);
      for (const movement of sorted) {
        if (
          movement.type === "OPENING" || beforeFrom(movement.date) || !throughTo(movement.date) ||
          (itemFilterSet.size > 0 && !itemFilterSet.has(movement.itemCode)) ||
          (locationFilterSet.size > 0 && !locationFilterSet.has(movement.location))
        ) continue;
        const sourceChallan = challans.find((challan) => challan.number === movement.document);
        const sourceLine = sourceChallan?.lines.find((line) => line.itemCode === movement.itemCode);
        const item = items.find((record) => record.code === movement.itemCode);
        const brand = (sourceLine?.brand ?? movement.brand ?? item?.brands?.[0] ?? "").trim();
        const category = (sourceLine?.category ?? movement.category ?? item?.categories?.[0] ?? "").trim();
        if ((brandFilter && brand !== brandFilter) || (categoryFilter && category !== categoryFilter)) continue;
        const quantity = (runningQuantityByItem.get(movement.itemCode) ?? 0) + movement.quantity;
        runningQuantityByItem.set(movement.itemCode, quantity);
        finalQuantityByMovement.set(movement.id, quantity);
      }
      const ordered = [...grouped.entries()].sort((a, b) =>
        a[1].category.localeCompare(b[1].category) || a[1].brand.localeCompare(b[1].brand) ||
        a[1].description.localeCompare(b[1].description, undefined, { numeric: true }) || a[0].localeCompare(b[0]),
      );
      const groupedRows = new Map<string, ReportRow[]>();
      const openingRows = new Map<string, ReportRow>();
      for (const [key, group] of ordered) {
        const [itemCode, location] = key.split("\u0000");
        const openingQuantity = openingByItem.get(itemCode) ?? 0;
        if (!openingRows.has(itemCode)) {
          openingRows.set(itemCode, {
            Date: "", "Document No.": "Opening balance", ...(!brandFilter ? { Brand: group.brand } : {}),
            ...(!categoryFilter ? { Category: group.category } : {}), Item: group.description,
            Location: "", Unit: items.find((item) => item.code === itemCode)?.unit ?? "", "Quantity In": Math.max(0, openingQuantity),
            "Quantity Out": Math.max(0, -openingQuantity), "Final Quantity": openingQuantity,
            Party: "", Rate: "", __itemCode: itemCode, __isOpeningBalanceRow: 1,
          });
        }
        const rows: ReportRow[] = group.entries.map((movement) => {
          const sourceChallan = challans.find((challan) => challan.number === movement.document);
          const sourceLine = sourceChallan?.lines.find((line) => line.itemCode === itemCode);
          return {
            Date: movement.date, "Document No.": movement.document,
            ...(!brandFilter ? { Brand: group.brand } : {}), ...(!categoryFilter ? { Category: group.category } : {}),
            Item: group.description, Location: location, Unit: items.find((item) => item.code === itemCode)?.unit ?? "",
            "Quantity In": Math.max(0, movement.quantity), "Quantity Out": Math.max(0, -movement.quantity),
            "Final Quantity": finalQuantityByMovement.get(movement.id) ?? openingQuantity,
            __itemCode: itemCode, __stockMovementOrder: movement.id,
            Party: sourceChallan ? accountDescription(sourceChallan.party) : pendingParty(movement),
            Rate: sourceLine ? (sourceChallan?.type === "SALE" ? sourceLine.saleRate : sourceLine.purchaseRate || sourceLine.rate) : "",
          };
        });
        groupedRows.set(key, rows);
      }
      const itemCodes = [...new Set(ordered.map(([key]) => key.split("\u0000", 1)[0]))];
      return itemCodes.flatMap((itemCode) => {
        const itemRows = ordered
          .filter(([key]) => key.startsWith(`${itemCode}\u0000`))
          .flatMap(([key]) => groupedRows.get(key) ?? [])
          .sort((a, b) => Number(a.__stockMovementOrder) - Number(b.__stockMovementOrder));
        return [openingRows.get(itemCode)!, ...itemRows];
      });
    }
    // Ledger balances represent total stock for an item across all locations.
    const balance = new Map<string, number>();
    return sorted.reduce<ReportRow[]>((rows, movement) => {
      if (itemFilterSet.size > 0 && !itemFilterSet.has(movement.itemCode)) return rows;
      if (locationFilterSet.size > 0 && !locationFilterSet.has(movement.location)) return rows;
      const sourceChallan = challans.find(
        (challan) => challan.number === movement.document,
      );
      const sourceLine = sourceChallan?.lines.find(
        (line) => line.itemCode === movement.itemCode,
      );
      const item = items.find((record) => record.code === movement.itemCode);
      const brand = (sourceLine?.brand ?? movement.brand ?? "").trim();
      const category = (sourceLine?.category ?? movement.category ?? "").trim();
      const matchesBrand =
        brandFilterSet.size === 0 ||
        (brand
          ? brandFilterSet.has(brand)
          : Boolean(item?.brands?.some((entry) => brandFilterSet.has(entry.trim()))));
      const matchesCategory =
        categoryFilterSet.size === 0 ||
        (category
          ? categoryFilterSet.has(category)
          : Boolean(item?.categories?.some((entry) => categoryFilterSet.has(entry.trim()))));
      if (!matchesBrand || !matchesCategory) return rows;
      const key = movement.itemCode;
      const current = (balance.get(key) ?? 0) + movement.quantity;
      balance.set(key, current);
      const itemDescription = item?.description ?? "";
      const documentDescription = sourceChallan
        ? `${sourceChallan.type === "PURCHASE" ? "Purchase" : "Sale"} challan · ${sourceChallan.number} · ${accountDescription(sourceChallan.party)}`
        : `${movement.type.replaceAll("_", " ")} · ${movement.document}${pendingParty(movement) ? ` · ${pendingParty(movement)}` : ""}`;
      if (
        !dated(movement.date) ||
        !has(
          `${documentDescription} ${movement.itemCode} ${itemDescription} ${movement.location} ${movement.type}`,
        )
      )
        return rows;
      if (name === "Transit")
        rows.push({
          Date: movement.date,
          "Document No.": movement.document,
          Item: `${itemDescription || movement.itemCode} (${movement.itemCode})`,
          Location: movement.location,
          Quantity: movement.quantity,
          Movement: movement.type,
        });
      else if (name === "Stock Ledger Item Wise")
        rows.push({
          Item: `${itemDescription || movement.itemCode} (${movement.itemCode})`,
          Date: movement.date,
          Location: movement.location,
          "Quantity In": Math.max(0, movement.quantity),
          "Quantity Out": Math.max(0, -movement.quantity),
          "Final Quantity": current,
        });
      else if (name === "Stock Ledger Date Wise")
        rows.push({
          Date: movement.date,
          Item: `${itemDescription || movement.itemCode} (${movement.itemCode})`,
          Location: movement.location,
          "Quantity In": Math.max(0, movement.quantity),
          "Quantity Out": Math.max(0, -movement.quantity),
          "Final Quantity": current,
        });
      else
        rows.push({
          Date: movement.date,
          "Document No.": movement.document,
          ...(name === "Stock Ledger" && !brandFilter ? { Brand: brand } : {}),
          ...(name === "Stock Ledger" && !categoryFilter ? { Category: category } : {}),
          Item: name === "Stock Ledger"
            ? itemDescription || movement.itemCode
            : `${itemDescription || movement.itemCode} (${movement.itemCode})`,
          Location: movement.location,
          ...(name === "Stock Ledger" ? { Unit: item?.unit ?? "" } : {}),
          "Quantity In": Math.max(0, movement.quantity),
          "Quantity Out": Math.max(0, -movement.quantity),
          [["Stock Ledger", "Item Ledger"].includes(name)
            ? "Final Quantity"
            : "Balance"]: current,
          ...(name === "Stock Ledger"
            ? {
                Party: sourceChallan ? accountDescription(sourceChallan.party) : pendingParty(movement),
                Rate: sourceLine
                  ? sourceChallan?.type === "SALE"
                    ? sourceLine.saleRate
                    : sourceLine.purchaseRate || sourceLine.rate
                  : "",
              }
            : {}),
        });
      return rows;
    }, []);
  }
  if (name === "Stock Summary") {
    const totals = new Map<
      string,
      { Item: string; Location: string; "Quantity on hand": number }
    >();
    allMoves
      .filter(
        (row) =>
          throughTo(row.date) &&
          has(
            `${row.itemCode} ${items.find((item) => item.code === row.itemCode)?.description} ${row.location}`,
          ),
      )
      .forEach((row) => {
        const key = `${row.itemCode}|${row.location}`;
        const total = totals.get(key) ?? {
          Item: row.itemCode,
          Location: row.location,
          "Quantity on hand": 0,
        };
        total["Quantity on hand"] += row.quantity;
        totals.set(key, total);
      });
    return [...totals.values()].filter(
      (row) => Math.abs(row["Quantity on hand"]) > 1e-9,
    );
  }
  if (
    [
      "Purchase Register",
      "Sales Register",
      "Purchase Report Date Wise",
    ].includes(name)
  ) {
    const expected = name === "Sales Register" ? "SALE" : "PURCHASE";
    return docs
      .filter((row) => row.type === expected)
      .flatMap<ReportRow>((row): ReportRow[] =>
        name === "Purchase Report Date Wise"
          ? row.lines.map(
              (line): ReportRow => ({
                Date: row.date,
                "Document No.": row.number,
                Party: accountDescription(row.party),
                Item: line.itemCode || line.itemLabel || "",
                Quantity: line.quantity,
                Amount: line.amount,
              }),
            )
          : [
              {
                Date: row.date,
                "Document No.": row.number,
                Party: accountDescription(row.party),
                Location: row.location,
                Lines: row.lines.length,
                Total: row.total,
              },
            ],
      );
  }
  if (["Post Dated Cheques", "Returned Cheques", "OS Cheques"].includes(name)) {
    const now = karachiToday();
    return cheques
      .filter(
        (row) =>
          dated(row.date) &&
          (name === "Returned Cheques"
            ? row.status === "RETURNED"
            : name === "Post Dated Cheques"
              ? row.status === "PENDING" && row.date > now
              : row.status === "PENDING" && row.date <= now) &&
          has(
            `${row.number} ${row.checkNumber} ${row.party} ${row.bankAccountCode} ${accounts.find((account) => account.code === row.bankAccountCode)?.description} ${row.status}`,
          ),
      )
      .map((row) => ({
        Number: row.number,
        Date: row.date,
        Party: row.party,
        Bank: row.bankAccountCode,
        Amount: row.amount,
        Status: row.status,
        ...(name === "OS Cheques"
          ? {
              "Days outstanding": Math.max(
                0,
                Math.floor(
                  (Date.parse(`${now}T00:00:00Z`) -
                    Date.parse(`${row.date}T00:00:00Z`)) /
                    86400000,
                ),
              ),
            }
          : {}),
      }));
  }
  if (
    [
      "Company Profitability Report",
      "Item Profitability Report",
      "PC Profit Report",
    ].includes(name)
  ) {
    const totals = new Map<string, { Purchase: number; Sale: number }>();
    docs.forEach((document) =>
      document.lines.forEach((line) => {
        const key =
          name === "Item Profitability Report"
            ? line.itemCode || line.itemLabel || ""
            : name === "PC Profit Report"
              ? `${formatDate(document.date)} · ${accountDescription(document.party)}`
              : document.date;
        const row = totals.get(key) ?? { Purchase: 0, Sale: 0 };
        row[document.type === "PURCHASE" ? "Purchase" : "Sale"] += line.amount;
        totals.set(key, row);
      }),
    );
    return [...totals].map(([group, total]) => ({
      [name === "Item Profitability Report"
        ? "Item"
        : name === "PC Profit Report"
          ? "Date · Party"
          : "Date"]: group,
      ...total,
      "Sales less purchases": total.Sale - total.Purchase,
    }));
  }
  if (name === "Cash Book" || name === "Bank Book") {
    const cashBankCodes = new Set(cashAndBankAccounts(accounts).map((account) => account.code));
    const selected = [...accountCodes].filter(
      (code) =>
        (name === "Bank Book" && cashBankCodes.has(code)) ||
        (name === "Cash Book" && accountDescription(code).toLowerCase().includes("cash")) ||
        (name === "Bank Book" &&
          cheques.some(
            (cheque) =>
              cheque.status === "CLEARED" &&
              cheque.bankAccountCode === code &&
              ["PAYMENT", "RECEIPT"].includes(cheque.direction),
          )),
    );
    const balances = new Map(
      selected.map((code) => [
        code,
        (accounts.find((account) => account.code === code)
          ?.openingBalanceSide === "CREDIT"
          ? -1
          : 1) *
          (accounts.find((account) => account.code === code)?.openingBalance ??
            0),
      ]),
    );
    const sortedLines = financialLines
      .filter((line) => selected.includes(line.accountCode))
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) || a.voucher.localeCompare(b.voucher),
      );
    return sortedLines.flatMap((line) => {
      const balance =
        (balances.get(line.accountCode) ?? 0) + line.debit - line.credit;
      balances.set(line.accountCode, balance);
      return dated(line.date) &&
        has(
          `${line.voucher} ${line.accountCode} ${accountDescription(line.accountCode)} ${line.narration} ${line.reference}`,
        )
        ? [
            {
              Date: line.date,
              Voucher: line.voucher,
              Account: line.accountCode,
              Particulars: line.narration || line.reference || line.type,
              Receipt: line.debit,
              Payment: line.credit,
              Balance: balance,
            },
          ]
        : [];
    });
  }
  if (
    [
      "Trial Balance",
      "Trial Balance Date Wise",
      "General Ledger",
      "Ledger",
      "Cash Book",
      "Bank Book",
      "Balance Sheet",
      "Profit & Loss",
    ].includes(name)
  ) {
    const sorted = [...financialLines].sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.voucher.localeCompare(b.voucher) ||
        a.accountCode.localeCompare(b.accountCode),
    );
    if (
      name === "General Ledger" ||
      name === "Ledger" ||
      name === "Trial Balance Date Wise"
    ) {
      const balances = new Map(
        accounts.map((account) => [
          account.code,
          (account.openingBalanceSide === "CREDIT" ? -1 : 1) *
            account.openingBalance,
        ]),
      );
      return sorted.flatMap((line) => {
        const balance =
          (balances.get(line.accountCode) ?? 0) + line.debit - line.credit;
        balances.set(line.accountCode, balance);
        if (
          !throughTo(line.date) ||
          beforeFrom(line.date) ||
          !dated(line.date) ||
          !has(
            `${line.voucher} ${line.accountCode} ${accountDescription(line.accountCode)} ${line.narration} ${line.reference}`,
          )
        )
          return [];
        return [
          {
            Date: line.date,
            Voucher: line.voucher,
            Account: line.accountCode,
            Description: line.narration || line.reference || line.type,
            Debit: line.debit,
            Credit: line.credit,
            Balance: balance,
          },
        ];
      });
    }
    if (name === "Profit & Loss") {
      const rows = accountBalances()
        .filter(
          (row) =>
            ["INCOME", "EXPENSE"].includes(row.type) &&
            has(`${row.code} ${row.description}`),
        )
        .map((row) => {
          const periodNet = row.debit - row.credit;
          return {
            Account: row.code,
            Description: row.description,
            Type: row.type,
            Amount: row.type === "INCOME" ? -periodNet : periodNet,
          };
        });
      const income = rows
        .filter((row) => row.Type === "INCOME")
        .reduce((sum, row) => sum + row.Amount, 0);
      const expense = rows
        .filter((row) => row.Type === "EXPENSE")
        .reduce((sum, row) => sum + row.Amount, 0);
      return [
        ...rows,
        { Account: "", Description: "Total income", Type: "", Amount: income },
        {
          Account: "",
          Description: "Total expenses",
          Type: "",
          Amount: expense,
        },
        {
          Account: "",
          Description: "Net profit",
          Type: "",
          Amount: income - expense,
        },
      ];
    }
    if (name === "Balance Sheet") {
      const balances = accountBalances()
        .filter(
          (row) =>
            ["ASSET", "LIABILITY", "EQUITY"].includes(row.type) &&
            has(`${row.code} ${row.description}`),
        )
        .map((row) => ({
          Account: row.code,
          Description: row.description,
          Type: row.type,
          Amount: row.type === "ASSET" ? row.closing : -row.closing,
        }));
      const earnings = accountBalances()
        .filter((row) => ["INCOME", "EXPENSE"].includes(row.type))
        .reduce(
          (sum, row) =>
            sum + (row.type === "INCOME" ? -row.closing : row.closing),
          0,
        );
      balances.push({
        Account: "",
        Description: "Current earnings",
        Type: "EQUITY",
        Amount: earnings,
      });
      const assets = balances
        .filter((row) => row.Type === "ASSET")
        .reduce((sum, row) => sum + row.Amount, 0);
      const liabilities = balances
        .filter((row) => row.Type === "LIABILITY")
        .reduce((sum, row) => sum + row.Amount, 0);
      const equity = balances
        .filter((row) => row.Type === "EQUITY")
        .reduce((sum, row) => sum + row.Amount, 0);
      return [
        ...balances,
        { Account: "", Description: "Total assets", Type: "", Amount: assets },
        {
          Account: "",
          Description: "Total liabilities and equity",
          Type: "",
          Amount: liabilities + equity,
        },
      ];
    }
    const balances = accountBalances().filter(
      (row) =>
        (!selectedAccountCodes || selectedAccountCodes.has(row.code)) &&
        has(`${row.code} ${row.description}`) &&
        (row.opening !== 0 ||
          row.debit !== 0 ||
          row.credit !== 0 ||
          row.closing !== 0),
    );
    const result = balances.map((row) => ({
      __accountCode: row.code,
      Account: row.description,
      "Opening Debit": Math.max(0, row.opening),
      "Opening Credit": Math.max(0, -row.opening),
      "Period Debit": row.debit,
      "Period Credit": row.credit,
      "Closing Debit": Math.max(0, row.closing),
      "Closing Credit": Math.max(0, -row.closing),
    }));
    result.push({
      __accountCode: "",
      Account: "Total",
      "Opening Debit": result.reduce(
        (sum, row) => sum + row["Opening Debit"],
        0,
      ),
      "Opening Credit": result.reduce(
        (sum, row) => sum + row["Opening Credit"],
        0,
      ),
      "Period Debit": result.reduce((sum, row) => sum + row["Period Debit"], 0),
      "Period Credit": result.reduce(
        (sum, row) => sum + row["Period Credit"],
        0,
      ),
      "Closing Debit": result.reduce(
        (sum, row) => sum + row["Closing Debit"],
        0,
      ),
      "Closing Credit": result.reduce(
        (sum, row) => sum + row["Closing Credit"],
        0,
      ),
    });
    return result;
  }
  if (
    name === "Party Activity Report" ||
    name === "Party Ledger" ||
    name === "Parchi Statement" ||
    name === "Party Item Detail"
  ) {
    if (name === "Party Item Detail")
      return docs.flatMap((document) =>
        document.lines.map((line) => ({
          Party: accountDescription(document.party),
          Item: line.itemCode || line.itemLabel || "",
          Date: document.date,
          "Document No.": document.number,
          Quantity: line.quantity,
          Rate: line.rate,
          Amount: line.amount,
        })),
      );
    const statementRows = partyStatementRows(false);
    if (name === "Parchi Statement") {
      return statementRows.flatMap((row) => {
        if (row.__isTotalRow) return [];
        const isOpening = Boolean(row.__isOpeningBalanceRow);
        const amount = isOpening
          ? Number(row.Balance ?? 0)
          : Number(row.Debit ?? 0) + Number(row.Credit ?? 0);
        const partyCode = String(row.__partyCode ?? "");
        const partyName = accounts.find((account) => account.code === partyCode)?.description ?? "";
        const result: ReportRow[] = [{
          Date: isOpening ? "Opening" : row.Date,
          Description: partyName,
          "S/P #": isOpening ? "" : String(row.__salesPurchaseNumber ?? ""),
          Amount: isOpening && amount === 0 ? "—" : amount,
          "Cheque #": isOpening ? "" : row["Cheque number"] ?? "",
          "Cheque date": isOpening ? "" : row["Cheque date"] ?? "",
        }];
        if (!isOpening) result.push({ Date: "", Description: "", "S/P #": "", Amount: Number(row.Balance ?? 0), "Cheque #": "", "Cheque date": "", __isRunningBalanceRow: 1 });
        return result;
      });
    }
    if (name === "Party Activity Report")
      return statementRows.map((row) => ({
        Date: row.Date,
        Party: row.Party,
        Activity: row.Description,
        Reference: row.Reference,
        "Reference date": row["Reference date"],
        Debit: row.Debit,
        Credit: row.Credit,
        Balance: row.Balance,
      }));
    return statementRows;
  }
  if (name === "Account Activity Summary") {
    const selectedCodes = selectedAccountCodes;
    type ActivityEntry = { date: string; amount: number; doc: string };
    const latestPayment = new Map<string, ActivityEntry>();
    const considerPayment = (code: string, entry: ActivityEntry) => {
      const current = latestPayment.get(code);
      if (
        !current ||
        entry.date > current.date ||
        (entry.date === current.date && entry.doc.localeCompare(current.doc) > 0)
      ) {
        latestPayment.set(code, entry);
      }
    };
    for (const voucher of vouchers) {
      if (
        voucher.isAuto ||
        (voucher.type !== "PAYMENT" && voucher.type !== "RECEIPT") ||
        !dated(voucher.date)
      ) continue;
      const perAccount = new Map<string, number>();
      for (const line of voucher.lines) {
        if (!line.accountCode) continue;
        perAccount.set(
          line.accountCode,
          (perAccount.get(line.accountCode) ?? 0) + Math.abs(line.debit - line.credit),
        );
      }
      for (const [code, amount] of perAccount) {
        if (amount <= 1e-8) continue;
        considerPayment(code, { date: voucher.date, amount, doc: voucher.number });
      }
    }
    for (const cheque of cheques) {
      if (
        cheque.status !== "CLEARED" ||
        !cheque.clearedDate ||
        (cheque.direction !== "PAYMENT" && cheque.direction !== "RECEIPT") ||
        !dated(cheque.clearedDate)
      ) continue;
      const codes = new Set([cheque.party, cheque.bankAccountCode].filter(Boolean));
      for (const code of codes) {
        considerPayment(code, {
          date: cheque.clearedDate,
          amount: cheque.amount,
          doc: cheque.number,
        });
      }
    }
    const latestSalePurchase = new Map<string, ActivityEntry>();
    for (const challan of challans) {
      if (
        (challan.type !== "SALE" && challan.type !== "PURCHASE") ||
        !dated(challan.date)
      ) continue;
      const current = latestSalePurchase.get(challan.party);
      if (
        !current ||
        challan.date > current.date ||
        (challan.date === current.date &&
          challan.number.localeCompare(current.doc, undefined, { numeric: true }) > 0)
      ) {
        latestSalePurchase.set(challan.party, {
          date: challan.date,
          amount: challan.total,
          doc: challan.number,
        });
      }
    }
    const balances = new Map<string, number>();
    for (const account of accounts) {
      balances.set(
        account.code,
        (account.openingBalanceSide === "CREDIT" ? -1 : 1) * account.openingBalance,
      );
    }
    for (const line of financialLines) {
      if (!throughTo(line.date)) continue;
      balances.set(
        line.accountCode,
        (balances.get(line.accountCode) ?? 0) + line.debit - line.credit,
      );
    }
    return [...accounts]
      .sort(
        (a, b) =>
          a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: "base" }) ||
          a.description.localeCompare(b.description, undefined, { sensitivity: "base" }),
      )
      .flatMap((account) => {
        if (selectedCodes && !selectedCodes.has(account.code)) return [];
        if (!has(`${account.code} ${account.description}`)) return [];
        const balance = balances.get(account.code) ?? 0;
        const payment = latestPayment.get(account.code);
        const salePurchase = latestSalePurchase.get(account.code);
        if (
          Math.abs(balance) < 1e-8 &&
          !payment &&
          !salePurchase &&
          !accountFilterValues.includes(account.code)
        ) return [];
        return [{
          "A/C Code": account.code,
          Description: account.description,
          Balance: balance,
          "Last Payment Date": payment?.date ?? "",
          "Last Payment Amount": payment ? payment.amount : "",
          "Last Sale/Purchase Ref #": salePurchase?.doc ?? "",
          "Last Sale/Purchase Date": salePurchase?.date ?? "",
          "Last Sale/Purchase Amount": salePurchase ? salePurchase.amount : "",
        }];
      });
  }
  if (name === "Aging Report") {
    const totals = new Map<string, { total: number; paid: number }>();
    for (const challan of challans) {
      if (challan.date > (to || "9999-12-31")) continue;
      const row = totals.get(challan.party) ?? { total: 0, paid: 0 };
      row.total += challan.total;
      totals.set(challan.party, row);
    }
    for (const voucher of vouchers) {
      if (voucher.date > (to || "9999-12-31")) continue;
      if (voucher.type !== "PAYMENT" && voucher.type !== "RECEIPT") continue;
      for (const line of voucher.lines) {
        const row = totals.get(line.accountCode);
        if (!row) continue;
        row.paid += voucher.type === "PAYMENT" ? line.debit : line.credit;
      }
    }
    return [...totals.entries()]
      .filter(([code]) => !partyFilter || selectedPartyCodes.has(code))
      .map(([code, amount]) => ({
        Party: accountDescription(code),
        Total: amount.total,
        Paid: amount.paid,
        Remaining: Math.max(0, amount.total - amount.paid),
      }))
      .filter((row) => has(row.Party));
  }
  if (name === "Receivables" || name === "Payables") {
    return [...partyCodes]
      .map((code) => ({
        Account: code,
        Party: accountDescription(code),
        Balance:
          name === "Receivables"
            ? Math.max(0, closingBalance(code))
            : Math.max(0, -closingBalance(code)),
      }))
      .filter((row) => row.Balance > 0 && has(`${row.Account} ${row.Party}`));
  }
  return [];
}
