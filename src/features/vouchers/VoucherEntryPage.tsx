import { officeBridge } from "@/api/officeBridge";
import { Fragment, useEffect, useState } from "react";
import { Mdl2Icon } from "@/components/ui/mdl2-icon";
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
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DatePicker } from "@/components/forms/DatePicker";
import type { Account, Cheque, CompanyProfile, Voucher } from "@/types";
import { cashAndBankAccounts } from "@/lib/account-hierarchy";
import {
  PrintDocument,
  PrintPreviewDialog,
} from "@/features/printing/PrintDocument";
import { requestPrint } from "@/features/printing/request-print";
import { Checkbox } from "@/components/ui/checkbox";
import { BulkDeleteDialog, TableSelectionToolbar, toggleRowSelectionFromClick, useRowSelection, useTableActionShortcuts } from "@/components/tables/RowSelection";
import {
  Field,
  FormSelect,
  PakistaniNumberInput,
  PersistentSelectField,
} from "@/components/forms/Fields";
import { formatDate, formatMoney as money, todayIsoDate as today } from "@/lib/formatters";
import { PageHeader } from "@/components/layout/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type EntryLine = {
  accountCode: string;
  debit: string;
  credit: string;
  paymentMethod: "" | "CASH" | "CHEQUE";
  chequeNumber: string;
  narration: string;
};

type EntryType = "VOUCHER" | "JOURNAL VOUCHER" | "PAYMENT" | "RECEIPT";
const SAVE_AND_EXIT_OPTION = "__voucher_save_and_exit__";

export function VoucherEntryPage({
  type,
  accounts,
  cheques,
  vouchers,
  company,
  logo,
  onSave,
  onCreateCheque,
  onDelete,
}: {
  type: EntryType;
  accounts: Account[];
  cheques: Cheque[];
  vouchers: Voucher[];
  company: CompanyProfile | null;
  logo: string | null;
  onSave: (
    value: Voucher & { update?: boolean; __baseline?: Partial<Voucher> },
  ) => Promise<void>;
  onCreateCheque: (value: Cheque) => Promise<Cheque>;
  onDelete: (number: string) => Promise<void>;
}) {
  const [number, setNumber] = useState("");
  const [date, setDate] = useState(today());
  const [reference, setReference] = useState("");
  const [lines, setLines] = useState<EntryLine[]>([{ accountCode: "", debit: "", credit: "", paymentMethod: "CASH", chequeNumber: "", narration: "" }]);
  const [entryType, setEntryType] = useState<EntryType>(type);
  const [activeLineTab, setActiveLineTab] = useState<"CASH" | "CHEQUE">("CASH");
  const [entryQuery, setEntryQuery] = useState("");
  const [entryChequeFilter, setEntryChequeFilter] = useState("");
  const [expandedVouchers, setExpandedVouchers] = useState<Set<string>>(() => new Set());
  const [expandedPaymentGroups, setExpandedPaymentGroups] = useState<Set<string>>(() => new Set());
  const [expandedPaymentLines, setExpandedPaymentLines] = useState<Set<string>>(() => new Set());
  const lineFieldId = (
    method: "CASH" | "CHEQUE" | undefined,
    index: number,
  ) => {
    const suffix = index < 0 ? "empty" : String(index);
    return method === "CHEQUE"
      ? cheques.length ? `voucher-cheque-${suffix}` : `voucher-add-cheque-${suffix}`
      : `voucher-account-${suffix}`;
  };
  const firstActiveLineFieldId = (method = activeLineTab) => {
    const first = lines.findIndex((line) => line.paymentMethod === method);
    return lineFieldId(method, first);
  };
  const focusFirstActiveLineField = (method = activeLineTab) => {
    const id = firstActiveLineFieldId(method);
    window.setTimeout(() => document.getElementById(id)?.focus(), 0);
  };
  const addEntryLine = (
    focus = false,
    methodOverride?: "CASH" | "CHEQUE",
  ) => {
    const index = lines.length;
    const method = showJournalLineFields
      ? methodOverride ?? activeLineTab
      : undefined;
    setLines((current) => [
      ...current,
      {
        accountCode: "",
        debit: "",
        credit: "",
        paymentMethod: method ?? "",
        chequeNumber: "", narration: "",
      },
    ]);
    if (focus && method)
      window.setTimeout(
        () => document.getElementById(lineFieldId(method, index))?.focus(),
        50,
      );
  };
  const removeEntryLine = (
    index: number,
    method: "CASH" | "CHEQUE" | undefined,
  ) => {
    const remaining = lines.filter((_, row) => row !== index);
    const methodLines = remaining
      .map((line, row) => ({ line, row }))
      .filter(({ line }) => line.paymentMethod === method);
    const targetRow =
      methodLines.find(({ row }) => row >= index)?.row ??
      methodLines.at(-1)?.row ??
      -1;
    setLines(remaining);
    window.setTimeout(
      () => document.getElementById(lineFieldId(method, targetRow))?.focus(),
      0,
    );
  };
  const [editing, setEditing] = useState(false);
  const [baseline, setBaseline] = useState<Voucher | null>(null);
  const showJournalLineFields =
    entryType !== "VOUCHER" && (!editing || baseline?.type !== "VOUCHER");
  const simplePartyVoucher = showJournalLineFields && (entryType === "PAYMENT" || entryType === "RECEIPT");
  const partyAmountSide = entryType === "PAYMENT" ? "debit" : "credit";
  const [editorOpen, setEditorOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [printVoucher, setPrintVoucher] = useState<Voucher | null>(null);
  const [deleteVouchers, setDeleteVouchers] = useState<string[]>([]);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [newChequeOpen, setNewChequeOpen] = useState(false);
  const [newChequeSaving, setNewChequeSaving] = useState(false);
  const [newChequeNumber, setNewChequeNumber] = useState("");
  const [newChequeCheckNumber, setNewChequeCheckNumber] = useState("");
  const [newChequeBank, setNewChequeBank] = useState("");
  const bankAccounts = cashAndBankAccounts(accounts);
  const [newChequeDate, setNewChequeDate] = useState(today());
  const [newChequeParty, setNewChequeParty] = useState("");
  const [newChequeAmount, setNewChequeAmount] = useState("");
  const [newChequeLine, setNewChequeLine] = useState<number | null>(null);
  const visible = vouchers.filter(
    (voucher) =>
      (type === "JOURNAL VOUCHER"
        ? ["VOUCHER", "JOURNAL VOUCHER"].includes(voucher.type)
        : ["PAYMENT", "RECEIPT"].includes(voucher.type)) &&
      (!entryChequeFilter ||
        voucher.chequeNumber === entryChequeFilter ||
        voucher.lines.some(
          (line) => line.chequeNumber === entryChequeFilter,
        )) &&
      (!entryQuery ||
        `${voucher.number} ${voucher.reference} ${voucher.narration} ${voucher.lines.map((line) => `${line.accountCode} ${line.paymentMethod ?? ""} ${line.chequeNumber ?? ""}`).join(" ")}`
          .toLowerCase()
          .includes(entryQuery.toLowerCase())),
  );
  const { selectedIds, setSelectedIds, toggle, toggleAll } = useRowSelection(visible.map((voucher) => voucher.number));
  useTableActionShortcuts(selectedIds, (voucherNumber) => {
    const voucher = visible.find((entry) => entry.number === voucherNumber);
    if (voucher) edit(voucher);
  }, setDeleteVouchers);
  const clear = async () => {
    setEditing(false);
    setBaseline(null);
    setNumber("");
    setDate(today());
    setReference("");
    setLines([{ accountCode: "", debit: "", credit: "", paymentMethod: "CASH", chequeNumber: "", narration: "" }]);
    setActiveLineTab("CASH");
    try {
      setNumber(await officeBridge.ids.next("voucher"));
      return true;
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not generate voucher number",
      );
      return false;
    }
  };
  const beginCreateCheque = async (lineIndex: number) => {
    try {
      const targetLineIndex = lineIndex < 0 ? lines.length : lineIndex;
      if (lineIndex < 0) {
        setLines((current) => [
          ...current,
          {
            accountCode: "",
            debit: "",
            credit: "",
            paymentMethod: "CHEQUE",
            chequeNumber: "",
            narration: "",
          },
        ]);
      }
      setNewChequeNumber(await officeBridge.ids.next("cheque"));
      setNewChequeCheckNumber("");
      setNewChequeBank(bankAccounts[0]?.code ?? "");
      setNewChequeDate(date || today());
      setNewChequeParty(lines[targetLineIndex]?.accountCode ?? "");
      const line = lines[targetLineIndex];
      const lineAmount = Math.max(
        Number(line?.debit) || 0,
        Number(line?.credit) || 0,
      );
      setNewChequeAmount(lineAmount > 0 ? String(lineAmount) : "");
      setNewChequeLine(targetLineIndex);
      setNewChequeOpen(true);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not prepare a new cheque",
      );
    }
  };
  const saveNewCheque = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (
      newChequeLine === null ||
      !newChequeBank ||
      !newChequeParty ||
      Number(newChequeAmount) <= 0
    )
      return;
    setNewChequeSaving(true);
    try {
      const created = await onCreateCheque({
        number: newChequeNumber,
        bankAccountCode: newChequeBank,
        date: newChequeDate,
        party: newChequeParty,
        amount: Number(newChequeAmount),
        status: "PENDING",
        checkNumber: newChequeCheckNumber,
        direction: "",
        clearedDate: "",
      });
      setLines((current) =>
        current.map((line, index) =>
          index === newChequeLine
            ? { ...line, chequeNumber: created.number }
            : line,
        ),
      );
      setNewChequeOpen(false);
      window.setTimeout(() => document.getElementById(`voucher-paid-to-${newChequeLine}`)?.focus(), 0);
      toast.success(`Cheque ${created.number} added`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not save cheque",
      );
    } finally {
      setNewChequeSaving(false);
    }
  };
  useEffect(() => {
    setEntryType(type);
    void clear();
  }, [type]);
  useEffect(() => {
    if (!editorOpen) return;
    const frame = window.requestAnimationFrame(() =>
      document.getElementById(type === "JOURNAL VOUCHER" ? "voucher-date" : "voucher-entry-type")?.focus(),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [editorOpen]);
  const edit = (voucher: Voucher) => {
    if (voucher.isAuto) {
      toast.info(
        `Voucher ${voucher.number} is a legacy challan-linked record. New challans do not create vouchers.`,
      );
      return;
    }
    setEditorOpen(true);
    setEntryType(voucher.type);
    setEditing(true);
    setBaseline(voucher);
    setNumber(voucher.number);
    setDate(voucher.date);
    setReference(voucher.reference);
    const visibleLines = voucher.lines.filter((line) => !line.systemGenerated);
    const hasLinePaymentDetails = visibleLines.some(
      (line) => line.paymentMethod || line.chequeNumber,
    );
    const mappedLines = visibleLines.map((line, index) => ({
        accountCode: line.accountCode,
        debit: String(line.debit),
        credit: String(line.credit),
        paymentMethod:
          line.paymentMethod ||
          (!hasLinePaymentDetails && index === 0
            ? (voucher.paymentMethod ?? "")
            : "CASH"),
        chequeNumber:
          line.chequeNumber ||
          (!hasLinePaymentDetails && index === 0
            ? (voucher.chequeNumber ?? "")
            : ""),
        narration: line.narration ?? "",
      }));
    const collapsedChequeLines: EntryLine[] = [];
    for (const line of mappedLines) {
      if (line.paymentMethod !== "CHEQUE" || !line.chequeNumber) {
        collapsedChequeLines.push(line);
        continue;
      }
      const existingIndex = collapsedChequeLines.findIndex(
        (candidate) => candidate.paymentMethod === "CHEQUE" && candidate.chequeNumber === line.chequeNumber,
      );
      if (existingIndex < 0) collapsedChequeLines.push(line);
      else {
        const cheque = cheques.find((entry) => entry.number === line.chequeNumber);
        if (cheque && line.accountCode !== cheque.party) {
          collapsedChequeLines[existingIndex] = { ...collapsedChequeLines[existingIndex], accountCode: line.accountCode };
        }
      }
    }
    setLines(collapsedChequeLines);
    setActiveLineTab(
      voucher.lines.some((line) => line.paymentMethod === "CHEQUE") ||
        (!hasLinePaymentDetails && voucher.paymentMethod === "CHEQUE")
        ? "CHEQUE"
        : "CASH",
    );
  };
  const isEmptyEntryLine = (line: EntryLine) =>
    !line.accountCode &&
    !line.debit &&
    !line.credit &&
    !line.chequeNumber;
  const submit = async (addAnother = false) => {
    const enteredLines = lines.filter((line) => !isEmptyEntryLine(line));
    if (
      showJournalLineFields &&
      enteredLines.some(
        (line) => line.paymentMethod === "CHEQUE" && !line.chequeNumber,
      )
    ) {
      toast.error("Select a cheque ID for every entry marked Cheque");
      return;
    }
    setSaving(true);
    try {
      const voucherLines: Voucher["lines"] = enteredLines.flatMap((line) => {
        if (showJournalLineFields && line.paymentMethod === "CHEQUE") {
          const cheque = cheques.find((entry) => entry.number === line.chequeNumber);
          if (!cheque || !line.accountCode) return [];
          const paidToLine = {
            accountCode: line.accountCode,
            debit: simplePartyVoucher ? (partyAmountSide === "debit" ? cheque.amount : 0) : (cheque.direction === "RECEIPT" ? cheque.amount : 0),
            credit: simplePartyVoucher ? (partyAmountSide === "credit" ? cheque.amount : 0) : (cheque.direction === "PAYMENT" ? cheque.amount : 0),
            paymentMethod: "CHEQUE" as const,
            chequeNumber: line.chequeNumber,
          };
          return [{ ...paidToLine, narration: line.narration }];
        }
        const amount = Number(line.debit || line.credit || 0);
        return [{
          accountCode: line.accountCode,
          debit: simplePartyVoucher ? (partyAmountSide === "debit" ? amount : 0) : Number(line.debit || 0),
          credit: simplePartyVoucher ? (partyAmountSide === "credit" ? amount : 0) : Number(line.credit || 0),
          paymentMethod: showJournalLineFields ? line.paymentMethod : "",
          chequeNumber: "",
          narration: line.narration,
        }];
      });
      if (simplePartyVoucher) {
        const offsetSide = partyAmountSide === "debit" ? "credit" : "debit";
        const cashAmount = enteredLines.filter((line) => line.paymentMethod === "CASH").reduce((sum, line) => sum + Number(line.debit || line.credit || 0), 0);
        const chequeAmount = enteredLines.filter((line) => line.paymentMethod === "CHEQUE").reduce((sum, line) => {
          const cheque = cheques.find((entry) => entry.number === line.chequeNumber);
          return sum + (cheque?.amount ?? 0);
        }, 0);
        for (const [accountCode, amount, method] of [["1101", cashAmount, "CASH"], ["1102", chequeAmount, "CHEQUE"]] as const) {
          if (amount <= 0) continue;
          voucherLines.push({ accountCode, debit: offsetSide === "debit" ? amount : 0, credit: offsetSide === "credit" ? amount : 0, paymentMethod: method, chequeNumber: "", narration: `Automatic ${accountCode === "1101" ? "Cash in Hand" : "Cheques in Hand"} offset`, systemGenerated: true });
        }
      }
      await onSave({
        number,
        date,
        narration: "",
        reference,
        type: editing && baseline?.type === "VOUCHER" ? "VOUCHER" : entryType,
        paymentMethod: "",
        lines: voucherLines,
        update: editing,
        ...(editing && baseline ? { __baseline: baseline } : {}),
      });
      if (addAnother) {
        await clear();
        window.setTimeout(
          () => document.getElementById("voucher-date")?.focus(),
          0,
        );
      } else setEditorOpen(false);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : typeof error === "string" && error.trim()
            ? error
            : "Could not save voucher",
      );
    } finally {
      setSaving(false);
    }
  };
  const printColumns =
    printVoucher?.type === "JOURNAL VOUCHER"
      ? ["Account", "Cash / Cheque", "Debit", "Credit", "Narration"]
      : ["Account", "Debit", "Credit", "Narration"];
  const printRows =
    printVoucher?.lines.filter((line) => !line.systemGenerated).map((line) => [
      `${line.accountCode} — ${accounts.find((account) => account.code === line.accountCode)?.description ?? ""}`,
      ...(printVoucher.type === "JOURNAL VOUCHER"
        ? [
            line.paymentMethod === "CASH"
              ? "Cash"
              : line.paymentMethod === "CHEQUE"
                ? `Cheque${line.chequeNumber ? ` · ${line.chequeNumber}` : ""}`
                : "—",
          ]
        : []),
      money(line.debit),
      money(line.credit),
      line.narration || "—",
    ]) ?? [];
  const updateEntryLine = (
    index: number,
    method: "CASH" | "CHEQUE" | undefined,
    updates: Partial<EntryLine>,
  ) => {
    setLines((current) => index < 0
      ? [...current, {
          accountCode: "",
          debit: "",
          credit: "",
          paymentMethod: method ?? "",
          chequeNumber: "",
          narration: "",
          ...updates,
        }]
      : current.map((entry, row) => row === index ? { ...entry, ...updates } : entry));
  };
  const selectPaidToAccount = (index: number, accountCode: string) => {
    setLines((current) => {
      return index < 0
        ? [...current, {
            accountCode,
            debit: "",
            credit: "",
            paymentMethod: "CHEQUE" as const,
            chequeNumber: "",
            narration: "",
          }]
        : current.map((line, row) => row === index ? { ...line, accountCode } : line);
    });
  };
  const continueEntryLine = (
    index: number,
    method: "CASH" | "CHEQUE",
  ) => {
    const nextIndex = lines.findIndex(
      (line, lineIndex) =>
        lineIndex > index && line.paymentMethod === method,
    );
    if (nextIndex >= 0) {
      window.setTimeout(
        () => document.getElementById(lineFieldId(method, nextIndex))?.focus(),
        0,
      );
      return;
    }
    addEntryLine(true, method);
  };
  const renderLineTable = (method?: "CASH" | "CHEQUE") => {
    const matchingLines = lines.map((line, index) => ({ line, index }))
      .filter(({ line }) => !method || line.paymentMethod === method);
    const displayLines = matchingLines.length > 0
      ? matchingLines
      : method
        ? [{
            line: { accountCode: "", debit: "", credit: "", paymentMethod: method, chequeNumber: "", narration: "" } satisfies EntryLine,
            index: -1,
          }]
        : [];
    return (
    <div className="overflow-x-auto rounded-[2px] border" onKeyDown={(event) => {
      if (event.key === "Enter" && event.target instanceof HTMLInputElement)
        event.preventDefault();
    }}>
          <Table
            managed={false}
            className={`${method === "CHEQUE" ? "voucher-cheque-lines-table" : "min-w-[68rem]"} table-fixed`}
          >
        <TableHeader>
          <TableRow>
            {method === "CASH" && <TableHead className="w-64">Account <span aria-hidden="true" className="text-destructive">*</span></TableHead>}
            {method === "CHEQUE" && <><TableHead>Cheque ID</TableHead><TableHead>Cheque Of</TableHead><TableHead>Cheque No.</TableHead><TableHead>Cheque Date</TableHead><TableHead>Paid to</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>Narration</TableHead></>}
            {method === "CASH" && <>{simplePartyVoucher ? <TableHead className="w-36">{entryType === "PAYMENT" ? "Payment amount" : "Receipt amount"}</TableHead> : <><TableHead className="w-36">Debit</TableHead><TableHead className="w-36">Credit</TableHead></>}<TableHead>Narration</TableHead></>}
            <TableHead className="w-16 pr-5" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {displayLines.map(({ line, index }) => (
            (() => {
              const methodLineIndexes = lines
                .map((entry, entryIndex) => ({ entry, entryIndex }))
                .filter(({ entry }) => entry.paymentMethod === method);
              const isLastMethodLine = index < 0
                ? methodLineIndexes.length === 0
                : methodLineIndexes.at(-1)?.entryIndex === index;
              const canSaveAndExit =
                !editing && methodLineIndexes.length > 1 && isLastMethodLine;
              const chequeOptions = [
                ...(method === "CHEQUE" && canSaveAndExit
                  ? [SAVE_AND_EXIT_OPTION]
                  : []),
                ...cheques.filter((cheque) => cheque.number === line.chequeNumber || !lines.some((used, usedIndex) => usedIndex !== index && used.paymentMethod === "CHEQUE" && used.chequeNumber === cheque.number)),
              ];
              return (
              <TableRow
                key={index < 0 ? `empty-${method}` : index}
              >
                {method === "CASH" && <TableCell className="w-64 min-w-0 align-top">
                  <FormSelect
                    id={`voucher-account-${index < 0 ? `empty-${method}` : index}`}
                    value={line.accountCode}
                    onChange={(accountCode) => {
                      if (accountCode === SAVE_AND_EXIT_OPTION) {
                        void submit();
                        return;
                      }
                      updateEntryLine(index, method, { accountCode });
                    }}
                    options={[
                      ...(method === "CASH" && canSaveAndExit
                        ? [{ value: SAVE_AND_EXIT_OPTION, label: "Save & exit" }]
                        : []),
                      ...accounts.map((account) => ({ value: account.code, label: `${account.description} — ${account.code}` })),
                    ]}
                    placeholder="Select account"
                    searchable
                    emptyHint="Add accounts in Chart of Accounts, then return here."
                  />
                </TableCell>}
                {method === "CHEQUE" && (
                  <TableCell className="min-w-0 align-top">
                    <div className="flex min-w-0 items-start gap-1.5">
                        <div className="min-w-0 flex-1">
                        {cheques.length ? (
                          <PersistentSelectField
                            id={`voucher-cheque-${index < 0 ? "empty" : index}`}
                            value={line.chequeNumber}
                            nextFocusId={`voucher-paid-to-${index < 0 ? lines.length : index}`}
                            onChange={(chequeNumber) => {
                              if (chequeNumber === SAVE_AND_EXIT_OPTION) {
                                void submit();
                                return;
                              }
                              updateEntryLine(index, method, {
                                chequeNumber,
                              });
                              if (index < 0) {
                                const paidToId = `voucher-paid-to-${lines.length}`;
                                window.setTimeout(
                                  () =>
                                    document.getElementById(paidToId)?.focus(),
                                  50,
                                );
                              }
                            }}
                            options={chequeOptions.map((option) => typeof option === "string" ? option : option.number)}
                            optionLabel={(option) => {
                              if (option === SAVE_AND_EXIT_OPTION) return "Save & exit";
                              const cheque = cheques.find((entry) => entry.number === option);
                              if (!cheque) return option;
                              const bank = cheque.bankName || accounts.find((account) => account.code === cheque.bankAccountCode)?.description || "Bank —";
                              const partyName = accounts.find((account) => account.code === cheque.party)?.description ?? cheque.party;
                              const statusLabel = { PENDING: "Pending", CLEARED: "Cleared", BOUNCED: "Bounced", RETURNED: "Returned", CANCELLED: "Cancelled" }[cheque.status] ?? cheque.status;
                              return `${cheque.number} · ${bank} · No. ${cheque.checkNumber || "—"} · ${partyName} · ${formatDate(cheque.date)} · ${money(cheque.amount)} · ${statusLabel}`;
                            }}
                            optionSearchText={(option) => {
                              if (option === SAVE_AND_EXIT_OPTION) return "Save & exit";
                              const cheque = cheques.find((entry) => entry.number === option);
                              if (!cheque) return option;
                              const bank = cheque.bankName || accounts.find((account) => account.code === cheque.bankAccountCode)?.description || "Bank —";
                              const partyName = accounts.find((account) => account.code === cheque.party)?.description ?? cheque.party;
                              return `${cheque.number} ${cheque.checkNumber} ${bank} ${cheque.bankBranch} ${partyName} ${cheque.date} ${cheque.amount} ${cheque.status}`;
                            }}
                            searchable
                            triggerClassName="[&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:overflow-hidden [&_[data-slot=select-value]]:text-ellipsis"
                          />
                        ) : (
                          <Button id={`voucher-add-cheque-${index < 0 ? "empty" : index}`} type="button" variant="outline" className="h-10 w-full justify-start text-muted-foreground" onClick={() => void beginCreateCheque(index)}>
                            Add a new cheque
                          </Button>
                        )}
                      </div>
                      <Button type="button" variant="outline" size="icon" className="shrink-0" aria-label="Add cheque" title="Add cheque without leaving this voucher" onClick={() => void beginCreateCheque(index)}>
                        <Mdl2Icon name="add" />
                      </Button>
                    </div>
                  </TableCell>
                )}
                {method === "CHEQUE" && (() => {
                  const cheque = cheques.find((entry) => entry.number === line.chequeNumber);
                  return <>
                    <TableCell className="min-w-0"><Input className="min-w-0 truncate" aria-label={`Cheque Of ${line.chequeNumber}`} title={accounts.find((account) => account.code === cheque?.party)?.description ?? cheque?.party ?? ""} value={accounts.find((account) => account.code === cheque?.party)?.description ?? cheque?.party ?? ""} readOnly tabIndex={-1} onMouseDown={(event) => event.preventDefault()} /></TableCell>
                    <TableCell className="min-w-0"><Input className="min-w-0 tabular-nums" aria-label={`Cheque No. ${line.chequeNumber}`} value={cheque?.checkNumber ?? ""} readOnly tabIndex={-1} onMouseDown={(event) => event.preventDefault()} /></TableCell>
                    <TableCell className="min-w-0"><Input className="min-w-0" aria-label={`Cheque Date ${line.chequeNumber}`} value={cheque?.date ? formatDate(cheque.date) : ""} readOnly tabIndex={-1} onMouseDown={(event) => event.preventDefault()} /></TableCell>
                    <TableCell className="min-w-0"><FormSelect id={`voucher-paid-to-${index < 0 ? "empty" : index}`} value={line.accountCode} onChange={(accountCode) => selectPaidToAccount(index, accountCode)} options={accounts.map((account) => ({ value: account.code, label: `${account.description} — ${account.code}` }))} placeholder="Select account" searchable /></TableCell>
                    <TableCell className="min-w-0"><Input className="min-w-0 text-right tabular-nums" aria-label={`Cheque amount ${line.chequeNumber}`} value={cheque ? money(cheque.amount) : ""} readOnly tabIndex={-1} onMouseDown={(event) => event.preventDefault()} /></TableCell>
                    <TableCell className="min-w-0"><Input className="min-w-0" id={`voucher-narration-${index < 0 ? "empty" : index}`} aria-label={`Narration line ${index + 1}`} value={line.narration} onChange={(event) => updateEntryLine(index, method, { narration: event.target.value })} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); continueEntryLine(index, "CHEQUE"); } }} /></TableCell>
                  </>;
                })()}
                {method === "CASH" && <TableCell className="min-w-0 align-top">
                  <PakistaniNumberInput id={`voucher-debit-${index < 0 ? "empty" : index}`} aria-label={simplePartyVoucher ? `${entryType === "PAYMENT" ? "Payment" : "Receipt"} amount` : `Debit line ${index < 0 ? "new" : index + 1}`} className="min-w-0" value={simplePartyVoucher ? (line.debit || line.credit) : line.debit} onChange={(value) => updateEntryLine(index, method, simplePartyVoucher ? { debit: value, credit: "" } : { debit: value, credit: value ? "" : line.credit })} onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      const suffix = index < 0 ? String(lines.length) : String(index);
                      const targetId = line.debit
                        ? `voucher-cash-narration-${suffix}`
                        : `voucher-credit-${index < 0 ? "empty" : index}`;
                      window.setTimeout(() => document.getElementById(targetId)?.focus(), 0);
                    }
                  }} />
                </TableCell>}
                {method === "CASH" && !simplePartyVoucher && <TableCell className="min-w-0 align-top">
                  <PakistaniNumberInput id={`voucher-credit-${index < 0 ? "empty" : index}`} aria-label={`Credit line ${index < 0 ? "new" : index + 1}`} className="min-w-0" value={line.credit} onChange={(value) => updateEntryLine(index, method, { credit: value, debit: value ? "" : line.debit })} onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      window.setTimeout(() => document.getElementById(`voucher-cash-narration-${index < 0 ? "empty" : index}`)?.focus(), 0);
                    }
                  }} />
                </TableCell>}
                {method === "CASH" && <TableCell><Input id={`voucher-cash-narration-${index < 0 ? "empty" : index}`} aria-label={`Narration line ${index + 1}`} value={line.narration} onChange={(event) => updateEntryLine(index, method, { narration: event.target.value })} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); continueEntryLine(index, "CASH"); } }} /></TableCell>}
                <TableCell className="w-16 pr-5 align-top">
                  <div className="flex justify-end pr-1">
                    <Button type="button" size="icon-sm" variant="destructive" className="disabled:opacity-80" aria-label="Remove line" disabled={index < 0 || (!showJournalLineFields && lines.length <= 2)} onClick={() => removeEntryLine(index, method)}>
                      <Mdl2Icon name="delete" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
              );
            })()
            ))}
        </TableBody>
      </Table>
    </div>
    );
  };
  return (
    <section className="flex flex-col gap-4">
      <PageHeader
        title={type === "JOURNAL VOUCHER" ? "Journal Voucher" : "Payment / Receipt"}
        description={type === "JOURNAL VOUCHER" ? "Record a journal voucher." : "Record a simple payment or receipt for a party."}
      />
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="flex max-h-[92vh] w-[min(98vw,80rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
          <DialogHeader className="border-b px-6 py-5">
            <DialogTitle>
              {editing
                ? `Edit ${number}`
                : `New ${entryType === "RECEIPT" ? "receipt" : "payment"} entry`}
            </DialogTitle>
            <DialogDescription>
              Enter the party transaction details. Link a cheque record when the payment or receipt uses a cheque.
            </DialogDescription>
          </DialogHeader>
          <form
                onSubmit={(event) => { event.preventDefault(); void submit(); }}
                onKeyDown={(event) => {
                  const target = event.target as HTMLElement;
                  const combobox = target.closest<HTMLElement>('[role="combobox"]');
                  const tab = target.closest<HTMLElement>('[role="tab"]');
                  if (
                    event.key === "Tab" &&
                    showJournalLineFields &&
                    entryType !== "RECEIPT" &&
                    (tab ||
                      Boolean(target.closest('[data-slot="tabs-content"]')))
                  ) {
                    event.preventDefault();
                    const currentTab =
                      tab?.id === "voucher-method-cash"
                        ? "CASH"
                        : tab?.id === "voucher-method-cheque"
                          ? "CHEQUE"
                          : activeLineTab;
                    const nextTab = currentTab === "CASH" ? "CHEQUE" : "CASH";
                    setActiveLineTab(nextTab);
                    focusFirstActiveLineField(nextTab);
                  } else if (
                    event.key === "Enter" &&
                    combobox &&
                    combobox.getAttribute("aria-expanded") !== "true"
                  ) {
                    if (combobox.id.startsWith("voucher-cheque-")) {
                      const suffix = combobox.id.replace("voucher-cheque-", "");
                      const index = Number(suffix);
                      const hasCheque =
                        suffix === "empty"
                          ? false
                          : Boolean(lines[index]?.chequeNumber);
                      if (hasCheque) {
                        event.preventDefault();
                        document
                          .getElementById(`voucher-paid-to-${suffix}`)
                          ?.focus();
                      }
                    } else if (combobox.id.startsWith("voucher-paid-to-")) {
                      const suffix = combobox.id.replace("voucher-paid-to-", "");
                      const index = Number(suffix);
                      const hasAccount = suffix === "empty" ? false : Boolean(lines[index]?.accountCode);
                      if (hasAccount) {
                        event.preventDefault();
                        document.getElementById(`voucher-narration-${suffix}`)?.focus();
                      }
                    }
                  } else if (event.key === "Enter" && target.getAttribute("role") === "tab") {
                    event.preventDefault();
                    focusFirstActiveLineField();
                  }
                }}
                className="flex min-h-0 flex-1 flex-col"
              >
                <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-5">
                <div className="flex flex-col gap-3">
                    <div className={`grid grid-cols-1 gap-4 ${type === "JOURNAL VOUCHER" ? "sm:grid-cols-2" : "sm:grid-cols-[minmax(9rem,auto)_minmax(0,1fr)_minmax(12rem,1fr)]"}`}>
                      <div className="flex flex-col gap-1 text-sm"><span className="text-muted-foreground">Voucher ID:</span><span className="font-medium tabular-nums">{number}</span></div>
                      {type !== "JOURNAL VOUCHER" && (
                        <Field label="Entry type" id="voucher-entry-type" className="min-w-0" required>
                          <FormSelect
                            id="voucher-entry-type"
                            value={entryType}
                            onChange={(value) => setEntryType(value as "PAYMENT" | "RECEIPT")}
                            options={[{ value: "PAYMENT", label: "Payment" }, { value: "RECEIPT", label: "Receipt" }]}
                            placeholder="Select entry type"
                            ariaLabel="Payment or receipt"
                            searchable
                            clearable={false}
                            nextFocusId="voucher-date"
                          />
                        </Field>
                      )}
                      <Field label="Date" id="voucher-date" required><DatePicker id="voucher-date" value={date} onChange={setDate} nextFocusId={entryType === "PAYMENT" && showJournalLineFields ? "voucher-method-cash" : firstActiveLineFieldId("CASH")} required /></Field>
                    </div>
                    {showJournalLineFields && entryType !== "RECEIPT" ? (
                      <Tabs
                        value={activeLineTab}
                        onValueChange={(value) => {
                          if (value === "CASH" || value === "CHEQUE") {
                            const focused = document.activeElement;
                            setActiveLineTab(value);
                            if (
                              focused instanceof HTMLElement &&
                              focused.closest('[data-slot="tabs-content"]')
                            )
                              focusFirstActiveLineField(value);
                          }
                        }}
                        className="gap-3"
                      >
                        <TabsList className="grid w-full max-w-sm grid-cols-2">
                          <TabsTrigger id="voucher-method-cash" value="CASH" onMouseDown={(event) => event.preventDefault()}>
                            Cash ({lines.filter((line) => line.paymentMethod === "CASH").length})
                          </TabsTrigger>
                          <TabsTrigger id="voucher-method-cheque" value="CHEQUE" onMouseDown={(event) => event.preventDefault()}>
                            Cheque ({lines.filter((line) => line.paymentMethod === "CHEQUE").length})
                          </TabsTrigger>
                        </TabsList>
                        <TabsContent value={activeLineTab} className="mt-0">
                          {renderLineTable(activeLineTab)}
                        </TabsContent>
                      </Tabs>
                    ) : renderLineTable(showJournalLineFields ? "CASH" : undefined)}
                  </div>
                </div>
                <DialogFooter className="mx-0 mb-0 mt-auto shrink-0 flex-row justify-end gap-2 rounded-none border-t bg-muted/60 px-6 py-4">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setEditorOpen(false)}
                  >
                    Cancel
                  </Button>
                  {!editing && <Button type="button" variant="secondary" data-operator-save-and-add onClick={() => void submit(true)} disabled={saving || accounts.length < 1}>{saving ? "Saving…" : "Post and add another"}</Button>}
                  <Button
                    className={!editing ? "sr-only" : undefined}
                    tabIndex={!editing ? -1 : undefined}
                    data-operator-save
                    title="Save voucher (Ctrl+S)"
                    type="submit"
                    disabled={
                      saving ||
                      accounts.length < 1
                    }
                  >
                    {saving
                      ? "Saving…"
                      : editing
                        ? "Update voucher"
                        : "Post voucher"}
                  </Button>
                </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={newChequeOpen} onOpenChange={setNewChequeOpen}>
        <DialogContent className="flex max-h-[90vh] w-[min(92vw,38rem)] flex-col gap-0 overflow-y-auto p-0 sm:max-w-none">
          <form
            onSubmit={(event) => void saveNewCheque(event)}
            className="flex flex-col gap-0"
          >
            <DialogHeader>
              <DialogTitle>Add cheque to this voucher</DialogTitle>
              <DialogDescription>
                Save a pending cheque record and link it to the selected journal
                line.
              </DialogDescription>
            </DialogHeader>
            <div className="bg-background px-5 py-4">
            <FieldGroup className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Cheque ID" id="journal-new-cheque-id">
                <Input
                  id="journal-new-cheque-id"
                  value={newChequeNumber}
                  disabled
                />
              </Field>
              <Field label="Check number" id="journal-new-cheque-check-number">
                <Input
                  id="journal-new-cheque-check-number"
                  value={newChequeCheckNumber}
                  onChange={(event) =>
                    setNewChequeCheckNumber(event.target.value)
                  }
                  placeholder="Optional bank check number"
                />
              </Field>
              <Field label="Cash or bank account" id="journal-new-cheque-bank" required>
                <FormSelect
                  id="journal-new-cheque-bank"
                  value={newChequeBank}
                  onChange={setNewChequeBank}
                  options={bankAccounts.map((account) => ({
                    value: account.code,
                    label: `${account.description} — ${account.code}`,
                  }))}
                  placeholder="Select account"
                  emptyHint="Add sub-accounts under Cash & Banks in Chart of Accounts."
                />
              </Field>
              <Field label="Cheque date" id="journal-new-cheque-date" required>
                <DatePicker
                  id="journal-new-cheque-date"
                  value={newChequeDate}
                  onChange={setNewChequeDate}
                  required
                />
              </Field>
              <Field
                label="Party account"
                id="journal-new-cheque-party"
                required
              >
                <FormSelect
                  id="journal-new-cheque-party"
                  value={newChequeParty}
                  onChange={setNewChequeParty}
                  options={accounts.map((account) => ({
                    value: account.code,
                    label: `${account.description} — ${account.code}`,
                  }))}
                  placeholder="Select party account"
                  searchable
                />
              </Field>
              <Field label="Amount" id="journal-new-cheque-amount" required>
                <PakistaniNumberInput
                  id="journal-new-cheque-amount"
                  value={newChequeAmount}
                  onChange={setNewChequeAmount}
                  required
                />
              </Field>
            </FieldGroup>
            </div>
            <DialogFooter className="mt-0 mx-0 mb-0 rounded-b-[2px] px-5 pt-4 pb-6">
              <Button
                type="button"
                variant="outline"
                onClick={() => setNewChequeOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={newChequeSaving || !bankAccounts.length || !accounts.length}
              >
                {newChequeSaving ? "Saving…" : "Save and select cheque"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <CardTitle className="text-base">Saved entries</CardTitle>
              <CardDescription className="mt-1">
                {visible.length} {visible.length === 1 ? "entry" : "entries"}
              </CardDescription>
            </div>
            <Button
              data-operator-new
              title="New voucher (Ctrl+N)"
              onClick={() => {
                void clear().then((reserved) => {
                  if (reserved) setEditorOpen(true);
                });
              }}
            >
              <Mdl2Icon name="add" data-icon="inline-start" />
              New entry
            </Button>
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 pt-0">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div
              className={`grid min-w-0 gap-2 ${cheques.length > 0 ? "sm:grid-cols-[minmax(14rem,1fr)_10rem] lg:w-[32rem]" : "sm:grid-cols-[minmax(14rem,24rem)] lg:w-full lg:max-w-sm"} lg:shrink-0`}
            >
              <div className="relative min-w-0">
                <Mdl2Icon name="search" className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  data-operator-search
                  title="Focus search (Ctrl+F)"
                  id="saved-voucher-search"
                  aria-label="Search saved entries"
                  value={entryQuery}
                  onChange={(event) => setEntryQuery(event.target.value)}
                  placeholder="Search entries"
                  className="h-10 min-w-0 pl-10"
                />
              </div>
              {cheques.length > 0 && (
                <FormSelect
                  id="saved-voucher-cheque-filter"
                  ariaLabel="Filter saved entries by cheque ID"
                  value={entryChequeFilter}
                  onChange={setEntryChequeFilter}
                  options={cheques.map((cheque) => ({
                    value: cheque.number,
                    label: cheque.number,
                  }))}
                  placeholder="Any cheque ID"
                />
              )}
            </div>
            <TableSelectionToolbar count={selectedIds.length} onDelete={() => setDeleteVouchers(selectedIds)} onClear={() => setSelectedIds([])} />
            <div className="flex shrink-0 items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => {
                setExpandedVouchers(new Set(visible.map((voucher) => voucher.number)));
                setExpandedPaymentGroups(new Set(visible.flatMap((voucher) => [
                  `${voucher.number}:CASH`,
                  `${voucher.number}:CHEQUE`,
                  `${voucher.number}:OTHER`,
                ])));
                setExpandedPaymentLines(new Set(visible.flatMap((voucher) => voucher.lines.map((_, index) => `${voucher.number}:${index}`))));
              }}>
                <Mdl2Icon name="add" data-icon="inline-start" />
                Expand all
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => {
                setExpandedVouchers(new Set());
                setExpandedPaymentGroups(new Set());
                setExpandedPaymentLines(new Set());
              }}>
                <Mdl2Icon name="remove" data-icon="inline-start" />
                Collapse all
              </Button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <Table filterable={false} className="w-full min-w-[78rem] table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10"><Checkbox aria-label="Select all vouchers" checked={visible.length > 0 && selectedIds.length === visible.length} indeterminate={selectedIds.length > 0 && selectedIds.length < visible.length} onCheckedChange={(checked) => toggleAll(checked === true)} /></TableHead>
                  <TableHead className="w-28">Date</TableHead>
                  <TableHead className="w-48">Number</TableHead>
                  <TableHead className="w-[28rem]">Cash / Cheque lines</TableHead>
                  <TableHead className="w-40 text-right">Debit</TableHead>
                  <TableHead className="w-40 text-right">Credit</TableHead>
                  <TableHead className="w-32 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((voucher) => {
                  const total = voucher.lines.reduce(
                    (sum, line) => sum + line.debit,
                    0,
                  );
                  const voucherLines = voucher.lines.filter((line) => !line.systemGenerated);
                  const expanded = expandedVouchers.has(voucher.number);
                  return (
                    <Fragment key={voucher.number}>
                    <TableRow onClick={(event) => toggleRowSelectionFromClick(event, () => toggle(voucher.number))} className="cursor-pointer" data-state={selectedIds.includes(voucher.number) ? "selected" : undefined}>
                      <TableCell><Checkbox aria-label={`Select voucher ${voucher.number}`} checked={selectedIds.includes(voucher.number)} onCheckedChange={() => toggle(voucher.number)} /></TableCell>
                      <TableCell className="whitespace-nowrap">{formatDate(voucher.date)}</TableCell>
                      <TableCell className="font-medium">
                        <div className="flex min-w-0 items-center gap-1 whitespace-nowrap">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="size-7 shrink-0"
                            aria-label={`${expanded ? "Collapse" : "Expand"} voucher ${voucher.number} lines`}
                            aria-expanded={expanded}
                            onClick={() => setExpandedVouchers((current) => {
                              const next = new Set(current);
                              if (next.has(voucher.number)) next.delete(voucher.number);
                              else next.add(voucher.number);
                              return next;
                            })}
                          >
                            {expanded ? <Mdl2Icon name="remove" /> : <Mdl2Icon name="add" />}
                          </Button>
                          {voucher.number}
                          {voucher.isAuto && (
                            <span className="ml-1 rounded-[2px] border border-border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-muted-foreground">
                              AUTO
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="w-[28rem] min-w-0 py-2">
                        {voucherLines.length ? (
                          <div className="grid gap-1.5">
                            {voucherLines.map((line, index) => {
                              const method = line.paymentMethod || voucher.paymentMethod;
                              const account = accounts.find((candidate) => candidate.code === line.accountCode);
                              return (
                                <div key={`${line.accountCode}:${index}`} className="flex min-w-0 items-center gap-2 text-xs">
                                  <span className={`shrink-0 rounded-sm border px-1.5 py-0.5 font-semibold ${method === "CHEQUE" ? "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300" : method === "CASH" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300" : "border-border bg-muted text-muted-foreground"}`}>
                                    {method === "CHEQUE" ? "Cheque" : method === "CASH" ? "Cash" : "Other"}
                                  </span>
                                  <span className="min-w-0 truncate font-medium" title={account?.description ?? line.accountCode}>{account?.description ?? line.accountCode}</span>
                                  {method === "CHEQUE" && line.chequeNumber && <span className="shrink-0 rounded-sm bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">#{line.chequeNumber}</span>}
                                </div>
                              );
                            })}
                          </div>
                        ) : <span className="text-xs text-muted-foreground">No cash / cheque lines</span>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {money(total)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {money(total)}
                      </TableCell>
                      <TableCell className="min-w-32">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            title="Print voucher"
                            aria-label="Print voucher"
                            onClick={() => {
                              setPrintVoucher(voucher);
                              setPrintPreviewOpen(true);
                            }}
                          >
                            <Mdl2Icon name="print" />
                          </Button>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            title={voucher.isAuto ? "Edit the linked challan to change this voucher" : "Edit voucher"}
                            aria-label="Edit voucher"
                            disabled={voucher.isAuto}
                            onClick={() => edit(voucher)}
                          >
                            <Mdl2Icon name="edit" />
                          </Button>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            title={voucher.isAuto ? "Delete the linked challan to remove this voucher" : "Delete voucher"}
                            aria-label="Delete voucher"
                            disabled={voucher.isAuto}
                            onClick={() => setDeleteVouchers([voucher.number])}
                          >
                            <Mdl2Icon name="delete" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                    {expanded && (["CASH", "CHEQUE", "OTHER"] as const).map((groupMethod) => {
                      const groupLines = voucher.lines.flatMap((line, index) => {
                        if (line.systemGenerated) return [];
                        const method = line.paymentMethod || voucher.paymentMethod || "";
                        const group = method === "CASH" ? "CASH" : method === "CHEQUE" ? "CHEQUE" : "OTHER";
                        return group === groupMethod ? [{ line, index }] : [];
                      });
                      if (groupMethod === "OTHER" && groupLines.length === 0) return null;
                      const groupLabel = groupMethod === "OTHER" ? "Other" : groupMethod === "CASH" ? "Cash" : "Cheque";
                      const groupKey = `${voucher.number}:${groupMethod}`;
                      const groupExpanded = expandedPaymentGroups.has(groupKey);
                      const groupDebit = groupLines.reduce((sum, { line }) => sum + line.debit, 0);
                      const groupCredit = groupLines.reduce((sum, { line }) => sum + line.credit, 0);
                      return (
                        <Fragment key={groupKey}>
                          <TableRow className="bg-muted/30">
                            <TableCell />
                            <TableCell />
                            <TableCell />
                            <TableCell className="w-[28rem]">
                              <div className="flex items-center gap-2 pl-2 font-medium">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  className="size-7 shrink-0"
                                  aria-label={`${groupExpanded ? "Collapse" : "Expand"} ${groupLabel} lines for voucher ${voucher.number}`}
                                  aria-expanded={groupExpanded}
                                  onClick={() => setExpandedPaymentGroups((current) => {
                                    const next = new Set(current);
                                    if (next.has(groupKey)) next.delete(groupKey);
                                    else next.add(groupKey);
                                    return next;
                                  })}
                                >
                                  {groupExpanded ? <Mdl2Icon name="remove" /> : <Mdl2Icon name="add" />}
                                </Button>
                                <Mdl2Icon name="cornerDownRight" className="size-4 shrink-0 text-muted-foreground" />
                                <span>{groupLabel}</span>
                                <span className="text-sm font-normal text-muted-foreground">({groupLines.length} {groupLines.length === 1 ? "line" : "lines"})</span>
                              </div>
                            </TableCell>
                            <TableCell className="text-right tabular-nums">{money(groupDebit)}</TableCell>
                            <TableCell className="text-right tabular-nums">{money(groupCredit)}</TableCell>
                            <TableCell />
                          </TableRow>
                          {groupExpanded && groupLines.map(({ line, index }) => {
                            const account = accounts.find((candidate) => candidate.code === line.accountCode);
                            const lineKey = `${voucher.number}:${index}`;
                            const lineExpanded = expandedPaymentLines.has(lineKey);
                            const method = line.paymentMethod || voucher.paymentMethod;
                            const cheque = method === "CHEQUE" ? cheques.find((candidate) => candidate.number === line.chequeNumber) : undefined;
                            return (
                              <Fragment key={lineKey}>
                                <TableRow className="bg-muted/10">
                                  <TableCell />
                                  <TableCell />
                                  <TableCell />
                                  <TableCell className="w-[28rem]">
                                    <div className="flex min-w-0 items-center gap-1 pl-10 text-sm">
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon-sm"
                                        className="size-7 shrink-0"
                                        aria-label={`${lineExpanded ? "Collapse" : "Expand"} ${groupLabel} line ${index + 1}`}
                                        aria-expanded={lineExpanded}
                                        onClick={() => setExpandedPaymentLines((current) => {
                                          const next = new Set(current);
                                          if (next.has(lineKey)) next.delete(lineKey);
                                          else next.add(lineKey);
                                          return next;
                                        })}
                                      >
                                        {lineExpanded ? <Mdl2Icon name="remove" /> : <Mdl2Icon name="add" />}
                                      </Button>
                                      <span className="min-w-0 truncate">{account?.description ?? line.accountCode}</span>
                                      {method === "CHEQUE" && line.chequeNumber && <span className="shrink-0 text-muted-foreground">· {line.chequeNumber}</span>}
                                    </div>
                                  </TableCell>
                                  <TableCell className="text-right tabular-nums">{money(line.debit)}</TableCell>
                                  <TableCell className="text-right tabular-nums">{money(line.credit)}</TableCell>
                                  <TableCell />
                                </TableRow>
                                {lineExpanded && (
                                  <TableRow className="bg-muted/5">
                                    <TableCell />
                                    <TableCell />
                                    <TableCell />
                                    <TableCell className="w-[28rem]">
                                      <dl className="grid gap-x-4 gap-y-1 pl-20 text-xs text-muted-foreground sm:grid-cols-2">
                                        <div><dt className="inline font-medium">Account code: </dt><dd className="inline">{line.accountCode}</dd></div>
                                        <div><dt className="inline font-medium">Method: </dt><dd className="inline">{groupLabel}</dd></div>
                                        {method === "CHEQUE" && <>
                                          <div><dt className="inline font-medium">Cheque ID: </dt><dd className="inline">{line.chequeNumber || "—"}</dd></div>
                                          {cheque?.checkNumber && <div><dt className="inline font-medium">Cheque number: </dt><dd className="inline">{cheque.checkNumber}</dd></div>}
                                        </>}
                                        <div className="sm:col-span-2"><dt className="inline font-medium">Narration: </dt><dd className="inline">{line.narration || "—"}</dd></div>
                                      </dl>
                                    </TableCell>
                                    <TableCell colSpan={3} />
                                  </TableRow>
                                )}
                              </Fragment>
                            );
                          })}
                        </Fragment>
                      );
                    })}
                    </Fragment>
                  );
                })}
                {!visible.length && (
                  <TableRow>
                    <TableCell
                      colSpan={7}
                      className="h-20 text-center text-muted-foreground"
                    >
                      No payment or receipt entries have been posted.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
      <BulkDeleteDialog ids={deleteVouchers} label="voucher" onOpenChange={(open) => { if (!open) setDeleteVouchers([]); }} onDelete={onDelete} onDeleted={(deleted) => setSelectedIds((current) => current.filter((number) => !deleted.includes(number)))} />
      {printVoucher && (
        <>
          <PrintDocument
            company={company}
            logo={logo}
            title={printVoucher.type}
            reportLayout
            reportFilters={[
              `Voucher No: ${printVoucher.number}`,
              `Date: ${formatDate(printVoucher.date)}`,
              ...(printVoucher.type !== "JOURNAL VOUCHER" && printVoucher.chequeNumber ? [`Cheque ID: ${printVoucher.chequeNumber}`] : []),
              ...(printVoucher.reference ? [`Reference: ${printVoucher.reference}`] : []),
              ...(printVoucher.narration ? [`Narration: ${printVoucher.narration}`] : []),
            ]}
            columns={printColumns}
            rows={printRows}
            total={money(
              printVoucher.lines.reduce((sum, line) => sum + line.debit, 0),
            )}
          />
          <PrintPreviewDialog
            open={printPreviewOpen}
            onOpenChange={setPrintPreviewOpen}
            onPrint={requestPrint}
            company={company}
            logo={logo}
            title={printVoucher.type}
            reportLayout
            reportFilters={[
              `Voucher No: ${printVoucher.number}`,
              `Date: ${formatDate(printVoucher.date)}`,
              ...(printVoucher.type !== "JOURNAL VOUCHER" && printVoucher.chequeNumber ? [`Cheque ID: ${printVoucher.chequeNumber}`] : []),
              ...(printVoucher.reference ? [`Reference: ${printVoucher.reference}`] : []),
              ...(printVoucher.narration ? [`Narration: ${printVoucher.narration}`] : []),
            ]}
            columns={printColumns}
            rows={printRows}
            total={money(
              printVoucher.lines.reduce((sum, line) => sum + line.debit, 0),
            )}
          />
        </>
      )}
    </section>
  );
}
