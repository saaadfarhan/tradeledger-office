import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Mdl2Icon } from "@/components/ui/mdl2-icon";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Page } from "@/app/navigation";
import { formatDate, formatMoney as money } from "@/lib/formatters";
import type { Account, Challan, Cheque, Item, Voucher } from "@/types";

export type InspectRecordTarget =
  | { kind: "challan"; number: string }
  | { kind: "cheque"; number: string }
  | { kind: "voucher"; number: string }
  | { kind: "account"; code: string }
  | { kind: "item"; code: string };

const CHEQUE_STATUS_LABELS: Record<string, string> = {
  PENDING: "Waiting to clear",
  CLEARED: "Cleared",
  BOUNCED: "Bounced",
  RETURNED: "Returned",
  CANCELLED: "Cancelled",
};

export function RecordInspectorDialog({
  target,
  canGoBack = false,
  onBack,
  onOpenChange,
  onInspect,
  onNavigate,
  allowedPages,
  accounts,
  items,
  challans,
  cheques,
  vouchers,
}: {
  target: InspectRecordTarget | null;
  canGoBack?: boolean;
  onBack?: () => void;
  onOpenChange: (
    open: boolean,
    eventDetails?: { reason?: string },
  ) => void;
  onInspect: (target: InspectRecordTarget) => void;
  onNavigate: (page: Page) => void;
  allowedPages: Page[];
  accounts: Account[];
  items: Item[];
  challans: Challan[];
  cheques: Cheque[];
  vouchers: Voucher[];
}) {
  if (!target) return null;

  const renderLink = (
    label: string,
    nextTarget: InspectRecordTarget,
    extraClassName = "",
  ) => (
    <button
      type="button"
      className={`inline cursor-pointer text-left text-inherit underline decoration-dotted decoration-foreground/50 underline-offset-4 hover:decoration-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${extraClassName}`}
      onClick={() => onInspect(nextTarget)}
    >
      {label}
    </button>
  );

  const accountMap = new Map(accounts.map((row) => [row.code, row]));
  const itemMap = new Map(items.map((row) => [row.code, row]));
  const challanMap = new Map(challans.map((row) => [row.number, row]));
  const chequeMap = new Map(cheques.map((row) => [row.number, row]));
  const voucherMap = new Map(vouchers.map((row) => [row.number, row]));

  const canOpen = (page: Page) => allowedPages.includes(page);
  const openSection = (page: Page) => {
    onOpenChange(false);
    onNavigate(page);
  };

  let title = "Record details";
  let subtitle = "";
  let sectionPage: Page | null = null;
  let sectionLabel = "Open section";
  let body: React.ReactNode = (
    <p className="py-6 text-center text-sm text-muted-foreground">
      Record could not be found.
    </p>
  );

  if (target.kind === "challan") {
    const challan = challanMap.get(target.number);
    if (challan) {
      const party = accountMap.get(challan.party);
      const isSale = challan.type === "SALE";
      sectionPage = isSale ? "sale" : "purchase";
      sectionLabel = isSale ? "Open Sale Challans" : "Open Purchase Challans";
      title = `${challan.number} · ${challan.type}`;
      subtitle = `${formatDate(challan.date)} · ${party?.description ?? challan.party}`;
      const remaining = challan.remainingAmount ?? 0;
      const isPaid = remaining <= 0.005;
      body = (
        <div className="space-y-4">
          <div className="grid gap-3 rounded-lg border bg-muted/20 p-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="text-xs text-muted-foreground">Party</p>
              {canOpen("accounts") && party ? (
                <div className="mt-0.5 font-medium">
                  {renderLink(party.description, { kind: "account", code: party.code })}
                </div>
              ) : (
                <p className="mt-0.5 font-medium">{challan.party}</p>
              )}
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Location</p>
              <p className="mt-0.5 font-medium">{challan.location || "—"}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Total</p>
              <p className="mt-0.5 font-semibold tabular-nums">{money(challan.total)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Payment</p>
              <div className="mt-0.5 flex items-center gap-2">
                <Badge variant={isPaid ? "outline" : remaining < challan.total ? "secondary" : "destructive"}>
                  {isPaid ? "Paid" : `Due ${money(remaining)}`}
                </Badge>
              </div>
            </div>
          </div>

          {challan.voucherNumber && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>Linked voucher:</span>
              {voucherMap.has(challan.voucherNumber) ? (
                renderLink(
                  challan.voucherNumber,
                  { kind: "voucher", number: challan.voucherNumber },
                  "font-medium text-foreground",
                )
              ) : (
                <span className="font-medium text-foreground">{challan.voucherNumber}</span>
              )}
            </div>
          )}

          <Table tableContainerClassName="max-h-72 overflow-auto rounded-md border">
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead>Brand / Cat.</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Rate</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {challan.lines.map((line, index) => {
                const itemLabel = itemMap.get(line.itemCode)?.description || line.itemCode;
                return (
                <TableRow key={`${line.itemCode}-${index}`}>
                  <TableCell>
                    {canOpen("items") && itemMap.has(line.itemCode) ? (
                      renderLink(itemLabel, { kind: "item", code: line.itemCode }, "font-medium")
                    ) : (
                      <span className="font-medium">{itemLabel}</span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {[line.brand, line.category].filter(Boolean).join(" · ") || "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {line.quantity} {line.unit}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{money(line.rate)}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{money(line.amount)}</TableCell>
                </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      );
    }
  } else if (target.kind === "cheque") {
    const cheque = chequeMap.get(target.number);
    if (cheque) {
      const party = accountMap.get(cheque.party);
      const bank = accountMap.get(cheque.bankAccountCode);
      sectionPage = "cheques";
      sectionLabel = "Open Cheque Receipt";
      title = `Cheque ${cheque.number}`;
      subtitle = `${formatDate(cheque.date)} · ${CHEQUE_STATUS_LABELS[cheque.status] ?? cheque.status}`;
      body = (
        <div className="grid gap-4 rounded-lg border bg-muted/20 p-4 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs text-muted-foreground">Party</p>
            {canOpen("accounts") && party ? (
              <div className="mt-0.5 font-medium">
                {renderLink(party.description, { kind: "account", code: party.code })}
              </div>
            ) : (
              <p className="mt-0.5 font-medium">{cheque.party || "—"}</p>
            )}
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Amount</p>
            <p className="mt-0.5 text-base font-semibold tabular-nums">{money(cheque.amount)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Cheque No.</p>
            <p className="mt-0.5 font-medium">{cheque.checkNumber || "—"}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Status</p>
            <Badge
              variant={cheque.status === "BOUNCED" ? "destructive" : cheque.status === "CLEARED" ? "outline" : "secondary"}
              className="mt-1"
            >
              {CHEQUE_STATUS_LABELS[cheque.status] ?? cheque.status}
            </Badge>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Bank</p>
            <p className="mt-0.5 font-medium">
              {cheque.bankName || bank?.description || cheque.bankAccountCode || "—"}
              {cheque.bankBranch ? ` (${cheque.bankBranch})` : ""}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Direction / Cleared</p>
            <p className="mt-0.5 font-medium">
              {cheque.direction || "—"}
              {cheque.clearedDate ? ` · ${formatDate(cheque.clearedDate)}` : ""}
            </p>
          </div>
        </div>
      );
    }
  } else if (target.kind === "voucher") {
    const voucher = voucherMap.get(target.number);
    if (voucher) {
      sectionPage = canOpen("payment") ? "payment" : "paymentView";
      sectionLabel = "Open Payments / Receipts";
      title = `${voucher.number} · ${voucher.type}`;
      subtitle = `${formatDate(voucher.date)}${voucher.reference ? ` · Ref: ${voucher.reference}` : ""}`;
      body = (
        <div className="space-y-4">
          {voucher.narration && (
            <p className="rounded-md border bg-muted/20 px-3 py-2 text-sm text-muted-foreground">
              {voucher.narration}
            </p>
          )}
          {voucher.sourceChallan && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>Source challan:</span>
              {renderLink(
                voucher.sourceChallan,
                { kind: "challan", number: voucher.sourceChallan },
                "font-medium text-foreground",
              )}
            </div>
          )}
          <Table tableContainerClassName="max-h-64 overflow-auto rounded-md border">
            <TableHeader>
              <TableRow>
                <TableHead>Account</TableHead>
                <TableHead className="text-right">Debit</TableHead>
                <TableHead className="text-right">Credit</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {voucher.lines.map((line, index) => {
                const account = accountMap.get(line.accountCode);
                return (
                  <TableRow key={`${line.accountCode}-${index}`}>
                    <TableCell>
                      {canOpen("accounts") && account ? (
                        renderLink(account.description, { kind: "account", code: account.code }, "font-medium")
                      ) : (
                        <span className="font-medium">{line.accountCode}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{line.debit ? money(line.debit) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{line.credit ? money(line.credit) : "—"}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {!!voucher.allocations?.length && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Allocated challans</p>
              <div className="flex flex-wrap gap-3 text-sm">
                {voucher.allocations.map((alloc) => (
                  <span key={alloc.challanNumber}>
                    {renderLink(
                      `${alloc.challanNumber} · ${money(alloc.allocatedAmount)}`,
                      { kind: "challan", number: alloc.challanNumber },
                    )}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      );
    }
  } else if (target.kind === "account") {
    const account = accountMap.get(target.code);
    if (account) {
      sectionPage = "accounts";
      sectionLabel = "Open Chart of Accounts";
      title = `${account.code} — ${account.description}`;
      subtitle = account.parentCode
        ? `Under ${accountMap.get(account.parentCode)?.description ?? account.parentCode}`
        : "Top-level account";
      const signedOpening =
        account.openingBalanceSide === "CREDIT"
          ? -account.openingBalance
          : account.openingBalance;
      const closing = account.closingBalance ?? signedOpening;
      const recentPartyChallans = challans
        .filter((row) => row.party === account.code)
        .slice(0, 5);
      body = (
        <div className="space-y-4">
          <div className="grid gap-3 rounded-lg border bg-muted/20 p-4 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs text-muted-foreground">Current balance</p>
              <p className="mt-0.5 text-base font-semibold tabular-nums">
                {money(Math.abs(closing))} {closing < 0 ? "Cr" : "Dr"}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Phone / Mobile</p>
              <p className="mt-0.5 font-medium">
                {[account.phoneNo, account.mobileNo].filter(Boolean).join(" · ") || "—"}
              </p>
            </div>
            {account.address && (
              <div className="sm:col-span-2">
                <p className="text-xs text-muted-foreground">Address</p>
                <p className="mt-0.5">{account.address}</p>
              </div>
            )}
          </div>
          {recentPartyChallans.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Recent challans</p>
              <div className="space-y-1">
                {recentPartyChallans.map((row) => (
                  <button
                    key={row.number}
                    type="button"
                    className="flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-sm hover:bg-muted/50"
                    onClick={() => onInspect({ kind: "challan", number: row.number })}
                  >
                    <span className="font-medium">{row.number} · {row.type}</span>
                    <span className="text-xs text-muted-foreground">{formatDate(row.date)}</span>
                    <span className="font-medium tabular-nums">{money(row.total)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      );
    }
  } else if (target.kind === "item") {
    const item = itemMap.get(target.code);
    if (item) {
      sectionPage = "items";
      sectionLabel = "Open Chart of Items";
      title = `${item.code} — ${item.description}`;
      subtitle = `Unit: ${item.unit || "—"}`;
      body = (
        <div className="space-y-4">
          <div className="grid gap-3 rounded-lg border bg-muted/20 p-4 text-sm sm:grid-cols-3">
            <div>
              <p className="text-xs text-muted-foreground">Stock on hand</p>
              <p className="mt-0.5 text-base font-semibold tabular-nums">
                {item.stockQuantity} {item.unit}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Purchase rate</p>
              <p className="mt-0.5 font-medium tabular-nums">{money(item.purchaseRate)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Sale rate</p>
              <p className="mt-0.5 font-medium tabular-nums">
                {item.saleRate != null ? money(item.saleRate) : "—"}
              </p>
            </div>
          </div>
          {!!item.stockBreakdown?.length && (
            <Table tableContainerClassName="max-h-56 overflow-auto rounded-md border">
              <TableHeader>
                <TableRow>
                  <TableHead>Brand</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {item.stockBreakdown.map((row, index) => (
                  <TableRow key={`${row.brand}-${row.category}-${row.location}-${index}`}>
                    <TableCell>{row.brand || "—"}</TableCell>
                    <TableCell>{row.category || "—"}</TableCell>
                    <TableCell>{row.location || "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.quantity}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      );
    }
  }

  return (
    <Dialog open={Boolean(target)} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[min(46rem,calc(100vw-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
        <DialogHeader className="border-b px-5 py-4 sm:px-6">
          <DialogTitle>{title}</DialogTitle>
          {subtitle && <DialogDescription>{subtitle}</DialogDescription>}
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          {body}
        </div>
        <DialogFooter className="mx-0 mb-0 rounded-none border-t px-5 py-4 pb-6 sm:px-6">
          {canGoBack && onBack && (
            <Button type="button" variant="outline" className="mr-auto" onClick={onBack}>
              <Mdl2Icon name="chevronLeft" data-icon="inline-start" />
              Back
            </Button>
          )}
          {sectionPage && canOpen(sectionPage) && (
            <Button type="button" variant="outline" onClick={() => openSection(sectionPage!)}>
              <Mdl2Icon name="arrowRight" data-icon="inline-start" />
              {sectionLabel}
            </Button>
          )}
          <Button type="button" onClick={() => onOpenChange(false)}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
