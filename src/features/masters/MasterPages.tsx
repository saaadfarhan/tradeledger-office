import { officeBridge } from "@/api/officeBridge";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { CommandBar } from "@/components/ui/command-bar";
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
import type { Account, CompanyProfile, Item, ItemAttributes, PendingGood, PendingGoodInput } from "@/types";
import { ConfirmActionDialog } from "@/components/feedback/ConfirmActionDialog";
import { PrintDocument, PrintPreviewDialog } from "@/features/printing/PrintDocument";
import { requestPrint } from "@/features/printing/request-print";
import { shareWhatsAppDocument } from "@/features/printing/share-whatsapp";
import { FormSectionHeading } from "@/components/forms/FormSectionHeading";
import { formatMoney as money, formatQuantity } from "@/lib/formatters";
import {
  FormSelect,
  PakistaniNumberInput,
  PersistentSelectField,
} from "@/components/forms/Fields";
import { PageHeader } from "@/components/layout/PageHeader";

export function MasterPage({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-5">
      <PageHeader title={title} description={description} />
      {children}
    </section>
  );
}

type AccountTreeRow = { account: Account; depth: number; hasChildren: boolean };
type ItemHierarchyCategory = { key: string; name: string; items: Item[] };
type ItemHierarchyBrand = {
  key: string;
  name: string;
  categories: ItemHierarchyCategory[];
};

function buildItemHierarchy(items: Item[]): ItemHierarchyBrand[] {
  const brands = new Map<string, { name: string; categories: Map<string, ItemHierarchyCategory> }>();
  for (const item of items) {
    const itemBrands = [...new Set((item.brands ?? []).map((name) => name.trim()).filter(Boolean))];
    const itemCategories = [...new Set((item.categories ?? []).map((name) => name.trim()).filter(Boolean))];
    const brandNames = itemBrands.length ? itemBrands : [""];
    const categoryNames = itemCategories.length ? itemCategories : [""];
    for (const brandName of brandNames) {
      const brandKey = brandName.toLocaleLowerCase();
      let brand = brands.get(brandKey);
      if (!brand) {
        brand = { name: brandName || "No brand", categories: new Map() };
        brands.set(brandKey, brand);
      }
      for (const categoryName of categoryNames) {
        const categoryKey = categoryName.toLocaleLowerCase();
        let category = brand.categories.get(categoryKey);
        if (!category) {
          category = {
            key: `category:${encodeURIComponent(brandKey || "∅")}:${encodeURIComponent(categoryKey || "∅")}`,
            name: categoryName || "No category",
            items: [],
          };
          brand.categories.set(categoryKey, category);
        }
        if (!category.items.some((candidate) => candidate.code === item.code))
          category.items.push(item);
      }
    }
  }
  return [...brands.entries()]
    .map(([brandKey, brand]) => ({
      key: `brand:${encodeURIComponent(brandKey || "∅")}`,
      name: brand.name,
      categories: [...brand.categories.values()]
        .map((category) => ({
          ...category,
          items: [...category.items].sort((a, b) =>
            a.description.localeCompare(b.description) || a.code.localeCompare(b.code),
          ),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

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
  onSearch,
  onSave,
  onDelete,
}: {
  accounts: Account[];
  query: string;
  onSearch: (value: string) => void;
  onSave: (value: Account & { __baseline?: Partial<Account> }) => Promise<void>;
  onDelete: (code: string) => Promise<void>;
}) {
  const chartAccounts = useMemo(() => accounts.filter((account) => !account.systemManaged), [accounts]);
  const getCollapsedAccountCodes = () =>
    new Set(
      chartAccounts
        .filter((account) =>
          chartAccounts.some((candidate) => candidate.parentCode === account.code),
        )
        .map((account) => account.code),
    );
  const [collapsed, setCollapsed] = useState<Set<string>>(
    getCollapsedAccountCodes,
  );
  const previousQuery = useRef(query);
  const hasInitializedAccounts = useRef(chartAccounts.length > 0);
  useEffect(() => {
    if (previousQuery.current !== query) {
      previousQuery.current = query;
      setCollapsed(new Set());
      return;
    }
    if (!hasInitializedAccounts.current && chartAccounts.length > 0) {
      hasInitializedAccounts.current = true;
      setCollapsed(getCollapsedAccountCodes());
    }
  }, [chartAccounts, query]);
  const treeRows = buildAccountTree(chartAccounts, query);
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
    chartAccounts.find((parent) => parent.code === account.parentCode)
      ?.description ?? "—",
    account.closingBalance == null || Math.abs(account.closingBalance) < 0.005
      ? "—"
      : `${money(Math.abs(account.closingBalance))} ${account.closingBalance < 0 ? "Cr" : "Dr"}`,
  ]);
  const records = shownRows.map(({ account }) => ({
    code: account.code,
    description: account.description,
    parentCode: account.parentCode ?? "",
    openingBalance: String(account.openingBalance),
    openingBalanceSide: account.openingBalanceSide,
    phoneNo: account.phoneNo ?? "",
    ntnNumber: account.ntnNumber ?? "",
    mobileNo: account.mobileNo ?? "",
    gstNo: account.gstNo ?? "",
    address: account.address ?? "",
  }));
  return (
    <MasterTable
      idKind="account"
      title="Accounts"
      createLabel="Add account"
      treeActions={
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCollapsed(new Set())}
          >
            <Mdl2Icon name="add" data-icon="inline-start" />
            Expand all
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setCollapsed(
                new Set(
                  chartAccounts
                    .filter((account) =>
                      chartAccounts.some(
                        (candidate) => candidate.parentCode === account.code,
                      ),
                    )
                    .map((account) => account.code),
                ),
              )
            }
          >
            <Mdl2Icon name="remove" data-icon="inline-start" />
            Collapse all
          </Button>
        </>
      }
      toolbarStart={
        <div className="relative w-full max-w-sm">
          <Mdl2Icon name="search" className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            data-operator-search
            title="Focus search (Ctrl+F)"
            aria-label="Search accounts"
            className="pl-9"
            placeholder="Search accounts"
            value={query}
            onChange={(event) => onSearch(event.target.value)}
          />
        </div>
      }
      columns={["Code", "Description", "Parent account", "Closing balance", ""]}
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
        { key: "description", label: "Name", required: true },
        { key: "phoneNo", label: "Phone no" },
        { key: "ntnNumber", label: "NTN Number" },
        { key: "mobileNo", label: "Mobile No" },
        { key: "gstNo", label: "G.S.T. no" },
        { key: "address", label: "Address" },
        {
          key: "parentCode",
          label: "Parent account",
          type: "select",
          emptyHint:
            "No parent accounts yet. Leave this blank to create a top-level account.",
          options: [
            { value: "", label: "Top-level account" },
            ...chartAccounts.map((account) => ({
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
          numberFormat: "pakistani",
        },
        {
          key: "openingBalanceSide",
          label: "Balance side",
          type: "select",
          saveOnLast: true,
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
          phoneNo: value.phoneNo || "",
          ntnNumber: value.ntnNumber || "",
          mobileNo: value.mobileNo || "",
          gstNo: value.gstNo || "",
          address: value.address || "",
          ...(baseline ? { __baseline: baseline as Partial<Account> } : {}),
        })
      }
      onDelete={onDelete}
    />
  );
}

export function ItemsTable({
  rows,
  catalogItems,
  query,
  onSearch,
  itemNames,
  locations,
  onCreateLocation,
  onDeleteLocation,
  onRenameLocation,
  focusCode,
  onFocusHandled,
  onSave,
  onDelete,
}: {
  rows: Item[];
  catalogItems: Item[];
  query: string;
  onSearch: (value: string) => void;
  itemNames?: string[];
  locations: string[];
  onCreateLocation?: (name: string) => Promise<void>;
  onDeleteLocation?: (name: string) => Promise<void>;
  onRenameLocation?: (oldName: string, newName: string) => Promise<void>;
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
  const [itemAttributes, setItemAttributes] = useState<ItemAttributes>({
    brands: [] as string[],
    categories: [] as string[],
    units: [] as string[],
  });
  useEffect(() => {
    void officeBridge.items
      .attributes()
      .then(setItemAttributes)
      .catch(() => {});
  }, []);
  const hierarchy = useMemo(
    () => buildItemHierarchy(catalogItems),
    [catalogItems],
  );
  const hierarchyGroupKeys = hierarchy.flatMap((brand) => [
    brand.key,
    ...brand.categories.map((category) => category.key),
  ]);
  const hierarchySignature = hierarchyGroupKeys.join("\u001f");
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
    () => new Set(),
  );
  const hierarchyStateRef = useRef({ query, signature: "" });
  useEffect(() => {
    if (
      hierarchyStateRef.current.query === query &&
      hierarchyStateRef.current.signature === hierarchySignature
    ) return;
    hierarchyStateRef.current = { query, signature: hierarchySignature };
    setCollapsedGroups(
      query.trim() ? new Set() : new Set(hierarchyGroupKeys),
    );
  }, [query, hierarchySignature]);
  const itemRows: string[][] = [];
  const itemRecords: Array<Record<string, string>> = [];
  const itemBaselines: Array<Record<string, unknown>> = [];
  const itemTreeControls: TreeRowControl[] = [];
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const pushGroup = (
    key: string,
    name: string,
    depth: number,
    hasChildren: boolean,
  ) => {
    itemRows.push([key, name, "", "", "", "", ""]);
    itemRecords.push({ code: key, description: name });
    itemBaselines.push({});
    itemTreeControls.push({
      code: key,
      depth,
      hasChildren,
      collapsed: collapsedGroups.has(key),
      kind: "group",
      hideLeafToggle: true,
      onToggle: () => setCollapsedGroups((current) => {
        const next = new Set(current);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      }),
    });
  };
  for (const brand of hierarchy) {
    const brandMatches = Boolean(
      normalizedQuery && brand.name.toLocaleLowerCase().includes(normalizedQuery),
    );
    const visibleCategories = brand.categories.flatMap((category) => {
      const categoryMatches = Boolean(
        normalizedQuery && category.name.toLocaleLowerCase().includes(normalizedQuery),
      );
      const matchingItems = category.items.filter((item) =>
        `${item.code} ${item.description}`.toLocaleLowerCase().includes(normalizedQuery),
      );
      if (
        normalizedQuery &&
        !brandMatches &&
        !categoryMatches &&
        matchingItems.length === 0
      ) return [];
      const visibleItems = normalizedQuery && !brandMatches && !categoryMatches
        ? matchingItems
        : category.items;
      return [{
        category,
        items: visibleItems,
      }];
    });
    if (normalizedQuery && !brandMatches && visibleCategories.length === 0) continue;
    pushGroup(brand.key, `Brand: ${brand.name}`, 0, visibleCategories.length > 0);
    if (collapsedGroups.has(brand.key)) continue;
    for (const { category, items: visibleItems } of visibleCategories) {
      pushGroup(category.key, `Category: ${category.name}`, 1, visibleItems.length > 0);
      if (collapsedGroups.has(category.key)) continue;
      for (const item of visibleItems) {
        const quantity = (item.stockBreakdown ?? []).reduce(
          (total, stock) => total + stock.quantity,
          0,
        );
        itemRows.push([
          item.code,
          item.description,
          formatQuantity(quantity),
          item.purchaseRate ? money(item.purchaseRate) : "—",
          item.itemRate ? money(item.itemRate) : "—",
          item.saleRate ? money(item.saleRate) : "—",
        ]);
        itemRecords.push({
          code: item.code,
          description: item.description,
          unit: item.unit ?? "Unit",
          brands: item.brands?.[0] ?? "",
          categories: item.categories?.[0] ?? "",
          stockQuantity: String(quantity),
          saleRate: String(Number(item.saleRate ?? 0)),
          itemRate: String(Number(item.itemRate ?? item.saleRate ?? 0)),
          purchaseRate: String(Number(item.purchaseRate ?? 0)),
          quantityToAdd: "",
          location: "",
        });
        itemBaselines.push(item);
        itemTreeControls.push({
          code: item.code,
          depth: 2,
          hasChildren: false,
          collapsed: false,
          hideLeafToggle: true,
          onToggle: () => {},
        });
      }
    }
  }
  return (
    <MasterTable
      idKind="item"
      focusCode={focusCode}
      onFocusHandled={onFocusHandled}
      title="Chart of Items"
      createLabel="Add item"
      treeActions={
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCollapsedGroups(new Set())}
          >
            <Mdl2Icon name="add" data-icon="inline-start" />
            Expand all
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCollapsedGroups(new Set(hierarchyGroupKeys))}
          >
            <Mdl2Icon name="remove" data-icon="inline-start" />
            Collapse all
          </Button>
        </>
      }
      toolbarStart={
        <div className="relative w-full max-w-sm">
          <Mdl2Icon name="search" className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            data-operator-search
            title="Focus search (Ctrl+F)"
            aria-label="Search items"
            className="pl-9"
            placeholder="Search items"
            value={query}
            onChange={(event) => onSearch(event.target.value)}
          />
        </div>
      }
      columns={[
        "Code",
        "Name",
        "Quantity",
        "Rate list",
        "Purchase rate",
        "Sale rate",
        "Actions",
      ]}
      rows={itemRows}
      records={itemRecords}
      baselineRecords={itemBaselines}
      treeRows={itemTreeControls}
      treeDescription="Brand → Category → Item. The columns show details for item rows."
      onCreateLocation={onCreateLocation}
      onDeleteLocation={onDeleteLocation}
      onRenameLocation={onRenameLocation}
      fields={[
        {
          key: "code",
          label: "Item Code",
          section: "Item details",
          auto: true,
        },
        {
          key: "brands",
          label: "Brand",
          type: "persisted-select",
          optionKind: "brand",
          options: itemAttributes.brands,
          searchable: true,
        },
        {
          key: "categories",
          label: "Category",
          type: "persisted-select",
          optionKind: "category",
          options: itemAttributes.categories,
          searchable: true,
        },
        {
          key: "description",
          label: "Item name",
          type: "persisted-select",
          options: Array.from(new Set(
            (itemNames ?? rows.map((item) => item.description))
              .map((name) => name.trim())
              .filter(Boolean),
          )),
          searchable: true,
          required: true,
          emptyHint: "Add the first item name to create a catalog item.",
          addDescription: "The name is saved when you save this item.",
        },
        {
          key: "unit",
          label: "Unit",
          type: "persisted-select",
          optionKind: "unit",
          options: itemAttributes.units ?? [],
          searchable: true,
          required: true,
          defaultValue: "Unit",
        },
        {
          key: "purchaseRate",
          label: "Rate list",
          section: "COMPANY RATE LIST",
          type: "number",
          required: true,
          numberFormat: "pakistani",
        },
        {
          key: "itemRate",
          label: "Purchase rate",
          section: "Purchase and sale rates",
          type: "number",
          required: false,
          numberFormat: "pakistani",
        },
        {
          key: "saleRate",
          label: "Sale rate",
          type: "number",
          required: false,
          numberFormat: "pakistani",
        },
        {
          key: "quantityToAdd",
          label: "Opening Quantity",
          section: "Inventory",
          type: "number",
          placeholder: "",
        },
        {
          key: "location",
          label: "Warehouse",
          type: "select",
          saveOnLast: true,
          options: locations.map((place) => ({ value: place, label: place })),
          emptyHint: "Add a warehouse on the Locations page, then return here.",
        },
      ]}
      onSave={async (value, baseline) => {
        await onSave({
          code: value.code,
          description: value.description,
          brands: value.brands ? [value.brands] : [],
          categories: value.categories ? [value.categories] : [],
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
        setItemAttributes(
          await officeBridge.items.addAttribute({ kind, value }),
        );
      }}
      onDeleteOption={async (brand) => {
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
      }}
      onRenameBrand={async (oldName, newName) => {
        const attributes = await officeBridge.items.renameBrand(oldName, newName);
        setItemAttributes(attributes);
      }}
      onDeleteCategory={async (category) => {
        if (!window.confirm(`Delete “${category}” from the saved category list? Categories assigned to items cannot be deleted.`)) return;
        const attributes = await officeBridge.items.deleteCategory(category);
        setItemAttributes(attributes);
        toast.success(`Category “${category}” deleted`);
      }}
      onRenameCategory={async (oldName, newName) => {
        const attributes = await officeBridge.items.renameCategory(oldName, newName);
        setItemAttributes(attributes);
      }}
      onDeleteUnit={async (name) => {
        if (!window.confirm(`Delete “${name}” from the saved unit list? Existing item and challan values remain unchanged.`)) return;
        setItemAttributes(await officeBridge.items.deleteUnit(name));
      }}
      onRenameUnit={async (oldName, newName) => {
        setItemAttributes(await officeBridge.items.renameUnit(oldName, newName));
      }}
      onRenameItemName={async (oldName, newName) => {
        const matchingItems = catalogItems.filter(
          (item) => item.description.trim().toLocaleLowerCase() === oldName.trim().toLocaleLowerCase(),
        );
        if (!matchingItems.length) throw new Error("Item name does not exist");
        if (!window.confirm(`Rename “${oldName}” to “${newName}” on ${matchingItems.length} catalog item${matchingItems.length === 1 ? "" : "s"}?`)) return false;
        for (const item of matchingItems) {
          await onSave({
            ...item,
            description: newName,
            itemRate: item.itemRate ?? item.saleRate ?? 0,
            saleRate: item.saleRate ?? 0,
            __baseline: item,
          });
        }
      }}
      onDeleteItemName={async (name) => {
        const matchingItems = catalogItems.filter(
          (item) => item.description.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase(),
        );
        if (!matchingItems.length) throw new Error("Item name does not exist");
        const confirmed = window.confirm(
          `Delete “${name}” from saved item names? This deletes ${matchingItems.length} catalog item${matchingItems.length === 1 ? "" : "s"}. Items with stock or transaction history cannot be deleted.`,
        );
        if (!confirmed) return;
        for (const item of matchingItems) await onDelete(item.code);
        toast.success(`Item name “${name}” deleted`);
      }}
      onDelete={onDelete}
    />
  );
}

export function PendingGoodsTable({
  rows,
  catalogItems,
  accounts,
  company,
  logo,
  query,
  onSearch,
  onSave,
  onDelete,
}: {
  rows: PendingGood[];
  catalogItems: Item[];
  accounts: Account[];
  company: CompanyProfile | null;
  logo: string | null;
  query: string;
  onSearch: (value: string) => void;
  onSave: (value: PendingGoodInput) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
}) {
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [pendingTableOrder, setPendingTableOrder] = useState<string[]>([]);
  const brandOptions = useMemo(
    () =>
      [...new Set(
        catalogItems
          .flatMap((item) => item.brands ?? [])
          .map((name) => name.trim())
          .filter(Boolean),
      )].sort((a, b) => a.localeCompare(b)),
    [catalogItems],
  );
  const categoryOptions = (brandName: string) => {
    const brand = brandName.trim();
    if (!brand) return [];
    return [...new Set(
      catalogItems
        .filter((item) => (item.brands ?? []).some((name) => name.trim() === brand))
        .flatMap((item) => item.categories ?? [])
        .map((name) => name.trim())
        .filter(Boolean),
    )].sort((a, b) => a.localeCompare(b));
  };
  const itemOptions = (brandName: string, categoryName: string) => {
    const brand = brandName.trim();
    const category = categoryName.trim();
    if (!brand || !category) return [];
    return catalogItems
      .filter(
        (item) =>
          (item.brands ?? []).some((name) => name.trim() === brand) &&
          (item.categories ?? []).some((name) => name.trim() === category),
      )
      .sort(
        (a, b) =>
          a.description.localeCompare(b.description) || a.code.localeCompare(b.code),
      )
      .map((item) => ({ value: item.code, label: item.description }));
  };
  const pendingRecords = rows.map((row) => ({
    code: String(row.id),
    description: row.partyName,
    partyName: row.partyName,
    brand: row.brand,
    category: row.category,
    itemCode: row.itemCode,
    itemName: row.itemName,
    quantity: String(row.quantity),
  }));
  const pendingRows = rows.map((row) => [
    row.partyName,
    row.brand,
    row.category,
    row.itemName || row.itemCode,
    formatQuantity(row.quantity),
  ]);
  const pendingOrderIndex = new Map(pendingTableOrder.map((key, index) => [key, index]));
  const orderedPendingRows = [...rows].sort((left, right) => {
    const leftIndex = pendingOrderIndex.get(String(left.id));
    const rightIndex = pendingOrderIndex.get(String(right.id));
    if (leftIndex !== undefined && rightIndex !== undefined) return leftIndex - rightIndex;
    if (leftIndex !== undefined) return -1;
    if (rightIndex !== undefined) return 1;
    return 0;
  });
  const pendingPrintRows = orderedPendingRows.map((row) => [
    row.partyName,
    row.brand,
    row.category,
    row.itemName || row.itemCode,
    formatQuantity(row.quantity),
  ]);
  const printColumns = ["Party name", "Brand", "Category", "Item", "Qty"];
  const printFilters = query.trim() ? [`Search: ${query.trim()}`] : [];
  const totalQuantity = rows.reduce((total, row) => total + Number(row.quantity || 0), 0);
  const printSummaryFigures = [
    { label: "Total Quantity", value: formatQuantity(totalQuantity) },
  ];
  const shareToWhatsApp = () => {
    void shareWhatsAppDocument({
      company,
      title: "Pending Goods",
      columns: printColumns,
      rows: pendingPrintRows,
      reportFilters: printFilters,
      summaryFigures: printSummaryFigures,
    });
  };
  return (
    <>
    <MasterTable
      idKind="pendingGood"
      title="Pending Goods"
      createLabel="Add pending goods"
      headerActions={
        <>
          <Button
            type="button"
            variant="outline"
            title="Print pending goods"
            onClick={() => setPrintPreviewOpen(true)}
          >
            <Mdl2Icon name="print" data-icon="inline-start" />
            Print
          </Button>
          <Button
            type="button"
            variant="outline"
            title="Share pending goods on WhatsApp"
            onClick={shareToWhatsApp}
          >
            <Mdl2Icon name="share" data-icon="inline-start" />
            Share on WhatsApp
          </Button>
        </>
      }
      toolbarStart={
        <div className="relative w-full max-w-sm">
          <Mdl2Icon name="search" className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            data-operator-search
            title="Focus search (Ctrl+F)"
            aria-label="Search pending goods"
            className="pl-9"
            placeholder="Search pending goods"
            value={query}
            onChange={(event) => onSearch(event.target.value)}
          />
        </div>
      }
      columns={["Party name", "Brand", "Category", "Item", "Qty", "Actions"]}
      rows={pendingRows}
      records={pendingRecords}
      rowKeys={pendingRecords.map((record) => record.code)}
      onOrderedRowKeysChange={(keys) => setPendingTableOrder((current) => current.length === keys.length && current.every((key, index) => key === keys[index]) ? current : keys)}
      baselineRecords={rows as unknown as Array<Record<string, unknown>>}
      fields={[
        {
          key: "partyName",
          label: "Party name",
          section: "Pending goods details",
          type: "select",
          searchable: true,
          required: true,
          optionsFor: () =>
            accounts.map((account) => ({
              value: account.description,
              label: `${account.description} — ${account.code}`,
            })),
          emptyHint: "Add accounts in Chart of Accounts first.",
          placeholder: "Select party",
        },
        {
          key: "brand",
          label: "Brand",
          type: "persisted-select",
          options: brandOptions,
          searchable: true,
          required: true,
          resetOnChange: ["category", "itemCode"],
          emptyHint: "Add items with brands on the Chart of Items page first.",
        },
        {
          key: "category",
          label: "Category",
          type: "persisted-select",
          optionsFor: (values) => categoryOptions(values.brand ?? ""),
          searchable: true,
          required: true,
          resetOnChange: ["itemCode"],
          emptyHint: "Select a brand first.",
        },
        {
          key: "itemCode",
          label: "Item",
          type: "select",
          optionsFor: (values) =>
            itemOptions(values.brand ?? "", values.category ?? ""),
          searchable: true,
          required: true,
          saveOnLast: true,
          emptyHint: "Select a brand and category first.",
          placeholder: "Select item",
        },
        {
          key: "quantity",
          label: "Qty",
          section: "Stock",
          type: "number",
          required: true,
        },
      ]}
      onSave={async (value, baseline) => {
        await onSave({
          id: baseline ? Number(value.code) : undefined,
          partyName: value.partyName ?? "",
          brand: value.brand ?? "",
          category: value.category ?? "",
          itemCode: value.itemCode ?? "",
          quantity: Number(value.quantity),
        });
      }}
      onDelete={async (code) => onDelete(Number(code))}
    />
    <PrintDocument
      company={company}
      logo={logo}
      title="Pending Goods"
      columns={printColumns}
      rows={pendingPrintRows}
      numericColumns={["Qty"]}
      reportLayout
      pageSize="narrow"
      reportFilters={printFilters}
      summaryFigures={printSummaryFigures}
    />
    <PrintPreviewDialog
      open={printPreviewOpen}
      onOpenChange={setPrintPreviewOpen}
      onPrint={requestPrint}
      company={company}
      logo={logo}
      title="Pending Goods"
      columns={printColumns}
      rows={pendingPrintRows}
      numericColumns={["Qty"]}
      reportLayout
      pageSize="narrow"
      reportFilters={printFilters}
      summaryFigures={printSummaryFigures}
    />
    </>
  );
}

type EditorField = {
  key: string;
  label: string;
  section?: string;
  type?:
    | "text"
    | "number"
    | "select"
    | "location"
    | "persisted-select"
    | "persisted-multi-select";
  numberFormat?: "pakistani";
  optionKind?: "brand" | "category" | "unit";
  searchable?: boolean;
  saveOnLast?: boolean;
  auto?: boolean;
  required?: boolean;
  emptyHint?: string;
  addDescription?: string;
  helpText?: string;
  placeholder?: string;
  defaultValue?: string;
  locationOptions?: string[];
  options?: Array<{ value: string; label: string }> | string[];
  optionsFor?: (
    values: Record<string, string>,
  ) => Array<{ value: string; label: string }> | string[];
  resetOnChange?: string[];
};

type TreeRowControl = {
  code: string;
  depth: number;
  hasChildren: boolean;
  collapsed: boolean;
  onToggle: () => void;
  kind?: "group";
  hideLeafToggle?: boolean;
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
  onCreateLocation,
  onDeleteLocation,
  onRenameLocation,
  onDeleteOption,
  onRenameBrand,
  onDeleteCategory,
  onRenameCategory,
  onDeleteUnit,
  onRenameUnit,
  onDeleteItemName,
  onRenameItemName,
  treeRows,
  treeDescription,
  treeActions,
  headerActions,
  toolbarStart,
  rowAction,
  rowKeys,
  focusCode,
  onFocusHandled,
  onOrderedRowKeysChange,
}: {
  idKind: "account" | "item" | "pendingGood";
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
  onCreateOption?: (kind: "brand" | "category" | "unit", value: string) => Promise<void>;
  onCreateLocation?: (name: string) => Promise<void>;
  onDeleteLocation?: (name: string) => Promise<void>;
  onRenameLocation?: (oldName: string, newName: string) => Promise<void>;
  onDeleteOption?: (value: string) => Promise<void>;
  onRenameBrand?: (oldName: string, newName: string) => Promise<void | boolean>;
  onDeleteCategory?: (category: string) => Promise<void>;
  onRenameCategory?: (oldName: string, newName: string) => Promise<void | boolean>;
  onDeleteUnit?: (unit: string) => Promise<void>;
  onRenameUnit?: (oldName: string, newName: string) => Promise<void | boolean>;
  onDeleteItemName?: (name: string) => Promise<void>;
  onRenameItemName?: (oldName: string, newName: string) => Promise<void | boolean>;
  treeRows?: TreeRowControl[];
  treeDescription?: string;
  treeActions?: React.ReactNode;
  headerActions?: React.ReactNode;
  toolbarStart?: React.ReactNode;
  rowAction?: { label: string; onSelect: (index: number) => void };
  rowKeys?: string[];
  focusCode?: string;
  onFocusHandled?: () => void;
  onOrderedRowKeysChange?: (orderedRowKeys: string[]) => void;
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
  const focusRecordExists = Boolean(
    focusCode && records.some((record) => record.code === focusCode),
  );
  useEffect(() => {
    if (idKind !== "item" || !focusCode || !focusRecordExists) return;
    const code = focusCode;
    setSelectedCodes((current) =>
      current.length === 1 && current[0] === code ? current : [code],
    );
    const frame = window.requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>(`[data-record-code="${CSS.escape(code)}"]`)
        ?.scrollIntoView({
          behavior: "smooth",
          block: "center",
          inline: "nearest",
        });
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
            : idKind === "item"
              ? await officeBridge.ids.next(idKind)
              : "";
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
  const recordName =
    title === "Pending Goods" ? "pending goods entry" : title.toLowerCase().replace(/s$/, "");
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
              ) &&
              !(
                idKind === "item" &&
                ["description", "brands", "categories"].includes(field.key)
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
        const repeated = Object.fromEntries(
          fields.map((field) => [field.key, field.defaultValue ?? ""]),
        );
        const idField = fields.find((field) => field.auto);
        if (idField) {
          repeated[idField.key] =
            idKind === "account"
              ? nextAccountCode(repeated.parentCode ?? "", [
                  ...accountCodeRecords,
                  {
                    code: values[idField.key],
                    parentCode: values.parentCode ?? "",
                  },
                ])
              : idKind === "item"
                ? await officeBridge.ids.next(idKind)
                : "";
        }
        setValues(repeated);
        const firstField = fields.find((field) => !field.auto);
        window.requestAnimationFrame(
          () =>
            firstField &&
            document.getElementById(`editor-${firstField.key}`)?.focus(),
        );
      } else {
        setOpen(false);
      }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : typeof error === "string" && error.trim()
            ? error
            : `Could not save ${recordName}`,
      );
    } finally {
      setSaving(false);
    }
  };
  useEffect(() => {
    const handleRowShortcut = (event: KeyboardEvent) => {
      if (
        !selectedCodes.length ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.repeat
      )
        return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest(
          "input:not([type='checkbox']), textarea, select, [contenteditable='true'], [role='dialog']",
        )
      )
        return;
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
  const selectableRowCodes = rows
    .filter((row) => treeRows?.find((control) => control.code === row[0])?.kind !== "group")
    .map((row) => row[0]);
  const selectedRecord =
    selectedCodes.length === 1
      ? records.find((record) => record.code === selectedCodes[0])
      : undefined;
  return (
    <>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
          <div className="min-w-0">
            <CardTitle className="text-base">{title}</CardTitle>
            {treeDescription && <CardDescription>{treeDescription}</CardDescription>}
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
            {selectedCodes.length > 0 ? (
              <div className="flex h-10 items-center gap-1.5 rounded-[2px] border border-primary/25 bg-accent/70 px-2.5 text-accent-foreground">
                <span className="px-1 text-sm font-semibold tabular-nums" aria-live="polite">
                  {selectedCodes.length} selected
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="text-accent-foreground hover:bg-background/60"
                  onClick={() => setSelectedCodes([])}
                >
                  <Mdl2Icon name="cancel" data-icon="inline-start" />
                  Clear
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="xs"
                  onClick={() => setDeleteCodes(selectedCodes)}
                >
                  <Mdl2Icon name="delete" data-icon="inline-start" />
                  Delete
                </Button>
              </div>
            ) : (
              <>
                {headerActions}
                {treeActions}
              </>
            )}
            <Button
              data-operator-new
              title={`${createLabel} (Ctrl+N)`}
              onClick={() => void startCreate()}
            >
              <Mdl2Icon name="add" data-icon="inline-start" />
              {createLabel}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
          <div className="min-w-0 flex-1 overflow-x-auto">
            <Table
              className={
                treeRows
                  ? idKind === "account"
                    ? "table-fixed"
                    : "min-w-[72rem] table-fixed"
                  : undefined
              }
              filterable={!treeRows}
              toolbarStart={toolbarStart}
              sorting={!treeRows}
              preserveOrder={Boolean(treeRows)}
              onOrderedRowKeysChange={onOrderedRowKeysChange}
            >
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox
                      aria-label="Select all visible rows"
                      checked={
                        selectableRowCodes.length > 0 &&
                        selectableRowCodes.every((code) => selectedCodes.includes(code))
                      }
                      indeterminate={
                        selectableRowCodes.some((code) => selectedCodes.includes(code)) &&
                        !selectableRowCodes.every((code) => selectedCodes.includes(code))
                      }
                      onCheckedChange={(checked) =>
                        setSelectedCodes(
                          checked ? selectableRowCodes : [],
                        )
                      }
                    />
                  </TableHead>
                  {columns.map((column, index) => (
                    <TableHead
                      key={`${column}-${index}`}
                      className={
                        column === "Actions"
                          ? "w-28 text-right"
                          : column === "Purchase rate" || column === "Sale rate"
                          ? "w-36"
                          : treeRows && idKind === "account"
                          ? [
                              "w-24",
                              undefined,
                              "w-[22%]",
                              "w-[18%]",
                              "w-28 text-right",
                            ][index]
                          : treeRows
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
                    key={treeRows?.[index]?.code ?? rowKeys?.[index] ?? row[0]}
                    data-record-code={idKind === "item" ? row[0] : undefined}
                    data-state={
                      selectedCodes.includes(row[0]) ? "selected" : undefined
                    }
                    aria-selected={selectedCodes.includes(row[0])}
                    data-tree-group={treeRows?.find((control) => control.code === row[0])?.kind === "group" || undefined}
                    onClick={(event) => {
                      if (treeRows?.find((control) => control.code === row[0])?.kind === "group") return;
                      if (
                        (event.target as HTMLElement).closest(
                          "button, [data-slot='checkbox'], input, a, select, textarea",
                        )
                      )
                        return;
                      setSelectedCodes((current) =>
                        current.includes(row[0])
                          ? current.filter((code) => code !== row[0])
                          : [...current, row[0]],
                      );
                    }}
                    className={[
                      "cursor-pointer",
                      treeRows && idKind === "account"
                        ? "text-base font-semibold text-foreground"
                        : "",
                      treeRows ? "transition-none has-aria-expanded:bg-transparent" : "",
                      treeRows?.find((control) => control.code === row[0])?.kind === "group"
                        ? treeRows.find((control) => control.code === row[0])?.depth === 0
                          ? "bg-muted/50 font-semibold hover:bg-muted/50"
                          : "bg-muted/20 font-semibold hover:bg-muted/20"
                        : treeRows
                          ? "font-semibold"
                        : "",
                    ].filter(Boolean).join(" ")}
                  >
                    <TableCell className="w-10">
                      {treeRows?.find((control) => control.code === row[0])?.kind === "group"
                        ? null
                        : <Checkbox
                            aria-label={`Select ${row[0]}`}
                            checked={selectedCodes.includes(row[0])}
                            onCheckedChange={() =>
                              setSelectedCodes((current) =>
                                current.includes(row[0])
                                  ? current.filter((code) => code !== row[0])
                                  : [...current, row[0]],
                              )
                            }
                          />}
                    </TableCell>
                    {row.map((cell, cellIndex) => (
                      <TableCell
                        key={cellIndex}
                        className={[
                          cellIndex > 2 && cellIndex < row.length - 1
                            ? "tabular-nums"
                            : "",
                          treeRows && cellIndex !== 1 ? "max-w-0 truncate" : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                        title={treeRows && cellIndex !== 1 ? cell : undefined}
                      >
                        {treeRows?.find((control) => control.code === row[0])?.kind === "group" && cellIndex === 0
                          ? null
                          : cellIndex === 1 && treeRows ? (
                          <div
                            className="flex items-center gap-1"
                            style={{
                              paddingLeft: `${(treeRows.find((control) => control.code === row[0])?.depth ?? 0) * 22}px`,
                            }}
                          >
                            {(() => {
                              const control = treeRows.find(
                                (candidate) => candidate.code === row[0],
                              );
                              return control && control.depth > 0 ? (
                                <Mdl2Icon
                                  name="cornerDownRight"
                                  className="size-4 shrink-0 text-muted-foreground"
                                />
                              ) : null;
                            })()}
                            {(() => {
                              const control = treeRows.find(
                                (candidate) => candidate.code === row[0],
                              );
                              return control && (control.hasChildren || !control.hideLeafToggle) ? (
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  className="size-7 shrink-0"
                                  aria-label={
                                    control.hasChildren
                                      ? `${control.collapsed ? "Expand" : "Collapse"} ${cell}`
                                      : `No sub-accounts for ${cell}`
                                  }
                                  aria-expanded={
                                    control.hasChildren
                                      ? !control.collapsed
                                      : undefined
                                  }
                                  disabled={!control.hasChildren}
                                  onClick={
                                    control.hasChildren
                                      ? control.onToggle
                                      : undefined
                                  }
                                >
                                  {control.hasChildren && !control.collapsed ? (
                                    <Mdl2Icon name="remove" />
                                  ) : (
                                    <Mdl2Icon name="add" />
                                  )}
                                </Button>
                              ) : null;
                            })()}
                            <span className="min-w-0 truncate" title={cell}>
                              {cell.startsWith("Brand: ") ? cell.slice(7) : cell.startsWith("Category: ") ? cell.slice(10) : cell}
                            </span>
                          </div>
                          ) : (
                          cell
                          )}
                      </TableCell>
                    ))}
                    <TableCell className="w-28 text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        {treeRows?.find((control) => control.code === row[0])?.kind !== "group" && rowAction && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              rowAction.onSelect(
                                records.findIndex(
                                  (record) => record.code === row[0],
                                ),
                              )
                            }
                          >
                            {rowAction.label}
                          </Button>
                        )}
                        {treeRows?.find((control) => control.code === row[0])?.kind !== "group" && <Button
                          variant="ghost"
                          size="icon-sm"
                          title={`Edit ${row[0]}`}
                          aria-label={`Edit ${row[0]}`}
                          onClick={() => startEdit(String(row[0]))}
                        >
                          <Mdl2Icon name="edit" />
                        </Button>}
                        {treeRows?.find((control) => control.code === row[0])?.kind !== "group" && <Button
                          variant="ghost"
                          size="icon-sm"
                          title={`Delete ${row[0]}`}
                          aria-label={`Delete ${row[0]}`}
                          onClick={() => setDeleteCodes([String(row[0])])}
                        >
                          <Mdl2Icon name="delete" />
                        </Button>}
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
          {selectedRecord && (
            <aside
              aria-label="Selected record details"
              className="uwp-content-enter w-full shrink-0 rounded-[2px] border border-border bg-muted/20 p-4 lg:w-80"
            >
              <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {recordName} details
                  </p>
                  <h3 className="mt-0.5 truncate text-base font-semibold">
                    {selectedRecord.description || selectedRecord.code}
                  </h3>
                  <p className="text-xs tabular-nums text-muted-foreground">
                    Code: {selectedRecord.code}
                  </p>
                </div>
                <CommandBar
                  primary={[
                    {
                      id: "edit-detail",
                      label: `Edit ${selectedRecord.code}`,
                      icon: "edit",
                      onSelect: () => startEdit(selectedRecord.code),
                    },
                    {
                      id: "delete-detail",
                      label: `Delete ${selectedRecord.code}`,
                      icon: "delete",
                      variant: "destructive",
                      onSelect: () => setDeleteCodes([selectedRecord.code]),
                    },
                    {
                      id: "close-detail",
                      label: "Clear selection",
                      icon: "cancel",
                      onSelect: () => setSelectedCodes([]),
                    },
                  ]}
                />
              </div>
              <dl className="mt-3 grid grid-cols-1 gap-2.5 text-sm">
                {fields
                  .filter((field) => field.key !== "code" && field.key !== "description")
                  .map((field) => {
                    const raw = selectedRecord[field.key];
                    if (!raw) return null;
                    const matchedOptions = field.optionsFor
                      ? field.optionsFor(selectedRecord)
                      : field.options;
                    const matched = matchedOptions?.find((opt) =>
                      typeof opt === "string" ? opt === raw : opt.value === raw,
                    );
                    const resolved = matched
                      ? typeof matched === "string"
                        ? matched
                        : matched.label
                      : raw;
                    return (
                      <div key={field.key} className="flex flex-col gap-0.5">
                        <dt className="text-xs text-muted-foreground">{field.label}</dt>
                        <dd className="break-words font-medium text-foreground">{resolved}</dd>
                      </div>
                    );
                  })}
              </dl>
            </aside>
          )}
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
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
          <FieldGroup className="grid content-start grid-cols-1 gap-x-5 gap-y-5 sm:grid-cols-2">
            {fields.map((field) => {
              const resolvedOptions = field.optionsFor
                ? field.optionsFor(values)
                : field.options;
              if (
                (idKind === "account" || idKind === "item") &&
                field.key === "code"
              ) {
                return (
                  <Fragment key={field.key}>
                    {field.section && (
                      <FormSectionHeading title={field.section} />
                    )}
                    <div className="col-span-full flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                      <span>{idKind === "account" ? "Account code:" : "Item code:"}</span>
                      <span className="font-medium tabular-nums text-foreground">
                        {values.code}
                      </span>
                    </div>
                  </Fragment>
                );
              }
              return (
                <Fragment key={field.key}>
                  {field.section && (
                    <FormSectionHeading title={field.section} />
                  )}
                  {field.type === "persisted-select" ||
                  field.type === "persisted-multi-select" ? (
                    <PersistentSelectField
                      label={field.label}
                      id={`editor-${field.key}`}
                      required={
                        field.required ??
                        field.type !== "persisted-multi-select"
                      }
                      value={
                        field.type === "persisted-multi-select"
                          ? ""
                          : (values[field.key] ?? "")
                      }
                      onChange={(value) =>
                        setValues((current) => {
                          const next = { ...current, [field.key]: value };
                          for (const key of field.resetOnChange ?? [])
                            next[key] = "";
                          return next;
                        })
                      }
                      options={(resolvedOptions as string[]) ?? []}
                      searchable={field.searchable}
                      openOnFocus={idKind === "item" && field.key === "description"}
                      addDescription={field.addDescription}
                      multiple={false}
                      nextFocusId={
                        idKind === "item" && field.key === "brands"
                          ? "editor-categories"
                          : idKind === "item" && field.key === "categories"
                            ? "editor-description"
                            : idKind === "item" && field.key === "description"
                              ? "editor-unit"
                            : idKind === "pendingGood" && field.key === "brand"
                              ? "editor-category"
                            : idKind === "pendingGood" && field.key === "category"
                              ? "editor-itemCode"
                            : undefined
                      }
                      onAdd={async (value) => {
                        if (field.key === "description" && idKind === "item") {
                          return;
                        }
                        if (!field.optionKind || !onCreateOption) return;
                        await onCreateOption(field.optionKind, value);
                        toast.success(`${field.label} saved`);
                      }}
                      onDeleteOption={
                        field.optionKind === "brand"
                          ? onDeleteOption
                          : field.optionKind === "category"
                            ? onDeleteCategory
                            : field.optionKind === "unit"
                              ? onDeleteUnit
                            : field.key === "description"
                              ? onDeleteItemName
                              : undefined
                      }
                      onRenameOption={
                        field.optionKind === "brand"
                          ? onRenameBrand
                          : field.optionKind === "category"
                            ? onRenameCategory
                            : field.optionKind === "unit"
                              ? onRenameUnit
                            : field.key === "description"
                              ? onRenameItemName
                              : undefined
                      }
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
                      {field.type === "select" &&
                      field.key === "location" &&
                      onCreateLocation ? (
                        <PersistentSelectField
                          label={field.label}
                          id={`editor-${field.key}`}
                          showField={false}
                          value={values[field.key] ?? ""}
                          onChange={(value) =>
                            setValues((current) => ({
                              ...current,
                              [field.key]: value,
                            }))
                          }
                          options={(
                            (field.options as Array<{
                              value: string;
                              label: string;
                            }>) ?? []
                          )
                            .map((option) => option.value)
                            .filter(Boolean)}
                          searchable
                          showNoValueOption
                          saveOnLast={field.saveOnLast}
                          required={field.required ?? false}
                          emptyHint="Add a location to continue."
                          onAdd={onCreateLocation}
                          onDeleteOption={onDeleteLocation}
                          onRenameOption={onRenameLocation}
                          addDescription="Save this location for future stock records and challans."
                        />
                      ) : field.type === "select" ? (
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
                              setValues((current) => {
                                const next = { ...current, [field.key]: value };
                                for (const key of field.resetOnChange ?? [])
                                  next[key] = "";
                                return next;
                              });
                            }
                          }}
                          options={
                            (resolvedOptions as Array<{
                              value: string;
                              label: string;
                            }> | undefined) ?? []
                          }
                          emptyHint={field.emptyHint}
                          saveOnLast={field.saveOnLast}
                          searchable={field.searchable}
                          placeholder={
                            (
                              resolvedOptions as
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
                            <FieldDescription>
                              {field.helpText}
                            </FieldDescription>
                          )}
                        </div>
                      ) : field.numberFormat === "pakistani" ? (
                        <PakistaniNumberInput
                          id={`editor-${field.key}`}
                          disabled={field.auto}
                          placeholder={field.placeholder}
                          value={values[field.key] ?? ""}
                          onChange={(value) =>
                            setValues((current) => ({
                              ...current,
                              [field.key]: value,
                            }))
                          }
                        />
                      ) : (
                        <div className="grid gap-1.5">
                          <Input
                            id={`editor-${field.key}`}
                            type={field.type ?? "text"}
                            disabled={field.auto}
                            step={field.type === "number" ? "any" : undefined}
                            min={
                              field.key === "quantityToAdd" ||
                              field.key === "quantity"
                                ? "0"
                                : undefined
                            }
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
                            <FieldDescription>
                              {field.helpText}
                            </FieldDescription>
                          )}
                        </div>
                      )}
                    </UiField>
                  )}
                </Fragment>
              );
            })}
          </FieldGroup>
          </div>
          <DialogFooter className="mt-0 border-t px-6 py-5 pb-6">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              className={editIndex === null ? "sr-only" : undefined}
              tabIndex={editIndex === null ? -1 : undefined}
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
                data-operator-save-and-add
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
        title={
          deleteCodes.length === 1
            ? `Delete ${deleteCodes[0]}?`
            : `Delete ${deleteCodes.length} records?`
        }
        description={
          deleteCodes.length === 1
            ? "This action cannot be undone."
            : `This permanently deletes the selected records: ${deleteCodes.slice(0, 5).join(", ")}${deleteCodes.length > 5 ? ` and ${deleteCodes.length - 5} more` : ""}.`
        }
        confirmLabel={
          deleting
            ? "Deleting…"
            : `Delete ${deleteCodes.length === 1 ? "record" : `${deleteCodes.length} records`}`
        }
        onConfirm={async () => {
          if (deleting) return;
          setDeleting(true);
          let deleted = 0;
          try {
            for (const code of deleteCodes) {
              await onDelete(code);
              deleted++;
            }
            setSelectedCodes((current) =>
              current.filter((code) => !deleteCodes.includes(code)),
            );
            setDeleteCodes([]);
            toast.success(
              `${deleted} ${recordName}${deleted === 1 ? "" : "s"} deleted`,
            );
          } catch (error) {
            toast.error(
              error instanceof Error
                ? `${deleted} deleted; ${error.message}`
                : `${deleted} deleted; could not delete remaining records`,
            );
          } finally {
            setDeleting(false);
          }
        }}
      />
    </>
  );
}
