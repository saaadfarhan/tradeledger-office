import { officeBridge } from "@/api/officeBridge";
import { useEffect, useMemo, useState } from "react";
import { Mdl2Icon } from "@/components/ui/mdl2-icon";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Field as UiField,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Textarea } from "@/components/ui/textarea";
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
import type {
  Account,
  Challan,
  ChallanInputLine,
  CompanyProfile,
  Item,
  ItemAttributes,
} from "@/types";
import {
  PrintDocument,
  PrintPreviewDialog,
} from "@/features/printing/PrintDocument";
import { requestPrint } from "@/features/printing/request-print";
import { DatePicker } from "@/components/forms/DatePicker";
import { FormSectionHeading } from "@/components/forms/FormSectionHeading";
import {
  formatDate,
  formatMoney as money,
  formatPakistaniNumber,
  formatQuantity,
} from "@/lib/formatters";
import { todayIsoDate as today } from "@/lib/formatters";
import {
  FormSelect,
  Field,
  PakistaniNumberInput,
  PersistentSelectField,
  SearchableItemSelect,
} from "@/components/forms/Fields";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  BulkDeleteDialog,
  TableSelectionToolbar,
  useRowSelection,
  useTableActionShortcuts,
} from "@/components/tables/RowSelection";

const SAVE_AND_EXIT_BRAND_OPTION = "__challan_save_and_exit__";

function addDays(iso: string, days: number) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}


export function ChallanPage({
  type,
  rows,
  items,
  accounts,
  locations,
  onCreateLocation,
  onDeleteLocation,
  onRenameLocation,
  company,
  logo,
  onPost,
  onUpdate,
  onDelete,
}: {
  type: "PURCHASE" | "SALE";
  rows: Challan[];
  items: Item[];
  accounts: Account[];
  locations: string[];
  onCreateLocation?: (name: string) => Promise<void>;
  onDeleteLocation?: (name: string) => Promise<void>;
  onRenameLocation?: (oldName: string, newName: string) => Promise<void>;
  company: CompanyProfile | null;
  logo: string | null;
  onPost: (value: {
    number: string;
    type: string;
    date: string;
    description: string;
    party: string;
    location: string;
    addOn: number;
    reduction: number;
    lines: ChallanInputLine[];
  }) => Promise<void>;
  onUpdate: (value: {
    number: string;
    type: string;
    date: string;
    description: string;
    party: string;
    location: string;
    addOn: number;
    reduction: number;
    lines: ChallanInputLine[];
    __baseline?: Partial<Challan>;
  }) => Promise<void>;
  onDelete: (number: string) => Promise<void>;
}) {
  type DraftLine = {
    itemCode: string;
    itemLabel: string;
    labelOnly: boolean;
    quantity: number | "";
    rate: number;
    discountPercent: string;
    discountAmount: number | "";
    netRate: number | "";
    brand: string;
    category: string;
  };
  const emptyLine = (): DraftLine => ({
    itemCode: "",
    itemLabel: "",
    labelOnly: false,
    quantity: "",
    rate: 0,
    discountPercent: "",
    discountAmount: "",
    netRate: "",
    brand: "",
    category: "",
  });
  const isEmptyDraftLine = (line: DraftLine) =>
    !line.itemCode &&
    !line.itemLabel.trim() &&
    line.quantity === "" &&
    line.rate === 0 &&
    line.discountPercent === "" &&
    line.discountAmount === "" &&
    line.netRate === "" &&
    !line.brand &&
    !line.category;
  const [number, setNumber] = useState("");
  const [date, setDate] = useState(today());
  const [dueDate, setDueDate] = useState(addDays(today(), 30));
  const [challanDescription, setChallanDescription] = useState("");
  const [party, setParty] = useState("");
  const [location, setLocation] = useState("");
  const [addOn, setAddOn] = useState<number | "">("");
  const [reduction, setReduction] = useState<number | "">("");
  const [lines, setLines] = useState<DraftLine[]>([emptyLine()]);
  const [focusedDiscountIndex, setFocusedDiscountIndex] = useState<number | null>(null);
  const [posting, setPosting] = useState(false);
  const [reservingNumber, setReservingNumber] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingNumber, setEditingNumber] = useState<string | null>(null);
  const [baseline, setBaseline] = useState<Challan | null>(null);
  const [deleteNumbers, setDeleteNumbers] = useState<string[]>([]);
  const { selectedIds, setSelectedIds, toggle, toggleAll } = useRowSelection(
    rows.map((row) => row.number),
  );
  const challansByNumber = useMemo(
    () => new Map(rows.map((row) => [row.number, row])),
    [rows],
  );
  const [printChallan, setPrintChallan] = useState<Challan | null>(null);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [itemAttributes, setItemAttributes] = useState<ItemAttributes>({
    brands: [],
    categories: [],
  });
  const lastSoldByItem = useMemo(() => {
    const latest = new Map<string, { quantity: number; date: string }>();
    if (type !== "SALE" || !party || editingNumber !== null) return latest;

    const previousSales = rows
      .filter((row) => row.type === "SALE" && row.party === party)
      .sort(
        (left, right) =>
          right.date.localeCompare(left.date) ||
          right.number.localeCompare(left.number),
      );
    for (const sale of previousSales) {
      const quantitiesInSale = new Map<string, number>();
      for (const line of sale.lines) {
        if (!line.itemCode) continue;
        quantitiesInSale.set(
          line.itemCode,
          (quantitiesInSale.get(line.itemCode) ?? 0) + line.quantity,
        );
      }
      for (const [itemCode, quantity] of quantitiesInSale) {
        if (!latest.has(itemCode))
          latest.set(itemCode, { quantity, date: sale.date });
      }
    }
    return latest;
  }, [editingNumber, party, rows, type]);
  useEffect(() => {
    const load = () => {
      void officeBridge.items
        .attributes()
        .then(setItemAttributes)
        .catch(() => {});
    };
    load();
    return officeBridge.sync.onDataChanged(load);
  }, []);
  async function addItemAttribute(kind: "brand" | "category", value: string) {
    setItemAttributes(await officeBridge.items.addAttribute({ kind, value }));
    toast.success(`${kind === "brand" ? "Brand" : "Category"} saved`);
  }
  async function selectCatalogItem(index: number, code: string) {
    const selected = items.find((item) => item.code === code);
    const line = lines[index];
    if (
      selected &&
      line?.brand &&
      line.category &&
      (!selected.brands.includes(line.brand) ||
        !selected.categories.includes(line.category))
    ) {
      try {
        await officeBridge.items.save({
          ...selected,
          brands: [...new Set([...selected.brands, line.brand])],
          categories: [...new Set([...selected.categories, line.category])],
        });
        toast.info(
          `Added ${line.brand} / ${line.category} to ${selected.description}. This item and combination will be available next time.`,
        );
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Could not save this item combination",
        );
        return;
      }
    }
    setLine(index, { itemCode: code });
  }
  async function deleteBrand(brand: string) {
    const usage = await officeBridge.items.brandUsage(brand);
    const approved = window.confirm(
      `Remove “${brand}” from the saved brand list? It appears on ${usage.items} item${usage.items === 1 ? "" : "s"} and ${usage.challanLines} challan line${usage.challanLines === 1 ? "" : "s"}. Those saved values will remain unchanged.`,
    );
    if (!approved) return;
    const result = await officeBridge.items.deleteBrand(brand);
    setItemAttributes(result.attributes);
    toast.success(
      `Brand removed from the list. Existing records remain unchanged (${result.usage.items} items, ${result.usage.challanLines} challan lines).`,
    );
  }
  const idKind = type === "PURCHASE" ? "purchaseChallan" : "saleChallan";
  async function beginCreate() {
    if (!locations.length) {
      toast.info(
        "Add a location on the Locations page before creating a challan",
      );
      return;
    }
    setReservingNumber(true);
    try {
      setEditingNumber(null);
      setBaseline(null);
      setNumber(await officeBridge.ids.next(idKind));
      setDate(today());
      setDueDate(addDays(today(), 30));
      setChallanDescription("");
      setParty("");
      setLocation("");
      setAddOn("");
      setReduction("");
      setLines([emptyLine()]);
      setEditorOpen(true);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not prepare a new challan",
      );
    } finally {
      setReservingNumber(false);
    }
  }
  const accountChoices = useMemo(() => {
    return accounts;
  }, [accounts]);
  const printParty = printChallan
    ? (accounts.find((account) => account.code === printChallan.party)
        ?.description ?? printChallan.party)
    : "";
  const printRows =
    printChallan?.lines.map((line, index) => {
      const item = items.find((candidate) => candidate.code === line.itemCode);
      const discountPercent =
        line.discountPercent > 0
          ? line.discountPercent
          : Math.max(0, -line.additionalRatePercent);
      const discountAmount =
        line.discountAmount ||
        Math.round((line.rate * line.quantity * discountPercent) / 100);
      return [
        String(index + 1),
        line.itemCode || "—",
        item?.description || line.itemLabel || "",
        line.brand || "—",
        line.category || "—",
        `${formatQuantity(line.quantity)}${item?.unit ? ` ${item.unit}` : ""}`,
        formatPakistaniNumber(Math.round(line.rate)),
        formatPakistaniNumber(discountAmount),
        `${discountPercent}%`,
        formatPakistaniNumber(
          line.quantity > 0
            ? Math.round((line.amount / line.quantity) * 100) / 100
            : line.rate,
        ),
        money(line.amount),
      ];
    }) ?? [];
  const lineRate = (line: DraftLine) => Math.round(line.rate);
  const lineDiscount = (line: DraftLine) =>
    Math.round(
      (Number(line.discountAmount) || 0) * (Number(line.quantity) || 0),
    );
  const netRateFor = (line: DraftLine) =>
    line.netRate === ""
      ? lineRate(line)
      : lineRate(line) === 0
        ? Math.max(0, Number(line.netRate) || 0)
        : Math.min(lineRate(line), Math.max(0, Number(line.netRate) || 0));
  const setLine = (index: number, updates: Partial<DraftLine>) =>
    setLines((current) =>
      current.map((line, lineIndex) => {
        if (lineIndex !== index) return line;
        const next = { ...line, ...updates };
        const baseRate = lineRate(next);
        const quantity = Number(next.quantity) || 0;
        if (Object.hasOwn(updates, "itemCode")) {
          const selectedItem = items.find(
            (item) => item.code === next.itemCode,
          );
          next.rate = selectedItem ? Math.round(selectedItem.purchaseRate) : 0;
          next.discountPercent = selectedItem ? "0" : "";
          next.discountAmount = selectedItem ? 0 : "";
          next.netRate = selectedItem ? next.rate : "";
        } else if (Object.hasOwn(updates, "netRate")) {
          const netRate = netRateFor(next);
          next.netRate = updates.netRate === "" ? "" : netRate;
          if (baseRate > 0) {
            next.discountAmount = Math.max(0, Math.round(baseRate - netRate));
            next.discountPercent = String(
              (next.discountAmount / baseRate) * 100,
            );
          }
        } else if (Object.hasOwn(updates, "discountAmount")) {
          if (next.discountAmount === "") {
            next.discountPercent = "0";
            next.discountAmount = 0;
            if (baseRate > 0) next.netRate = baseRate;
          } else {
            next.discountAmount = Math.round(Number(next.discountAmount) || 0);
            next.discountPercent =
              baseRate > 0
                ? String((next.discountAmount / baseRate) * 100)
                : "0";
            if (baseRate > 0) {
              next.netRate =
                quantity > 0
                  ? Math.max(0, baseRate - next.discountAmount)
                  : baseRate;
            }
          }
        } else if (Object.hasOwn(updates, "discountPercent")) {
          const percent = Math.min(
            100,
            Math.max(0, Number(next.discountPercent) || 0),
          );
          next.discountPercent = String(percent);
          next.discountAmount = Math.round((baseRate * percent) / 100);
          if (baseRate > 0) {
            next.netRate =
              quantity > 0
                ? Math.max(0, baseRate - next.discountAmount)
                : baseRate;
          }
        } else if (Object.hasOwn(updates, "quantity")) {
          if (baseRate > 0) {
            const netRate = netRateFor(next);
            next.discountAmount = Math.max(0, Math.round(baseRate - netRate));
            next.discountPercent = String(
              (next.discountAmount / baseRate) * 100,
            );
          }
        } else if (Object.hasOwn(updates, "rate")) {
          const percent = Number(next.discountPercent) || 0;
          next.discountAmount = Math.round((baseRate * percent) / 100);
          next.netRate =
            quantity > 0
              ? Math.max(0, baseRate - next.discountAmount)
              : baseRate;
        }
        return next;
      }),
    );
  const lineAmount = (line: DraftLine) => {
    const quantity = Number(line.quantity) || 0;
    const netRate = netRateFor(line);
    return Math.max(
      0,
      Math.round((quantity * netRate + Number.EPSILON) * 100) / 100,
    );
  };
  const hasInvalidLineValues = (line: DraftLine) => {
    const discountPercent = Number(line.discountPercent);
    const netRate = line.netRate === "" ? lineRate(line) : Number(line.netRate);
    return (
      line.quantity === "" ||
      !Number.isFinite(line.quantity) ||
      line.quantity <= 0 ||
      !Number.isFinite(discountPercent) ||
      discountPercent < 0 ||
      discountPercent > 100 ||
      !Number.isFinite(Number(line.discountAmount || 0)) ||
      Number(line.discountAmount || 0) < 0 ||
      Number(line.discountAmount || 0) > lineRate(line) ||
      !Number.isFinite(netRate) ||
      netRate < 0 ||
      (line.labelOnly && (!Number.isFinite(line.rate) || line.rate < 0))
    );
  };
  const total = lines.reduce((sum, line) => sum + lineAmount(line), 0);
  const finalTotal = total + (Number(addOn) || 0) - (Number(reduction) || 0);
  const hasInvalidAdjustment =
    !Number.isFinite(Number(addOn || 0)) ||
    !Number.isFinite(Number(reduction || 0)) ||
    Number(addOn || 0) < 0 ||
    Number(reduction || 0) < 0 ||
    finalTotal < 0;
  const totalQuantity = lines.reduce(
    (sum, line) => sum + (Number(line.quantity) || 0),
    0,
  );
  const itemQuantityAfterDraftLine = (
    itemCode: string,
    index: number,
    lineQuantity: number,
  ) => {
    let quantity =
      items.find((item) => item.code === itemCode)?.stockQuantity ?? 0;
    if (baseline) {
      const originalQuantity = baseline.lines
        .filter((line) => line.itemCode === itemCode)
        .reduce((sum, line) => sum + line.quantity, 0);
      quantity += type === "SALE" ? originalQuantity : -originalQuantity;
    }
    const earlierDraftQuantity = lines
      .slice(0, index)
      .filter((line) => line.itemCode === itemCode)
      .reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);
    const currentQuantity = Number(lineQuantity) || 0;
    return (
      quantity +
      (type === "SALE"
        ? -(earlierDraftQuantity + currentQuantity)
        : earlierDraftQuantity + currentQuantity)
    );
  };
  const addLine = (focus = false) => {
    const newIndex = lines.length;
    setLines((current) => [...current, emptyLine()]);
    if (focus)
      window.setTimeout(
        () => document.getElementById(`challan-brand-${newIndex}`)?.focus(),
        50,
      );
  };
  useEffect(() => {
    if (!editorOpen) return;
    const frame = window.requestAnimationFrame(() =>
      document.getElementById("challan-date")?.focus(),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [editorOpen]);
  function beginEdit(row: Challan) {
    setEditingNumber(row.number);
    setBaseline(row);
    setNumber(row.number);
    setDate(row.date);
    setDueDate(row.dueDate || addDays(row.date, 30));
    setChallanDescription(row.description ?? "");
    setParty(row.party);
    setLocation(row.location);
    setAddOn(row.addOn || "");
    setReduction(row.reduction || "");
    setLines(
      row.lines.map((line) => ({
        itemCode: line.itemCode,
        itemLabel: line.itemLabel ?? "",
        labelOnly: !line.itemCode,
        quantity: line.quantity,
        rate: Math.round(line.rate),
        discountPercent: String(
          line.discountPercent > 0
            ? line.discountPercent
            : Math.max(0, -(line.additionalRatePercent ?? 0)),
        ),
        discountAmount:
          Math.round(
            line.discountAmount ||
              (line.rate *
                line.quantity *
                (line.discountPercent > 0
                  ? line.discountPercent
                  : Math.max(0, -(line.additionalRatePercent ?? 0)))) /
                100,
          ) / Math.max(1, line.quantity),
        netRate:
          line.quantity > 0
            ? Math.round((line.amount / line.quantity) * 100) / 100
            : Math.round(line.rate * 100) / 100,
        brand: line.brand ?? "",
        category: line.category ?? "",
      })),
    );
    setEditorOpen(true);
  }
  function closeEditor(open: boolean) {
    setEditorOpen(open);
    if (open) return;
    setEditingNumber(null);
    setBaseline(null);
    setNumber("");
    setDate(today());
    setDueDate(addDays(today(), 30));
    setChallanDescription("");
    setParty("");
    setLocation("");
    setAddOn("");
    setReduction("");
    setLines([emptyLine()]);
  }
  useTableActionShortcuts(
    selectedIds,
    (id) => {
      const row = rows.find((candidate) => candidate.number === id);
      if (row) beginEdit(row);
    },
    setDeleteNumbers,
  );
  async function submit(addAnother = false, draftLines = lines) {
    if (!location) {
      toast.error("Select a location");
      return;
    }
    if (!dueDate) {
      toast.error("Enter a due date");
      return;
    }
    if (draftLines.length === 0) {
      toast.error("Add at least one item line");
      return;
    }
    if (draftLines.some(hasInvalidLineValues)) {
      toast.error(
        "Enter a positive quantity, a non-negative net rate, and a discount percent from 0 to 100 for every line",
      );
      return;
    }
    if (hasInvalidAdjustment) {
      toast.error(
        "Enter non-negative add on and reduction amounts; reduction cannot exceed the final total",
      );
      return;
    }
    setPosting(true);
    try {
      const submittedLines = draftLines.map((line): ChallanInputLine => {
        const rate = lineRate(line);
        const quantity = Number(line.quantity);
        const discountPercent = Number(line.discountPercent) || 0;
        const discountAmount = lineDiscount(line);
        const netRate = netRateFor(line);
        const item = items.find(
          (candidate) => candidate.code === line.itemCode,
        );
        const common = {
          quantity,
          rate,
          purchaseRate:
            type === "PURCHASE" ? netRate : (item?.purchaseRate ?? rate),
          ...(rate > 0
            ? { additionalRatePercent: (netRate * 100) / rate - 100 }
            : {}),
          saleRate: type === "SALE" ? netRate : (item?.saleRate ?? rate),
          amount: lineAmount(line),
          discountPercent,
          discountAmount,
          brand: line.brand,
          category: line.category,
        };
        return line.labelOnly
          ? { itemLabel: line.itemLabel.trim(), ...common }
          : { itemCode: line.itemCode, ...common };
      });
      const value = {
        number,
        type,
        date,
        dueDate,
        description: challanDescription,
        party,
        location,
        addOn: Number(addOn) || 0,
        reduction: Number(reduction) || 0,
        lines: submittedLines,
      };
      if (editingNumber) {
        await onUpdate({
          ...value,
          ...(baseline ? { __baseline: baseline } : {}),
        });
        toast.success("Challan updated");
      } else {
        await onPost(value);
        toast.success(
          `${type === "PURCHASE" ? "Purchase" : "Sale"} challan posted`,
        );
      }
      if (addAnother && !editingNumber) {
        setEditingNumber(null);
        setBaseline(null);
        setDate(today());
        setDueDate(addDays(today(), 30));
        setChallanDescription("");
        setParty("");
        setLocation("");
        setAddOn("");
        setReduction("");
        setLines([emptyLine()]);
        setNumber(await officeBridge.ids.next(idKind));
        window.requestAnimationFrame(() =>
          document.getElementById("challan-date")?.focus(),
        );
      } else {
        closeEditor(false);
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not post challan",
      );
    } finally {
      setPosting(false);
    }
  }
  return (
    <section className="space-y-5">
      <PageHeader
        title={type === "PURCHASE" ? "Purchase Challans" : "Sale Challans"}
        description="Select or create catalog items, or use one-off labels that do not change inventory."
      />
      <Dialog
        open={editorOpen}
        onOpenChange={(open) => {
          closeEditor(open);
        }}
      >
        <DialogContent className="flex max-h-[92vh] w-[min(98vw,84rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
          <DialogHeader className="border-b px-6 py-5">
            <DialogTitle className="text-2xl font-bold tracking-tight sm:text-3xl">
              {editingNumber
                ? `Edit ${type.toLowerCase()} challan`
                : `New ${type.toLowerCase()} challan`}
            </DialogTitle>
            <DialogDescription>
              Choose the party and location, then add catalog items or one-off
              labeled lines. Catalog items affect stock; labeled lines do not.
            </DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-6 pb-10">
            <FieldGroup className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <FormSectionHeading
                title={`${type === "PURCHASE" ? "Purchase" : "Sale"} Details`}
              />
              <div className="col-span-full flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                <span>{type === "PURCHASE" ? "P/B no:" : "S/B no:"}</span>
                <span className="font-medium tabular-nums text-foreground">
                  {number}
                </span>
              </div>
              <Field label="Date" id="challan-date" required>
                <DatePicker
                  id="challan-date"
                  value={date}
                  onChange={(value) => {
                    setDate(value);
                    setDueDate(addDays(value, 30));
                  }}
                  required
                  nextFocusId="challan-due-date"
                />
              </Field>
              <Field label="Due date" id="challan-due-date" required>
                <DatePicker
                  id="challan-due-date"
                  value={dueDate}
                  onChange={setDueDate}
                  required
                  nextFocusId="challan-party"
                />
              </Field>
              <Field label="Party account" id="challan-party" required>
                <FormSelect
                  id="challan-party"
                  value={party}
                  onChange={setParty}
                  searchable
                  placeholder="Select a party"
                  emptyHint="Add the party account in Chart of Accounts, then return here."
                  options={accountChoices.map((account) => ({
                    value: account.code,
                    label: `${account.description} — ${account.code}`,
                  }))}
                />
              </Field>
              <PersistentSelectField
                label="Location"
                id="challan-location"
                value={location}
                onChange={setLocation}
                searchable
                emptyHint={
                  onCreateLocation
                    ? "Add a location to continue."
                    : "Ask an administrator with Locations access to create a location."
                }
                options={locations}
                onAdd={onCreateLocation}
                onDeleteOption={onDeleteLocation}
                onRenameOption={onRenameLocation}
                addDescription="Save this location for future challans and stock records."
              />
              <Field
                label="Description"
                id="challan-description"
                className="col-span-full"
              >
                <Textarea
                  id="challan-description"
                  maxLength={300}
                  rows={3}
                  className="resize-none"
                  value={challanDescription}
                  onChange={(event) =>
                    setChallanDescription(event.target.value)
                  }
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      const firstLine = lines[0];
                      document
                        .getElementById(
                          firstLine?.labelOnly
                            ? "challan-label-0"
                            : "challan-brand-0",
                        )
                        ?.focus();
                    }
                  }}
                  placeholder="Optional note for this challan"
                />
              </Field>
            </FieldGroup>
            <section
              className="flex flex-col gap-3"
              aria-label="Challan item lines"
            >
              <FormSectionHeading
                title="Items"
                className="w-full"
                description="Create a catalog item here, select an existing one, or enter a one-off line label that will not be added to Items or inventory."
              />
              {lines.map((line, index) => {
                const rate = lineRate(line);
                const selectedItem = items.find(
                  (candidate) => candidate.code === line.itemCode,
                );
                const previousSale = lastSoldByItem.get(line.itemCode);
                return (
                  <div
                    key={index}
                    className="rounded-[2px] border border-border bg-canvas p-4 text-canvas-foreground"
                  >
                    <div className="mb-4 flex justify-end">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove line ${index + 1}`}
                        disabled={lines.length === 1}
                        onClick={() =>
                          setLines((current) =>
                            current.filter(
                              (_, lineIndex) => lineIndex !== index,
                            ),
                          )
                        }
                      >
                        <Mdl2Icon name="delete" />
                      </Button>
                    </div>
                    <div className="overflow-x-auto pb-1">
                      <FieldGroup
                        className={
                          line.labelOnly
                            ? "grid min-w-224 grid-cols-[minmax(10rem,1fr)_5rem_6rem_6rem_4rem_6rem_6.5rem] gap-3 **:data-[slot=field-label]:whitespace-nowrap"
                            : "grid min-w-[74rem] grid-cols-[minmax(10rem,1fr)_minmax(7rem,1fr)_minmax(7rem,1fr)_5rem_6rem_6rem_5rem_6rem_6.5rem] gap-1.5 **:data-[slot=field-label]:whitespace-nowrap"
                        }
                      >
                        <div className="order-3 flex flex-col gap-2">
                          {line.labelOnly ? (
                            <Field
                              label="One-off item label"
                              id={`challan-label-${index}`}
                            >
                              <Input
                                id={`challan-label-${index}`}
                                required
                                maxLength={200}
                                value={line.itemLabel}
                                onChange={(event) =>
                                  setLine(index, {
                                    itemLabel: event.target.value,
                                  })
                                }
                                placeholder="Enter item or service label"
                              />
                            </Field>
                          ) : (
                            <Field
                              label="Catalog item"
                              labelSuffix={
                                line.itemCode && (
                                  <span className="ml-auto text-muted-foreground">
                                    (
                                    {formatQuantity(
                                      items.find(
                                        (item) => item.code === line.itemCode,
                                      )?.stockQuantity ?? 0,
                                    )}
                                    )
                                  </span>
                                )
                              }
                              id={`challan-item-${index}`}
                              required
                            >
                              <SearchableItemSelect
                                id={`challan-item-${index}`}
                                nextFocusId={`challan-quantity-${index}`}
                                value={line.itemCode}
                                onChange={(value) =>
                                  void selectCatalogItem(index, value)
                                }
                                items={
                                  items.filter(
                                    (item) =>
                                      (!line.brand ||
                                        item.brands.includes(line.brand)) &&
                                      (!line.category ||
                                        item.categories.includes(
                                          line.category,
                                        )),
                                  ).length
                                    ? items.filter(
                                        (item) =>
                                          (!line.brand ||
                                            item.brands.includes(line.brand)) &&
                                          (!line.category ||
                                            item.categories.includes(
                                              line.category,
                                            )),
                                      )
                                    : items
                                }
                                showStock
                                placeholder="Select an item"
                                clearable
                                emptyHint="Add catalog items on the Items page, then select one here."
                              />
                            </Field>
                          )}
                        </div>
                        {!line.labelOnly && (
                          <div className="order-1">
                            <PersistentSelectField
                              label="Brand"
                              id={`challan-brand-${index}`}
                              nextFocusId={`challan-category-${index}`}
                              value={line.brand}
                              onChange={(brand) =>
                                brand === SAVE_AND_EXIT_BRAND_OPTION
                                  ? void submit(
                                      false,
                                      isEmptyDraftLine(line)
                                        ? lines.filter(
                                            (_, lineIndex) =>
                                              lineIndex !== index,
                                          )
                                        : lines,
                                    )
                                  : setLine(index, {
                                      brand,
                                      category: "",
                                      itemCode: "",
                                    })
                              }
                              options={
                                (editingNumber || lines.length > 1) &&
                                index === lines.length - 1
                                  ? [
                                      SAVE_AND_EXIT_BRAND_OPTION,
                                      ...itemAttributes.brands,
                                    ]
                                  : itemAttributes.brands
                              }
                              optionLabel={(brand) =>
                                brand === SAVE_AND_EXIT_BRAND_OPTION
                                  ? "Save & exit"
                                  : brand
                              }
                              onAdd={(value) =>
                                addItemAttribute("brand", value)
                              }
                              onDeleteOption={deleteBrand}
                              required={false}
                              searchable
                            />
                          </div>
                        )}
                        {!line.labelOnly && (
                          <div className="order-2">
                            <PersistentSelectField
                              label="Category"
                              id={`challan-category-${index}`}
                              nextFocusId={`challan-item-${index}`}
                              value={line.category}
                              onChange={(category) =>
                                setLine(index, { category, itemCode: "" })
                              }
                              options={itemAttributes.categories.filter(
                                (category) =>
                                  !items.some(
                                    (item) =>
                                      item.brands.length > 0 &&
                                      item.categories.includes(category),
                                  ) ||
                                  !line.brand ||
                                  items.some(
                                    (item) =>
                                      item.brands.includes(line.brand) &&
                                      item.categories.includes(category),
                                  ),
                              )}
                              optionLabel={(category) =>
                                items.some(
                                  (item) =>
                                    item.brands.length > 0 &&
                                    item.categories.includes(category),
                                )
                                  ? category
                                  : `${category} (no brand linked)`
                              }
                              onAdd={(value) =>
                                addItemAttribute("category", value)
                              }
                              required={false}
                              searchable
                            />
                          </div>
                        )}
                        <Field
                          label="Quantity"
                          id={`challan-quantity-${index}`}
                          className="order-5"
                        >
                          <Input
                            id={`challan-quantity-${index}`}
                            type="number"
                            min="0.01"
                            step="any"
                            required
                            value={line.quantity}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                document
                                  .getElementById(`challan-discount-percent-${index}`)
                                  ?.focus();
                              }
                            }}
                            onChange={(event) => {
                              const value = event.target.value;
                              setLine(index, {
                                quantity:
                                  value === ""
                                    ? ""
                                    : Math.max(0, Number(value)),
                              });
                            }}
                          />
                          {type === "SALE" && line.itemCode && (
                            <>
                              {editingNumber === null && party && (
                                <p className="text-xs text-muted-foreground">
                                  {previousSale ? (
                                    <>
                                      Last sold to this customer:{" "}
                                      <strong className="font-medium text-foreground tabular-nums">
                                        {formatQuantity(previousSale.quantity)}{" "}
                                        {selectedItem?.unit ?? "units"}
                                      </strong>{" "}
                                      on {formatDate(previousSale.date)}
                                    </>
                                  ) : (
                                    "No previous sale of this item to this customer."
                                  )}
                                </p>
                              )}
                              <p className="text-xs text-muted-foreground">
                                Item quantity after this line:{" "}
                                {formatQuantity(
                                  itemQuantityAfterDraftLine(
                                    line.itemCode,
                                    index,
                                    Number(line.quantity) || 0,
                                  ),
                                )}{" "}
                                {selectedItem?.unit ?? "units"}
                              </p>
                            </>
                          )}
                        </Field>
                        {line.labelOnly ? (
                          <Field
                            label="Rate"
                            id={`challan-rate-${index}`}
                            className="order-4"
                          >
                            <PakistaniNumberInput
                              id={`challan-rate-${index}`}
                              required
                              value={String(line.rate)}
                              onChange={(value) =>
                                setLine(index, {
                                  rate: value === "" ? 0 : Number(value),
                                })
                              }
                              onBlur={() =>
                                setLine(index, {
                                  rate: Math.round(line.rate),
                                })
                              }
                            />
                          </Field>
                        ) : (
                          <UiField className="order-4">
                            <FieldLabel>Rate list</FieldLabel>
                            <div className="flex h-10 items-center rounded-[2px] border border-input bg-muted/40 px-3 text-base font-medium tabular-nums">
                              {formatPakistaniNumber(rate)}
                            </div>
                          </UiField>
                        )}
                        <UiField className="order-6">
                          <FieldLabel>Discount</FieldLabel>
                          <div className="flex h-10 items-center rounded-[2px] border border-input bg-muted/40 px-3 text-base font-medium tabular-nums">
                            {formatPakistaniNumber(line.discountAmount)}
                          </div>
                        </UiField>
                        <Field
                          label="Disc. %"
                          id={`challan-discount-percent-${index}`}
                          className="order-7"
                        >
                          <InputGroup className="h-10">
                            <InputGroupInput
                              id={`challan-discount-percent-${index}`}
                              type="number"
                              min="0"
                              max="100"
                              step="any"
                              required
                              value={
                                focusedDiscountIndex === index ||
                                line.discountPercent === ""
                                  ? line.discountPercent
                                  : Number(line.discountPercent).toFixed(2)
                              }
                              onFocus={() => setFocusedDiscountIndex(index)}
                              onBlur={() => setFocusedDiscountIndex(null)}
                              onChange={(event) =>
                                setLine(index, {
                                  discountPercent: event.target.value,
                                })
                              }
                              onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                  event.preventDefault();
                                  document
                                    .getElementById(
                                      `challan-line-total-${index}`,
                                    )
                                    ?.focus();
                                }
                              }}
                            />
                            <InputGroupAddon align="inline-end">
                              %
                            </InputGroupAddon>
                          </InputGroup>
                        </Field>
                        <Field
                          label="Net rate"
                          id={`challan-line-total-${index}`}
                          required
                          className="order-8"
                        >
                          <PakistaniNumberInput
                            id={`challan-line-total-${index}`}
                            aria-label={`Net rate ${index + 1}`}
                            required
                            className="text-right font-medium tabular-nums"
                            value={
                              line.netRate === "" ? "" : String(line.netRate)
                            }
                            onFocus={(event) => event.currentTarget.select()}
                            onChange={(value) =>
                              setLine(index, {
                                netRate: value === "" ? "" : Number(value),
                              })
                            }
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                addLine(true);
                              }
                            }}
                          />
                        </Field>
                        <Field
                          label="Total"
                          id={`challan-line-amount-${index}`}
                          className="order-9"
                        >
                          <PakistaniNumberInput
                            id={`challan-line-amount-${index}`}
                            aria-label={`Total amount ${index + 1}`}
                            readOnly
                            tabIndex={-1}
                            className="bg-muted/40 text-right font-medium tabular-nums"
                            value={String(lineAmount(line))}
                            onChange={() => undefined}
                          />
                        </Field>
                      </FieldGroup>
                    </div>
                  </div>
                );
              })}
            </section>
          </div>
          <DialogFooter className="mt-0 flex-col items-stretch gap-3 border-t px-6 py-5 pb-6 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Add on" id="challan-add-on" className="w-36">
                <PakistaniNumberInput
                  id="challan-add-on"
                  aria-label="Add on"
                  placeholder="Add on"
                  className="h-10 border-foreground/40 bg-background text-base placeholder:text-foreground/70 placeholder:font-medium"
                  value={addOn === "" ? "" : String(addOn)}
                  onChange={(value) =>
                    setAddOn(value === "" ? "" : Number(value))
                  }
                />
              </Field>
              <Field label="Reduction" id="challan-reduction" className="w-36">
                <PakistaniNumberInput
                  id="challan-reduction"
                  aria-label="Reduction"
                  placeholder="Reduction"
                  className="h-10 border-foreground/40 bg-background text-base placeholder:text-foreground/70 placeholder:font-medium"
                  value={reduction === "" ? "" : String(reduction)}
                  onChange={(value) =>
                    setReduction(value === "" ? "" : Number(value))
                  }
                />
              </Field>
            </div>
            <div className="flex flex-wrap items-end justify-end gap-4">
              <div className="pb-2 text-sm text-muted-foreground">
                <span className="mr-2">Quantity</span>
                <strong className="text-foreground tabular-nums">
                  {formatQuantity(totalQuantity)}
                </strong>
              </div>
              <div className="min-w-32 pb-2 text-sm text-muted-foreground">
                <span className="mr-2">Final total</span>
                <strong className="text-base text-foreground tabular-nums">
                  {money(finalTotal)}
                </strong>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                <Button
                  className={!editingNumber ? "sr-only" : undefined}
                  tabIndex={!editingNumber ? -1 : undefined}
                  data-operator-save
                  title="Save challan (Ctrl+S)"
                  onClick={() => void submit()}
                  disabled={
                    posting ||
                    hasInvalidAdjustment ||
                    lines.some((line) =>
                      line.labelOnly ? !line.itemLabel.trim() : !line.itemCode,
                    ) ||
                    lines.some(hasInvalidLineValues)
                  }
                >
                  {posting
                    ? "Saving…"
                    : editingNumber
                      ? "Save changes"
                      : `Post ${type === "PURCHASE" ? "purchase" : "sale"}`}
                </Button>
                {!editingNumber && (
                  <Button
                    variant="secondary"
                    data-operator-save-and-add
                    onClick={() => void submit(true)}
                    disabled={
                      posting ||
                      hasInvalidAdjustment ||
                      lines.some(hasInvalidLineValues)
                    }
                  >
                    {posting ? "Saving…" : "Post and add another"}
                  </Button>
                )}
              </div>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Recorded documents</CardTitle>
            <CardDescription>
              {rows.length} challan{rows.length === 1 ? "" : "s"}
            </CardDescription>
          </div>
          <Button
            data-operator-new
            title="New challan (Ctrl+N)"
            disabled={reservingNumber || posting}
            onClick={() => void beginCreate()}
          >
            <Mdl2Icon name="add" data-icon="inline-start" />
            {reservingNumber ? "Preparing…" : "New challan"}
          </Button>
        </CardHeader>
        <CardContent>
          <TableSelectionToolbar
            count={selectedIds.length}
            onClear={() => setSelectedIds([])}
            onDelete={() => setDeleteNumbers(selectedIds)}
          />
          <div className="overflow-x-auto">
            <Table
              className="w-full table-fixed"
              renderSummary={(matchingRowKeys) => {
                const filteredTotal = matchingRowKeys.reduce(
                  (total, number) => total + (challansByNumber.get(number)?.total ?? 0),
                  0,
                );
                return (
                  <TableRow className="font-bold">
                    <TableCell colSpan={6}>Final total</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {money(filteredTotal)}
                    </TableCell>
                    <TableCell />
                  </TableRow>
                );
              }}
            >
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[5%]">
                    <Checkbox
                      aria-label="Select all challans"
                      checked={
                        rows.length > 0 &&
                        rows.every((row) => selectedIds.includes(row.number))
                      }
                      indeterminate={
                        rows.some((row) => selectedIds.includes(row.number)) &&
                        !rows.every((row) => selectedIds.includes(row.number))
                      }
                      onCheckedChange={(checked) => toggleAll(checked)}
                    />
                  </TableHead>
                  <TableHead className="w-[10%]">Number</TableHead>
                  <TableHead className="w-[11%]">Date</TableHead>
                  <TableHead className="w-[11%]">Due date</TableHead>
                  <TableHead className="w-[20%]">Party</TableHead>
                  <TableHead className="w-[14%]">Location</TableHead>
                  <TableHead className="w-[14%] text-right">Total</TableHead>
                  <TableHead className="w-[15%] text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow
                    key={row.number}
                    data-summary-key={row.number}
                    data-state={
                      selectedIds.includes(row.number) ? "selected" : undefined
                    }
                  >
                    <TableCell>
                      <Checkbox
                        aria-label={`Select challan ${row.number}`}
                        checked={selectedIds.includes(row.number)}
                        onCheckedChange={() => toggle(row.number)}
                      />
                    </TableCell>
                    <TableCell className="truncate font-medium">
                      {row.number}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {formatDate(row.date)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {row.dueDate ? formatDate(row.dueDate) : "—"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span
                        className="block truncate"
                        title={accounts.find((account) => account.code === row.party)?.description ?? row.party}
                      >
                        {accounts.find((account) => account.code === row.party)?.description ?? row.party}
                      </span>
                    </TableCell>
                    <TableCell className="truncate" title={row.location}>
                      {row.location}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {money(row.total)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title={`Print challan ${row.number}`}
                          aria-label={`Print challan ${row.number}`}
                          onClick={() => {
                            setPrintChallan(row);
                            setPrintPreviewOpen(true);
                          }}
                        >
                          <Mdl2Icon name="print" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title={`Edit challan ${row.number}`}
                          aria-label={`Edit challan ${row.number}`}
                          onClick={() => beginEdit(row)}
                        >
                          <Mdl2Icon name="edit" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title={`Delete challan ${row.number}`}
                          aria-label={`Delete challan ${row.number}`}
                          onClick={() => setDeleteNumbers([row.number])}
                        >
                          <Mdl2Icon name="delete" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={8}
                      className="h-20 text-center text-muted-foreground"
                    >
                      No documents posted yet.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
      {printChallan && (
        <>
          <PrintDocument
            company={company}
            logo={logo}
            title={`${type === "PURCHASE" ? "Purchase" : "Sale"} Challan`}
            subtitle={printChallan.description || undefined}
            reportLayout
            reportFilters={[
              `Challan No: ${printChallan.number}`,
              `Date: ${formatDate(printChallan.date)}`,
              `Due date: ${printChallan.dueDate ? formatDate(printChallan.dueDate) : "—"}`,
              `Location: ${printChallan.location}`,
            ]}
            columns={[
              "#",
              "Item code",
              "Description",
              "Brand",
              "Category",
              "Qty / unit",
              "Rate list",
              "Discount",
              "Disc. %",
              "Net rate",
              "Amount",
            ]}
            rows={printRows}
            total={money(printChallan.total)}
            totalDetails={[
              ...(printChallan.addOn
                ? [{ label: "Add on", value: money(printChallan.addOn) }]
                : []),
              ...(printChallan.reduction
                ? [
                    {
                      label: "Reduction",
                      value: `−${money(printChallan.reduction)}`,
                    },
                  ]
                : []),
            ]}
            challan={{
              number: printChallan.number,
              date: printChallan.date,
              party: printParty,
              partyLabel: type === "SALE" ? "Customer" : "Supplier",
              location: printChallan.location,
            }}
          />
          <PrintPreviewDialog
            open={printPreviewOpen}
            onOpenChange={setPrintPreviewOpen}
            onPrint={requestPrint}
            company={company}
            logo={logo}
            title={`${type === "PURCHASE" ? "Purchase" : "Sale"} Challan`}
            subtitle={printChallan.description || undefined}
            reportLayout
            reportFilters={[
              `Challan No: ${printChallan.number}`,
              `Date: ${formatDate(printChallan.date)}`,
              `Due date: ${printChallan.dueDate ? formatDate(printChallan.dueDate) : "—"}`,
              `Location: ${printChallan.location}`,
            ]}
            columns={[
              "#",
              "Item code",
              "Description",
              "Brand",
              "Category",
              "Qty / unit",
              "Rate list",
              "Discount",
              "Disc. %",
              "Net rate",
              "Amount",
            ]}
            rows={printRows}
            total={money(printChallan.total)}
            totalDetails={[
              ...(printChallan.addOn
                ? [{ label: "Add on", value: money(printChallan.addOn) }]
                : []),
              ...(printChallan.reduction
                ? [
                    {
                      label: "Reduction",
                      value: `−${money(printChallan.reduction)}`,
                    },
                  ]
                : []),
            ]}
            challan={{
              number: printChallan.number,
              date: printChallan.date,
              party: printParty,
              partyLabel: type === "SALE" ? "Customer" : "Supplier",
              location: printChallan.location,
            }}
          />
        </>
      )}
      <BulkDeleteDialog
        ids={deleteNumbers}
        label="challan"
        onOpenChange={(open) => {
          if (!open) setDeleteNumbers([]);
        }}
        onDelete={onDelete}
        onDeleted={(deleted) =>
          setSelectedIds((current) =>
            current.filter((id) => !deleted.includes(id)),
          )
        }
      />
    </section>
  );
}
