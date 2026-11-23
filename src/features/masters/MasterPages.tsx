import { Fragment, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Field as UiField,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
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
import type { Account, Bank, Item } from "@/types";
import { ConfirmActionDialog } from "@/components/feedback/ConfirmActionDialog";
import { TableSelectionToolbar } from "@/components/tables/RowSelection";
import { FormSectionHeading } from "@/components/forms/FormSectionHeading";
import { formatMoney as money } from "@/lib/formatters";
import { PersistentSelectField } from "@/components/forms/Fields";
import { FormSelect } from "@/components/forms/Fields";
import { PageHeader } from "@/components/layout/PageHeader";

export function MasterPage({
  title,
  description,
  search,
  onSearch,
  children,
}: {
  title: string;
  description: string;
  search: string;
  onSearch: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-5">
      <PageHeader
        title={title}
        description={description}
        actions={
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              data-operator-search
              title="Focus search (Ctrl+F)"
              className="pl-9"
              placeholder="Search records"
              value={search}
              onChange={(event) => onSearch(event.target.value)}
            />
          </div>
        }
      />
      {children}
    </section>
  );
}

type AccountTreeRow = { account: Account; depth: number; hasChildren: boolean };

function buildAccountTree(
  accounts: Account[],
  query: string,
): AccountTreeRow[] {
  const matches = new Set(
    accounts
      .filter((account) =>
        `${account.code} ${account.description}`
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      )
      .map((account) => account.code),
  );
  const included = new Set(matches);
  const orderedAccounts = [...accounts];
  const rootAccounts = orderedAccounts.filter(
      (account) =>
        !account.parentCode ||
        !accounts.some((candidate) => candidate.code === account.parentCode),
    );
  for (const account of orderedAccounts) {
    if (!matches.has(account.code)) continue;
    let parentCode = account.parentCode;
    while (parentCode && !included.has(parentCode)) {
      included.add(parentCode);
      parentCode =
        accounts.find((candidate) => candidate.code === parentCode)
          ?.parentCode ?? null;
    }
  }
  const children = new Map<string, Account[]>();
  for (const account of orderedAccounts) {
    if (
      !included.has(account.code) ||
      !account.parentCode ||
      !accounts.some((candidate) => candidate.code === account.parentCode)
    )
      continue;
    children.set(account.parentCode, [
      ...(children.get(account.parentCode) ?? []),
      account,
    ]);
  }
  const visible: AccountTreeRow[] = [];
  const visited = new Set<string>();
  const visit = (account: Account, depth: number) => {
    if (visited.has(account.code)) return;
    visited.add(account.code);
    const descendants = children.get(account.code) ?? [];
    visible.push({ account, depth, hasChildren: descendants.length > 0 });
    for (const child of descendants) visit(child, depth + 1);
  };
  for (const account of rootAccounts)
    if (included.has(account.code)) visit(account, 0);
  for (const account of orderedAccounts)
    if (included.has(account.code) && !visited.has(account.code))
      visit(account, 0);
  return visible;
}

export function AccountsTable({
  accounts,
  query,
  onSave,
  onDelete,
}: {
  accounts: Account[];
  query: string;
  onSave: (value: Account & { __baseline?: Partial<Account> }) => Promise<void>;
  onDelete: (code: string) => Promise<void>;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    setCollapsed(new Set());
  }, [query]);
  const treeRows = buildAccountTree(accounts, query);
  const shownRows: AccountTreeRow[] = [];
  const hiddenByCollapsedParent = new Set<string>();
  for (const row of treeRows) {
    if (
      row.account.parentCode &&
      hiddenByCollapsedParent.has(row.account.parentCode)
    )
      hiddenByCollapsedParent.add(row.account.code);
    else shownRows.push(row);
    if (row.hasChildren && collapsed.has(row.account.code))
      hiddenByCollapsedParent.add(row.account.code);
  }
  const rows = shownRows.map(({ account }) => [
    account.code,
    account.description,
    accounts.find((parent) => parent.code === account.parentCode)
      ?.description ?? "—",
    account.accountType,
    `${money(account.openingBalance)} ${account.openingBalanceSide === "CREDIT" ? "Cr" : "Dr"}`,
  ]);
  const records = shownRows.map(({ account }) => ({
    code: account.code,
    description: account.description,
    parentCode: account.parentCode ?? "",
    openingBalance: String(account.openingBalance),
    openingBalanceSide: account.openingBalanceSide,
    accountType: account.accountType,
    phoneNo: account.phoneNo ?? "",
    ntnNumber: account.ntnNumber ?? "",
    mobileNo: account.mobileNo ?? "",
    gstNo: account.gstNo ?? "",
    address: account.address ?? "",
    partyType: account.partyType ?? "",
    cashBank: account.cashBank ?? "",
  }));
  return (
    <MasterTable
      idKind="account"
      title="Accounts"
      createLabel="Add account"
      columns={[
        "Code",
        "Description",
        "Parent account",
        "Statement type",
        "Opening balance",
        "",
      ]}
      rows={rows}
      records={records}
      accountCodeRecords={accounts.map((account) => ({
        code: account.code,
        parentCode: account.parentCode ?? "",
      }))}
      baselineRecords={shownRows.map(({ account }) => account)}
      treeRows={shownRows.map(({ account, depth, hasChildren }) => ({
        code: account.code,
        depth,
        hasChildren,
        collapsed: collapsed.has(account.code),
        onToggle: () =>
          setCollapsed((current) => {
            const next = new Set(current);
            if (next.has(account.code)) next.delete(account.code);
            else next.add(account.code);
            return next;
          }),
      }))}
      fields={[
        {
          key: "code",
          label: "Account code",
          section: "Account details",
          auto: true,
        },
        { key: "description", label: "Description", required: true },
        { key: "phoneNo", label: "Phone no" },
        { key: "ntnNumber", label: "NTN Number" },
        { key: "mobileNo", label: "Mobile No" },
        { key: "gstNo", label: "G.S.T. no" },
        { key: "address", label: "Address" },
        {
          key: "partyType",
          label: "Account Type",
          type: "select",
          defaultValue: "",
          options: [
            { value: "", label: "Select account type" },
            { value: "SUPPLIER", label: "Supplier" },
            { value: "BANK ACCOUNT", label: "Bank Account" },
          ],
        },
        {
          key: "cashBank",
          label: "Cash / Bank",
          type: "select",
          defaultValue: "",
          options: [
            { value: "", label: "Select" },
            { value: "CASH", label: "Cash" },
            { value: "BANK", label: "Bank" },
          ],
        },
        {
          key: "parentCode",
          label: "Parent account",
          type: "select",
          emptyHint:
            "No parent accounts yet. Leave this blank to create a top-level account.",
          options: [
            { value: "", label: "Top-level account" },
            ...accounts.map((account) => ({
              value: account.code,
              label: `${account.description} — ${account.code}`,
            })),
          ],
        },
        {
          key: "accountType",
          label: "Statement type",
          section: "Statement classification",
          type: "select",
          defaultValue: "UNCLASSIFIED",
          options: [
            { value: "UNCLASSIFIED", label: "Unclassified" },
            { value: "ASSET", label: "Asset" },
            { value: "LIABILITY", label: "Liability" },
            { value: "EQUITY", label: "Equity" },
            { value: "INCOME", label: "Income" },
            { value: "EXPENSE", label: "Expense" },
          ],
        },
        {
          key: "openingBalance",
          label: "Opening balance",
          section: "Opening balance",
          type: "number",
        },
        {
          key: "openingBalanceSide",
          label: "Balance side",
          type: "select",
          defaultValue: "DEBIT",
          options: [
            { value: "DEBIT", label: "Debit" },
            { value: "CREDIT", label: "Credit" },
          ],
        },
      ]}
      onSave={async (value, baseline) =>
        onSave({
          code: value.code,
          description: value.description,
          parentCode: value.parentCode || null,
          openingBalance: Number(value.openingBalance),
          openingBalanceSide:
            value.openingBalanceSide as Account["openingBalanceSide"],
          accountType: value.accountType as Account["accountType"],
          phoneNo: value.phoneNo || "",
          ntnNumber: value.ntnNumber || "",
          mobileNo: value.mobileNo || "",
          gstNo: value.gstNo || "",
          address: value.address || "",
          partyType: (value.partyType || "") as Account["partyType"],
          cashBank: (value.cashBank || "") as Account["cashBank"],
          ...(baseline ? { __baseline: baseline as Partial<Account> } : {}),
        })
      }
      onDelete={onDelete}
    />
  );
}

export function ItemsTable({
  rows,
  locations,
  focusCode,
  onFocusHandled,
  onSave,
  onDelete,
}: {
  rows: Item[];
  locations: string[];
  focusCode?: string;
  onFocusHandled?: () => void;
  onSave: (
    value: Item & {
      quantityToAdd?: number;
      location?: string;
      __baseline?: Partial<Item>;
    },
  ) => Promise<void>;
  onDelete: (code: string) => Promise<void>;
}) {
  const [itemAttributes, setItemAttributes] = useState({ brands: [] as string[], categories: [] as string[] });
  useEffect(() => {
    void window.office.items.attributes().then(setItemAttributes).catch(() => {});
  }, []);
  return (
    <MasterTable
      idKind="item"
      focusCode={focusCode}
      onFocusHandled={onFocusHandled}
      title="Items"
      createLabel="Add item"
      columns={[
        "Code",
        "Name",
        "Quantity",
        "Item rate",
        "Purchase rate",
        "Sale rate",
        "",
      ]}
      rows={rows.map((row) => [
        row.code,
        row.description,
        String(row.stockQuantity ?? 0),
        row.itemRate ? money(row.itemRate) : "—",
        row.purchaseRate ? money(row.purchaseRate) : "—",
        row.saleRate ? money(row.saleRate) : "—",
      ])}
      records={rows.map((row) => ({
        ...row,
        brands: (row.brands ?? []).join("\u001f"),
        categories: (row.categories ?? []).join("\u001f"),
        stockQuantity: String(row.stockQuantity ?? 0),
        saleRate: String(row.saleRate) || "—",
        itemRate: String(row.itemRate) || "—",
        purchaseRate: String(row.purchaseRate) || "—",
      }))}
      baselineRecords={rows}
      fields={[
        {
          key: "brands",
          label: "Brands",
          section: "Item details",
          type: "persisted-multi-select",
          optionKind: "brand",
          options: itemAttributes.brands,
          searchable: true,
        },
        {
          key: "categories",
          label: "Categories",
          type: "persisted-multi-select",
          optionKind: "category",
          options: itemAttributes.categories,
          searchable: true,
        },
        {
          key: "code",
          label: "Item code",
          auto: true,
        },
        { key: "description", label: "Name", required: true },
        {
          key: "purchaseRate",
          label: "Item rate",
          section: "Rate list",
          type: "number",
          required: true,
        },
        {
          key: "itemRate",
          label: "Purchase rate",
          section: "Purchase and sale rates",
          type: "number",
          required: false,
        },
        {
          key: "saleRate",
          label: "Sale rate",
          type: "number",
          required: false,
        },
        {
          key: "quantityToAdd",
          label: "Quantity to add",
          section: "Inventory",
          type: "number",
          placeholder: "0",
          helpText:
            "Enter starting stock or another quantity to add. Leave at 0 to keep stock unchanged.",
        },
        {
          key: "location",
          label: "Warehouse",
          type: "select",
          options: locations.map((place) => ({ value: place, label: place })),
          emptyHint: "Add a warehouse on the Locations page, then return here.",
        },
      ]}
      onSave={async (value, baseline) => {
        await onSave({
          code: value.code,
          description: value.description,
          brands: value.brands.split("\u001f").filter(Boolean),
          categories: value.categories.split("\u001f").filter(Boolean),
          unit: value.unit || "Unit",
          purchaseRate: Number(value.purchaseRate),
          itemRate: Number(value.itemRate),
          saleRate: Number(value.saleRate),
          stockQuantity: Number(value.stockQuantity) || 0,
          quantityToAdd: Number(value.quantityToAdd) || 0,
          location: value.location || "",
          ...(baseline ? { __baseline: baseline as Partial<Item> } : {}),
        });
      }}
      onCreateOption={async (kind, value) => {
        setItemAttributes(await window.office.items.addAttribute({ kind, value }));
      }}
      onDeleteOption={async (brand) => {
        const usage = await window.office.items.brandUsage(brand);
        const approved = window.confirm(`Remove “${brand}” from the saved brand list? It appears on ${usage.items} item${usage.items === 1 ? "" : "s"} and ${usage.challanLines} challan line${usage.challanLines === 1 ? "" : "s"}. Those saved values will remain unchanged.`);
        if (!approved) return;
        const result = await window.office.items.deleteBrand(brand);
        setItemAttributes(result.attributes);
        toast.success(`Brand removed from the list. Existing records remain unchanged (${result.usage.items} items, ${result.usage.challanLines} challan lines).`);
      }}
      onDelete={onDelete}
    />
  );
}

export function BanksTable({
  rows,
  accounts,
  onSave,
  onDelete,
}: {
  rows: Bank[];
  accounts: Account[];
  onSave: (value: Bank & { __baseline?: Partial<Bank> }) => Promise<void>;
  onDelete: (code: string) => Promise<void>;
}) {
  return (
    <MasterTable
      idKind="bank"
      title="Banks"
      createLabel="Add bank"
      columns={[
        "Code",
        "Bank name",
        "Account number",
        "Opening balance",
        "Ledger account",
        "",
      ]}
      rows={rows.map((row) => [
        row.code,
        row.name,
        row.accountNumber || "—",
        money(row.openingBalance),
        accounts.find((account) => account.code === row.ledgerAccountCode)
          ?.description ?? "Not linked",
      ])}
      records={rows.map((row) => ({
        ...row,
        openingBalance: String(row.openingBalance),
      }))}
      baselineRecords={rows}
      fields={[
        {
          key: "code",
          label: "Bank code",
          section: "Bank details",
          auto: true,
        },
        { key: "name", label: "Bank name", required: true },
        { key: "accountNumber", label: "Account number" },
        {
          key: "ledgerAccountCode",
          label: "Chart of Accounts ledger account",
          section: "Accounting link",
          type: "select",
          emptyHint:
            "Create the bank ledger account in Chart of Accounts, then return here.",
          options: [
            { value: "", label: "Not linked" },
            ...accounts.map((account) => ({
              value: account.code,
              label: `${account.description} — ${account.code}`,
            })),
          ],
        },
        {
          key: "openingBalance",
          label: "Opening balance",
          section: "Opening balance",
          type: "number",
        },
        { key: "address", label: "Address", section: "Contact details" },
        { key: "phone", label: "Phone" },
      ]}
      onSave={async (value, baseline) =>
        onSave({
          code: value.code,
          name: value.name,
          accountNumber: value.accountNumber,
          openingBalance: Number(value.openingBalance),
          address: value.address,
          phone: value.phone,
          ledgerAccountCode: value.ledgerAccountCode || "",
          ...(baseline ? { __baseline: baseline as Partial<Bank> } : {}),
        })
      }
      onDelete={onDelete}
    />
  );
}

type EditorField = {
  key: string;
  label: string;
  section?: string;
  type?: "text" | "number" | "select" | "location" | "persisted-select" | "persisted-multi-select";
  optionKind?: "brand" | "category";
  searchable?: boolean;
  auto?: boolean;
  required?: boolean;
  emptyHint?: string;
  helpText?: string;
  placeholder?: string;
  defaultValue?: string;
  locationOptions?: string[];
  options?: Array<{ value: string; label: string }> | string[];
};

type TreeRowControl = {
  code: string;
  depth: number;
  hasChildren: boolean;
  collapsed: boolean;
  onToggle: () => void;
};

function nextAccountCode(
  parentCode: string,
  records: Array<Record<string, string>>,
) {
  if (!parentCode) {
    const topRoots = records
      .filter((record) => !record.parentCode)
      .map((record) => record.code)
      .filter((code) => /^\d+$/.test(code));
    const legacyRoots = topRoots.filter((code) => code.length === 4);
    if (!topRoots.some((code) => code.length === 1) && legacyRoots.length) {
      const next = Math.max(...legacyRoots.map((code) => Number(code))) + 1000;
      if (String(next).length === 4) return String(next);
    }
  }
  if (/^\d{4}$/.test(parentCode)) {
    const parent = records.find((record) => record.code === parentCode);
    const children = records
      .filter((record) => record.parentCode === parentCode)
      .map((record) => record.code)
      .filter((code) => /^\d{4}$/.test(code));
    if (!parent?.parentCode) {
      if (children.length) {
        const next = Math.max(...children.map((code) => Number(code))) + 100;
        if (String(next).length === 4) return String(next);
      }
      return String(Number(parentCode) + 100);
    }
    if (children.length) {
      const next = Math.max(...children.map((code) => Number(code))) + 1;
      if (String(next).length === 4) return String(next);
    }
    return String(Number(parentCode) + 1);
  }
  const segmentLength =
    parentCode.length === 0
      ? 1
      : parentCode.length === 1
        ? 1
        : parentCode.length === 2
          ? 2
          : parentCode.length === 4
            ? 4
            : 2;
  const nextLength = parentCode.length + segmentLength;
  const siblings = records
    .filter((record) => (record.parentCode || "") === parentCode)
    .map((record) => record.code || "")
    .filter((code) => code.startsWith(parentCode) && code.length === nextLength)
    .map((code) => Number(code.slice(parentCode.length)))
    .filter(Number.isFinite);
  const next = Math.max(0, ...siblings) + 1;
  const suffix = String(next).padStart(segmentLength, "0");
  if (suffix.length > segmentLength || (parentCode.length === 0 && next > 9)) {
    throw new Error("No account codes remain at this level.");
  }
  return `${parentCode}${suffix}`;
}

export function MasterTable({
  idKind,
  title,
  createLabel,
  columns,
  rows,
  records,
  accountCodeRecords = records,
  baselineRecords,
  fields,
  onSave,
  onDelete,
  onCreateOption,
  onDeleteOption,
  treeRows,
  rowAction,
  focusCode,
  onFocusHandled,
}: {
  idKind: "account" | "item" | "bank";
  title: string;
  createLabel: string;
  columns: string[];
  rows: string[][];
  records: Array<Record<string, string>>;
  accountCodeRecords?: Array<Record<string, string>>;
  baselineRecords: Array<Record<string, unknown>>;
  fields: EditorField[];
  onSave: (
    value: Record<string, string>,
    baseline?: Record<string, unknown>,
  ) => Promise<void>;
  onDelete: (code: string) => Promise<void>;
  onCreateOption?: (kind: "brand" | "category", value: string) => Promise<void>;
  onDeleteOption?: (brand: string) => Promise<void>;
  treeRows?: TreeRowControl[];
  rowAction?: { label: string; onSelect: (index: number) => void };
  focusCode?: string;
  onFocusHandled?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [baseline, setBaseline] = useState<
    Record<string, unknown> | undefined
  >();
  const [saving, setSaving] = useState(false);
  const [lastSelections, setLastSelections] = useState<Record<string, string>>(
    {},
  );
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);
  const [deleteCodes, setDeleteCodes] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const onFocusHandledRef = useRef(onFocusHandled);
  useEffect(() => {
    onFocusHandledRef.current = onFocusHandled;
  }, [onFocusHandled]);
  const focusRecordExists = Boolean(focusCode && records.some((record) => record.code === focusCode));
  useEffect(() => {
    if (idKind !== "item" || !focusCode || !focusRecordExists) return;
    const code = focusCode;
    setSelectedCodes((current) => current.length === 1 && current[0] === code ? current : [code]);
    const frame = window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(`[data-record-code="${CSS.escape(code)}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
      onFocusHandledRef.current?.();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [idKind, focusCode, focusRecordExists]);
  const startCreate = async () => {
    try {
      setEditIndex(null);
      setBaseline(undefined);
      const initial = Object.fromEntries(
        fields.map((field) => [
          field.key,
          lastSelections[field.key] ?? field.defaultValue ?? "",
        ]),
      );
      const idField = fields.find((field) => field.auto);
      if (idField) {
        initial[idField.key] =
          idKind === "account"
            ? nextAccountCode("", accountCodeRecords)
            : await window.office.ids.next(idKind);
      }
      setValues(initial);
      setOpen(true);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not prepare a new record",
      );
    }
  };
  const startEdit = (code: string) => {
    const index = records.findIndex((record) => record.code === code);
    if (index < 0) return;
    setEditIndex(index);
    setBaseline(baselineRecords[index]);
    setValues({
      ...Object.fromEntries(
        fields.map((field) => [field.key, field.defaultValue ?? ""]),
      ),
      ...records[index],
    });
    setOpen(true);
  };
  const recordName = title.toLowerCase().replace(/s$/, "");
  const submit = async (addAnother = false) => {
    setSaving(true);
    try {
      await onSave(values, baseline);
      if (editIndex === null) {
        const reusable = Object.fromEntries(
          fields
            .filter((field) =>
              ["select", "persisted-select", "location"].includes(
                field.type ?? "",
              ),
            )
            .map((field) => [field.key, values[field.key] ?? ""]),
        );
        setLastSelections((current) => ({ ...current, ...reusable }));
      }
      toast.success(
        `${recordName[0].toUpperCase()}${recordName.slice(1)} ${editIndex === null ? "added" : "updated"}`,
      );
      if (addAnother && editIndex === null) {
        const repeated = { ...values };
        const idField = fields.find((field) => field.auto);
        if (idField) {
          repeated[idField.key] = idKind === "account"
            ? nextAccountCode(
                values.parentCode ?? "",
                [...accountCodeRecords, { code: values[idField.key], parentCode: values.parentCode ?? "" }],
              )
            : await window.office.ids.next(idKind);
        }
        if ("quantityToAdd" in repeated) repeated.quantityToAdd = "0";
        if ("openingBalance" in repeated) repeated.openingBalance = "0";
        setValues(repeated);
      } else {
        setOpen(false);
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : `Could not save ${recordName}`,
      );
    } finally {
      setSaving(false);
    }
  };
  useEffect(() => {
    const handleRowShortcut = (event: KeyboardEvent) => {
      if (!selectedCodes.length || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest("input:not([type='checkbox']), textarea, select, [contenteditable='true'], [role='dialog']")) return;
      const key = event.key.toLowerCase();
      if (key === "e" && selectedCodes.length === 1) {
        event.preventDefault();
        startEdit(selectedCodes[0]);
      } else if (key === "d") {
        event.preventDefault();
        setDeleteCodes(selectedCodes);
      }
    };
    window.addEventListener("keydown", handleRowShortcut);
    return () => window.removeEventListener("keydown", handleRowShortcut);
  }, [selectedCodes, records, fields, idKind, accountCodeRecords]);
  return (
    <>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="text-base">{title}</CardTitle>
            <CardDescription>
              {rows.length} record{rows.length === 1 ? "" : "s"}
            </CardDescription>
          </div>
          <Button
            data-operator-new
            title={`${createLabel} (Ctrl+N)`}
            onClick={() => void startCreate()}
          >
            <Plus data-icon="inline-start" />
            {createLabel}
          </Button>
        </CardHeader>
        <CardContent>
          {selectedCodes.length > 0 ? (
            <TableSelectionToolbar
              count={selectedCodes.length}
              onClear={() => setSelectedCodes([])}
              onDelete={() => setDeleteCodes(selectedCodes)}
            />
          ) : null}
          <div className="overflow-x-auto">
            <Table
              className={treeRows ? "min-w-[56rem] table-fixed" : undefined}
              filterable={!treeRows}
              sorting={!treeRows}
              preserveOrder={Boolean(treeRows)}
            >
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox
                      aria-label="Select all visible rows"
                      checked={rows.length > 0 && rows.every((row) => selectedCodes.includes(row[0]))}
                      indeterminate={rows.some((row) => selectedCodes.includes(row[0])) && !rows.every((row) => selectedCodes.includes(row[0]))}
                      onCheckedChange={(checked) => setSelectedCodes(checked ? rows.map((row) => row[0]) : [])}
                    />
                  </TableHead>
                  {columns.map((column, index) => (
                    <TableHead
                      key={`${column}-${index}`}
                      className={
                        treeRows
                          ? [
                              "w-[12%]",
                              "w-[28%]",
                              "w-[22%]",
                              "w-[16%]",
                              "w-[12%]",
                              "w-[10%]",
                            ][index]
                          : undefined
                      }
                    >
                      {column}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row, index) => (
                  <TableRow
                    key={treeRows?.[index]?.code ?? row[0]}
                    data-record-code={idKind === "item" ? row[0] : undefined}
                    data-state={selectedCodes.includes(row[0]) ? "selected" : undefined}
                    aria-selected={selectedCodes.includes(row[0])}
                    onClick={(event) => {
                      if ((event.target as HTMLElement).closest("button, [data-slot='checkbox'], input, a, select, textarea")) return;
                      setSelectedCodes((current) => current.includes(row[0])
                        ? current.filter((code) => code !== row[0])
                        : [...current, row[0]]);
                    }}
                    className={
                      treeRows
                        ? "cursor-pointer transition-none has-aria-expanded:bg-transparent"
                        : "cursor-pointer"
                    }
                  >
                    <TableCell className="w-10">
                      <Checkbox
                        aria-label={`Select ${row[0]}`}
                        checked={selectedCodes.includes(row[0])}
                        onCheckedChange={() => setSelectedCodes((current) => current.includes(row[0])
                          ? current.filter((code) => code !== row[0])
                          : [...current, row[0]])}
                      />
                    </TableCell>
                    {row.map((cell, cellIndex) => (
                      <TableCell
                        key={cellIndex}
                        className={[
                          cellIndex > 2 && cellIndex < row.length - 1
                            ? "tabular-nums"
                            : "",
                          treeRows && cellIndex !== 1
                            ? "max-w-0 truncate"
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                        title={treeRows && cellIndex !== 1 ? cell : undefined}
                      >
                        {cellIndex === 1 && treeRows ? (
                          <div
                            className="flex items-center gap-1"
                            style={{
                              paddingLeft: `${(treeRows.find((control) => control.code === row[0])?.depth ?? 0) * 22}px`,
                            }}
                          >
                            {(() => {
                              const control = treeRows.find((candidate) => candidate.code === row[0]);
                              return control && control.depth > 0 ? (
                              <CornerDownRight
                                className="size-4 shrink-0 text-muted-foreground"
                                aria-hidden="true"
                              />
                              ) : null;
                            })()}
                            {(() => {
                              const control = treeRows.find((candidate) => candidate.code === row[0]);
                              return control?.hasChildren ? (
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                className="size-7 shrink-0"
                                aria-label={`${control.collapsed ? "Expand" : "Collapse"} ${cell}`}
                                aria-expanded={!control.collapsed}
                                onClick={control.onToggle}
                              >
                                {control.collapsed ? (
                                  <ChevronRight />
                                ) : (
                                  <ChevronDown />
                                )}
                              </Button>
                              ) : null;
                            })()}
                            {(() => {
                              const control = treeRows.find((candidate) => candidate.code === row[0]);
                              return control && !control.hasChildren && control.depth === 0 ? (
                                <span className="w-7 shrink-0" />
                              ) : null;
                            })()}
                            <span className="min-w-0 truncate" title={cell}>
                              {cell}
                            </span>
                          </div>
                        ) : (
                          cell
                        )}
                      </TableCell>
                    ))}
                    <TableCell className="w-28 text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        {rowAction && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              rowAction.onSelect(
                                records.findIndex((record) => record.code === row[0]),
                              )
                            }
                          >
                            {rowAction.label}
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title={`Edit ${row[0]}`}
                          aria-label={`Edit ${row[0]}`}
                          onClick={() => startEdit(String(row[0]))}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title={`Delete ${row[0]}`}
                          aria-label={`Delete ${row[0]}`}
                          onClick={() => setDeleteCodes([String(row[0])])}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={columns.length + 2}
                      className="h-24 text-center text-muted-foreground"
                    >
                      No records yet. Use “{createLabel}” to add the first.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[90vh] w-[min(92vw,56rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
          <DialogHeader className="border-b px-6 py-5">
            <DialogTitle>
              {editIndex === null
                ? createLabel
                : `Edit ${title.toLowerCase().replace(/s$/, "")}`}
            </DialogTitle>
            <DialogDescription>
              Complete the fields below. Changes save to this computer’s office
              database.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup className="grid min-h-0 flex-1 content-start grid-cols-1 gap-x-5 gap-y-5 overflow-y-auto p-6 sm:grid-cols-2">
            {fields.map((field) => (
              <Fragment key={field.key}>
                {field.section && <FormSectionHeading title={field.section} />}
                {field.type === "persisted-select" || field.type === "persisted-multi-select" ? (
                  <PersistentSelectField
                    label={field.label}
                    id={`editor-${field.key}`}
                    required={field.required ?? field.type !== "persisted-multi-select"}
                    value={field.type === "persisted-multi-select" ? "" : values[field.key] ?? ""}
                    onChange={(value) =>
                      setValues((current) => ({
                        ...current,
                        [field.key]: value,
                      }))
                    }
                    options={(field.options as string[]) ?? []}
                    searchable={field.searchable}
                    multiple={field.type === "persisted-multi-select"}
                    values={field.type === "persisted-multi-select" ? (values[field.key] ? values[field.key].split("\u001f") : []) : undefined}
                    onChangeValues={field.type === "persisted-multi-select" ? (selected) => setValues((current) => ({ ...current, [field.key]: selected.join("\u001f") })) : undefined}
                    onAdd={async (value) => {
                      if (!field.optionKind || !onCreateOption) return;
                      await onCreateOption(field.optionKind, value);
                      toast.success(`${field.label} saved`);
                    }}
                    onDeleteOption={field.optionKind === "brand" ? onDeleteOption : undefined}
                  />
                ) : (
                  <UiField>
                    <FieldLabel
                      htmlFor={`editor-${field.key}`}
                      className={field.required ? "gap-0" : undefined}
                    >
                      {field.label}
                      {field.required && (
                        <span
                          aria-hidden="true"
                          className="ml-px text-destructive"
                        >
                          *
                        </span>
                      )}
                    </FieldLabel>
                    {field.type === "select" ? (
                      <FormSelect
                        id={`editor-${field.key}`}
                        value={values[field.key] ?? ""}
                        onChange={(value) => {
                          if (
                            idKind === "account" &&
                            field.key === "parentCode" &&
                            editIndex === null
                          ) {
                            try {
                              setValues((current) => ({
                                ...current,
                                parentCode: value,
                                code: nextAccountCode(
                                  value,
                                  accountCodeRecords,
                                ),
                              }));
                            } catch (error) {
                              toast.error(
                                error instanceof Error
                                  ? error.message
                                  : "Could not generate account code",
                              );
                            }
                          } else {
                            setValues((current) => ({
                              ...current,
                              [field.key]: value,
                            }));
                          }
                        }}
                        options={
                          (field.options as Array<{
                            value: string;
                            label: string;
                          }>) ?? []
                        }
                        emptyHint={field.emptyHint}
                        placeholder={
                          (
                            field.options as
                              | Array<{ value: string; label: string }>
                              | undefined
                          )?.find((option) => !option.value)?.label ??
                          `Select ${field.label.toLowerCase()}`
                        }
                      />
                    ) : field.type === "location" ? (
                      <div className="grid gap-1.5">
                        <Input
                          id={`editor-${field.key}`}
                          list={`editor-${field.key}-options`}
                          value={values[field.key] ?? ""}
                          placeholder={field.placeholder}
                          onChange={(event) =>
                            setValues((current) => ({
                              ...current,
                              [field.key]: event.target.value,
                            }))
                          }
                        />
                        <datalist id={`editor-${field.key}-options`}>
                          {(field.locationOptions ?? []).map((place) => (
                            <option key={place} value={place} />
                          ))}
                        </datalist>
                        {field.helpText && (
                          <FieldDescription>{field.helpText}</FieldDescription>
                        )}
                      </div>
                    ) : (
                      <div className="grid gap-1.5">
                        <Input
                          id={`editor-${field.key}`}
                          type={field.type ?? "text"}
                          disabled={field.auto}
                          step={field.type === "number" ? "any" : undefined}
                          min={field.key === "quantityToAdd" ? "0" : undefined}
                          placeholder={field.placeholder}
                          value={values[field.key] ?? ""}
                          onChange={(event) =>
                            setValues((current) => ({
                              ...current,
                              [field.key]: event.target.value,
                            }))
                          }
                        />
                        {field.helpText && (
                          <FieldDescription>{field.helpText}</FieldDescription>
                        )}
                      </div>
                    )}
                  </UiField>
                )}
              </Fragment>
            ))}
          </FieldGroup>
          <DialogFooter className="mt-0 border-t px-6 py-5 pb-6">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              data-operator-save
              title="Save changes (Ctrl+S)"
              onClick={() => void submit()}
              disabled={saving}
            >
              {saving ? "Saving…" : "Save changes"}
            </Button>
            {editIndex === null && (
              <Button
                variant="secondary"
                onClick={() => void submit(true)}
                disabled={saving}
              >
                {saving ? "Saving…" : "Save and add another"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmActionDialog
        open={deleteCodes.length > 0}
        onOpenChange={(value) => {
          if (!value) setDeleteCodes([]);
        }}
        title={deleteCodes.length === 1 ? `Delete ${deleteCodes[0]}?` : `Delete ${deleteCodes.length} records?`}
        description={deleteCodes.length === 1
          ? "This action cannot be undone."
          : `This permanently deletes the selected records: ${deleteCodes.slice(0, 5).join(", ")}${deleteCodes.length > 5 ? ` and ${deleteCodes.length - 5} more` : ""}.`}
        confirmLabel={deleting ? "Deleting…" : `Delete ${deleteCodes.length === 1 ? "record" : `${deleteCodes.length} records`}`}
        onConfirm={async () => {
          if (deleting) return;
          setDeleting(true);
          let deleted = 0;
          try {
            for (const code of deleteCodes) {
              await onDelete(code);
              deleted++;
            }
            setSelectedCodes((current) => current.filter((code) => !deleteCodes.includes(code)));
            setDeleteCodes([]);
            toast.success(`${deleted} ${recordName}${deleted === 1 ? "" : "s"} deleted`);
          } catch (error) {
            toast.error(error instanceof Error
              ? `${deleted} deleted; ${error.message}`
              : `${deleted} deleted; could not delete remaining records`);
          } finally {
            setDeleting(false);
          }
        }}
      />
    </>
  );
}
