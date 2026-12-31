import { officeBridge } from "@/api/officeBridge";
import { Fragment, useEffect, useState } from "react";
import { Mdl2Icon } from "@/components/ui/mdl2-icon";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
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
import type {
  Item,
  ItemAttributes,
  StockMovement,
} from "@/types";
import { PageHeader } from "@/components/layout/PageHeader";
import { formatDate, formatQuantity } from "@/lib/formatters";
import { BulkDeleteDialog, TableSelectionToolbar, toggleRowSelectionFromClick, useRowSelection, useTableActionShortcuts } from "@/components/tables/RowSelection";
import {
  Field,
  PersistentSelectField,
  SearchableItemSelect,
} from "@/components/forms/Fields";

export function LocationsPage({
  locations,
  movements,
  items,
  onSave,
  onDelete,
}: {
  locations: string[];
  movements: StockMovement[];
  items: Item[];
  onSave: (name: string, originalName?: string) => Promise<void>;
  onDelete: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [editingName, setEditingName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [deletingLocations, setDeletingLocations] = useState<string[]>([]);
  const rows = locations.map((name) => {
    const activity = movements.filter((movement) => movement.location === name);
    const stockByItem = new Map<string, number>();
    for (const movement of activity) {
      stockByItem.set(
        movement.itemCode,
        (stockByItem.get(movement.itemCode) ?? 0) + movement.quantity,
      );
    }
    const latestActivity = activity.reduce<StockMovement | null>(
      (latest, movement) =>
        !latest || movement.date > latest.date ||
        (movement.date === latest.date && movement.id > latest.id)
          ? movement
          : latest,
      null,
    );
    return {
      name,
      movements: activity.length,
      stockItems: [...stockByItem.entries()]
        .filter(([, quantity]) => quantity > 0)
        .sort(([itemA], [itemB]) => itemA.localeCompare(itemB, undefined, { numeric: true }))
        .map(([itemCode, quantity]) => ({ itemCode, quantity })),
      items: [...stockByItem.values()].filter((quantity) => quantity > 0).length,
      balance: [...stockByItem.values()].reduce((total, quantity) => total + quantity, 0),
      latestActivity,
    };
  });
  const deletableLocationNames = rows.filter((row) => row.movements === 0).map((row) => row.name);
  const { selectedIds, setSelectedIds, toggle, toggleAll } = useRowSelection(deletableLocationNames);
  useTableActionShortcuts(selectedIds, (selected) => {
    setName(selected);
    setEditingName(selected);
    setEditorOpen(true);
  }, setDeletingLocations);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await onSave(name.trim(), editingName ?? undefined);
      setEditorOpen(false);
      toast.success(editingName ? "Location updated" : "Location added");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : `Could not ${editingName ? "update" : "add"} location`,
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="flex flex-col gap-4">
      <PageHeader
        title="Locations"
        description="Add and manage the locations used by inventory and challan entries."
      />
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <CardTitle className="text-base">Locations</CardTitle>
            <CardDescription>
              {locations.length} saved location{locations.length === 1 ? "" : "s"}{" "}
              · locations with recorded activity cannot be deleted
            </CardDescription>
          </div>
          <Button
            data-operator-new
            title="Add location (Ctrl+N)"
            onClick={() => {
              setName("");
              setEditingName(null);
              setEditorOpen(true);
            }}
          >
            <Mdl2Icon name="add" data-icon="inline-start" />
            Add location
          </Button>
        </CardHeader>
        <CardContent className="grid gap-3">
          <TableSelectionToolbar count={selectedIds.length} onClear={() => setSelectedIds([])} onDelete={() => setDeletingLocations(selectedIds)} />
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10"><Checkbox aria-label="Select all deletable locations" checked={deletableLocationNames.length > 0 && deletableLocationNames.every((id) => selectedIds.includes(id))} indeterminate={deletableLocationNames.some((id) => selectedIds.includes(id)) && !deletableLocationNames.every((id) => selectedIds.includes(id))} onCheckedChange={(checked) => toggleAll(checked)} /></TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead>Items in stock</TableHead>
                  <TableHead>Stock on hand</TableHead>
                  <TableHead>Last activity</TableHead>
                  <TableHead className="w-16" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <Fragment key={row.name}>
                  <TableRow key={row.name} onClick={(event) => { if (row.movements === 0) toggleRowSelectionFromClick(event, () => toggle(row.name)); }} className={row.movements === 0 ? "cursor-pointer" : undefined} data-state={selectedIds.includes(row.name) ? "selected" : undefined}>
                    <TableCell><Checkbox aria-label={`Select ${row.name}`} disabled={row.movements > 0} checked={selectedIds.includes(row.name)} onCheckedChange={() => toggle(row.name)} /></TableCell>
                    <TableCell className="font-medium">{row.name}</TableCell>
                    <TableCell className="tabular-nums">
                      {row.items} item{row.items === 1 ? "" : "s"}
                    </TableCell>
                    <TableCell className="font-medium tabular-nums">
                      {formatQuantity(row.balance)} total units
                    </TableCell>
                    <TableCell>
                      {row.latestActivity ? (
                        <div className="flex flex-col">
                          <span>{formatDate(row.latestActivity.date)} · {row.latestActivity.type}</span>
                          <span className="text-xs text-muted-foreground">
                            {row.latestActivity.document} · {row.latestActivity.itemCode} · {formatQuantity(Math.abs(row.latestActivity.quantity))} units
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">No stock activity</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Edit ${row.name}`}
                          onClick={() => {
                            setName(row.name);
                            setEditingName(row.name);
                            setEditorOpen(true);
                          }}
                        >
                          <Mdl2Icon name="edit" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Delete ${row.name}`}
                          title={row.movements ? `Cannot delete: ${row.movements} stock movements use this location` : `Delete ${row.name}`}
                          disabled={row.movements > 0}
                          onClick={() => setDeletingLocations([row.name])}
                        >
                          <Mdl2Icon name="delete" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                  {row.stockItems.length > 0 && (
                    <TableRow key={`${row.name}-stock`}>
                      <TableCell colSpan={6} className="bg-muted/30 px-8 py-3">
                        <div className="grid gap-x-8 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
                          {row.stockItems.map((item) => (
                            <div key={item.itemCode} className="flex items-baseline justify-between gap-4 border-b border-border/60 py-1 text-sm">
                              <Tooltip>
                                <TooltipTrigger className="min-w-0 truncate text-left font-medium underline decoration-dotted underline-offset-2">
                                  {item.itemCode}
                                </TooltipTrigger>
                                <TooltipContent className="grid gap-1">
                                  <span><strong>Item:</strong> {items.find((candidate) => candidate.code === item.itemCode)?.description || "Unknown item"}</span>
                                  <span><strong>Brand:</strong> {items.find((candidate) => candidate.code === item.itemCode)?.brands.join(", ") || "—"}</span>
                                  <span><strong>Category:</strong> {items.find((candidate) => candidate.code === item.itemCode)?.categories.join(", ") || "—"}</span>
                                </TooltipContent>
                              </Tooltip>
                              <span className="shrink-0 font-medium tabular-nums">{formatQuantity(item.quantity)} units</span>
                            </div>
                          ))}
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                  </Fragment>
                ))}
                {!rows.length && (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="h-20 text-center text-muted-foreground"
                    >
                      No locations yet. Add one to use it in office entries.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
      <Dialog
        open={editorOpen}
        onOpenChange={(open) => {
          setEditorOpen(open);
          if (!open) {
            setName("");
            setEditingName(null);
          }
        }}
      >
        <DialogContent className="flex max-h-[90vh] w-[min(92vw,56rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
          <DialogHeader className="border-b px-6 py-5">
            <DialogTitle>
              {editingName ? "Edit location" : "Add location"}
            </DialogTitle>
            <DialogDescription>
              Saved locations become available in every location selector.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(event) => void submit(event)}
            className="flex min-h-0 flex-1 flex-col"
          >
            <FieldGroup className="flex-1 content-start gap-4 overflow-y-auto p-6">
              <Field label="Location name" id="location-name">
                <Input
                  id="location-name"
                  required
                  maxLength={100}
                  autoFocus
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="e.g. Main warehouse"
                />
              </Field>
            </FieldGroup>
            <DialogFooter className="mt-0 flex-row justify-end border-t px-6 py-5 pb-6">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setEditorOpen(false);
                }}
              >
                Cancel
              </Button>
              <Button
                data-operator-save
                title={`${editingName ? "Save location" : "Add location"} (Ctrl+S)`}
                type="submit"
                disabled={saving || !name.trim()}
              >
                {editingName ? (
                  <Mdl2Icon name="edit" data-icon="inline-start" />
                ) : (
                  <Mdl2Icon name="add" data-icon="inline-start" />
                )}
                {saving
                  ? "Saving…"
                  : editingName
                    ? "Save changes"
                    : "Add location"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <BulkDeleteDialog ids={deletingLocations} label="location" onOpenChange={(open) => { if (!open) setDeletingLocations([]); }} onDelete={onDelete} onDeleted={(deleted) => setSelectedIds((current) => current.filter((id) => !deleted.includes(id)))} />
    </section>
  );
}

export function TransferPage({
  items,
  locations,
  onCreateLocation,
  onDeleteLocation,
  onRenameLocation,
  movements,
  onTransfer,
  onUpdateTransfer,
  onDeleteTransfer,
}: {
  items: Item[];
  locations: string[];
  onCreateLocation?: (name: string) => Promise<void>;
  onDeleteLocation?: (name: string) => Promise<void>;
  onRenameLocation?: (oldName: string, newName: string) => Promise<void>;
  movements: StockMovement[];
  onTransfer: (value: {
    itemCode: string;
    fromLocation: string;
    toLocation: string;
    quantity: number;
    brand: string;
    category: string;
  }) => Promise<void>;
  onUpdateTransfer: (value: { transferId: string; itemCode: string; fromLocation: string; toLocation: string; quantity: number; brand: string; category: string }) => Promise<void>;
  onDeleteTransfer: (transferId: string) => Promise<void>;
}) {
  const [itemCode, setItemCode] = useState("");
  const [fromLocation, setFromLocation] = useState("");
  const [toLocation, setToLocation] = useState("");
  const [quantity, setQuantity] = useState("");
  const [brand, setBrand] = useState("");
  const [category, setCategory] = useState("");
  const [attributes, setAttributes] = useState<ItemAttributes>({ brands: [], categories: [] });
  const [editingTransferId, setEditingTransferId] = useState<string | null>(null);
  const [available, setAvailable] = useState<number | null>(null);
  const [destinationAvailable, setDestinationAvailable] = useState<
    number | null
  >(null);
  const [destinationLoading, setDestinationLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  useEffect(() => { void officeBridge.items.attributes().then(setAttributes).catch(() => setAttributes({ brands: [], categories: [] })); }, []);
  useEffect(() => {
    if (!editorOpen) return;
    const frame = window.requestAnimationFrame(() =>
      document.getElementById("transfer-item")?.focus(),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [editorOpen]);
  useEffect(() => {
    let active = true;
    if (itemCode && fromLocation)
      void officeBridge.stock
        .quantity(itemCode, fromLocation)
        .then((value) => {
          if (active) setAvailable(value);
        })
        .catch(() => {
          if (active) setAvailable(null);
        });
    else setAvailable(null);
    return () => {
      active = false;
    };
  }, [itemCode, fromLocation]);
  useEffect(() => {
    let active = true;
    if (itemCode && toLocation) {
      setDestinationLoading(true);
      void officeBridge.stock
        .quantity(itemCode, toLocation)
        .then((value) => {
          if (active) setDestinationAvailable(value);
        })
        .catch((error) => {
          if (active) {
            setDestinationAvailable(null);
            toast.error(
              error instanceof Error
                ? error.message
                : "Could not load destination stock",
            );
          }
        })
        .finally(() => {
          if (active) setDestinationLoading(false);
        });
    } else {
      setDestinationAvailable(null);
      setDestinationLoading(false);
    }
    return () => {
      active = false;
    };
  }, [itemCode, toLocation]);
  const transferRows = movements.filter((movement) => movement.type === "TRANSFER OUT");
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const value = { itemCode, fromLocation, toLocation, quantity: Number(quantity), brand: brand.trim(), category: category.trim() };
      if (editingTransferId) await onUpdateTransfer({ ...value, transferId: editingTransferId });
      else await onTransfer(value);
      setQuantity("");
      setItemCode("");
      setFromLocation(""); setToLocation(""); setBrand(""); setCategory(""); setEditingTransferId(null);
      setEditorOpen(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not transfer stock",
      );
    } finally {
      setSaving(false);
    }
  }
  function beginEdit(row: StockMovement) {
    const destination = movements.find(
      (movement) => movement.document === row.document && movement.type === "TRANSFER IN",
    )?.location ?? "";
    setEditingTransferId(row.document);
    setItemCode(row.itemCode);
    setFromLocation(row.location);
    setToLocation(destination);
    setQuantity(String(Math.abs(row.quantity)));
    setBrand(row.brand ?? "");
    setCategory(row.category ?? "");
    setEditorOpen(true);
  }
  return (
    <section className="flex flex-col gap-4">
      <PageHeader
        title="Stock Transfer"
        description="Move available quantity between locations without changing total office stock."
      />
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <CardTitle className="text-base">Recent transfer movements</CardTitle>
            <CardDescription>
              Each transfer appears as one outbound and one inbound stock
              movement.
            </CardDescription>
          </div>
          <Button
            data-operator-new
            title="Transfer stock (Ctrl+N)"
            onClick={() => {
              setEditingTransferId(null);
              setItemCode("");
              setFromLocation("");
              setToLocation("");
              setQuantity("");
              setBrand("");
              setCategory("");
              setEditorOpen(true);
            }}
            disabled={!items.length || locations.length < 2}
          >
            <Mdl2Icon name="add" data-icon="inline-start" />
            Transfer stock
          </Button>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Transfer ID</TableHead>
                  <TableHead>Item</TableHead>
                  <TableHead>Brand</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>From</TableHead>
                  <TableHead>To</TableHead>
                  <TableHead className="text-right">Quantity</TableHead>
                  <TableHead className="w-20" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {transferRows.map((row) => (
                  <TableRow key={row.document}>
                    <TableCell>{formatDate(row.date)}</TableCell>
                    <TableCell>{row.document}</TableCell>
                    <TableCell>{row.itemCode}</TableCell>
                    <TableCell>{row.brand || "—"}</TableCell>
                    <TableCell>{row.category || "—"}</TableCell>
                    <TableCell>{row.location}</TableCell>
                    <TableCell>{movements.find((movement) => movement.document === row.document && movement.type === "TRANSFER IN")?.location ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatQuantity(Math.abs(row.quantity))}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon-sm" aria-label={`Edit ${row.document}`} onClick={() => beginEdit(row)}>
                          <Mdl2Icon name="edit" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Delete ${row.document}`}
                          onClick={() => {
                            if (window.confirm(`Delete transfer ${row.document}?`))
                              void onDeleteTransfer(row.document).catch((error) => toast.error(error instanceof Error ? error.message : "Could not delete transfer"));
                          }}
                        >
                          <Mdl2Icon name="delete" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {!transferRows.length && (
                  <TableRow>
                    <TableCell
                      colSpan={9}
                      className="h-20 text-center text-muted-foreground"
                    >
                      No transfers have been recorded.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="flex max-h-[90vh] w-[min(92vw,48rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
          <DialogHeader className="border-b px-6 py-5">
            <DialogTitle>{editingTransferId ? `Edit transfer ${editingTransferId}` : "Transfer item stock"}</DialogTitle>
            <DialogDescription>
              Both location movements save together. Source stock can go below
              zero. The destination must differ from the source.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(event) => void submit(event)}
            className="flex min-h-0 flex-1 flex-col"
          >
            <FieldGroup className="grid min-h-0 flex-1 grid-cols-1 content-start gap-4 overflow-y-auto p-6 sm:grid-cols-2">
              <div className="grid gap-4 sm:col-span-2 sm:grid-cols-3">
                <PersistentSelectField
                  label="Brand"
                  id="transfer-brand"
                  value={brand}
                  onChange={setBrand}
                  options={attributes.brands}
                  onAdd={async (value) => setAttributes(await officeBridge.items.addAttribute({ kind: "brand", value }))}
                  required={false}
                  searchable
                  emptyLabel="No brand"
                />
                <PersistentSelectField
                  label="Category"
                  id="transfer-category"
                  value={category}
                  onChange={setCategory}
                  options={attributes.categories}
                  onAdd={async (value) => setAttributes(await officeBridge.items.addAttribute({ kind: "category", value }))}
                  required={false}
                  searchable
                  emptyLabel="No category"
                />
                <Field label="Item" id="transfer-item" required>
                  <SearchableItemSelect
                    id="transfer-item"
                    value={itemCode}
                    onChange={setItemCode}
                    items={items}
                    placeholder="Select an item"
                    emptyHint="Add the product first on the Chart of Items page, then return here."
                  />
                </Field>
              </div>
              <div className="grid gap-2">
                <PersistentSelectField
                  label="From location"
                  id="transfer-from"
                  value={fromLocation}
                  onChange={(value) => {
                    setFromLocation(value);
                    if (toLocation === value) setToLocation("");
                  }}
                  searchable
                  emptyHint={onCreateLocation ? "Add a location to continue." : "Ask an administrator with Locations access to create a location."}
                  options={locations}
                  onAdd={onCreateLocation}
                  onDeleteOption={onDeleteLocation}
                  onRenameOption={onRenameLocation}
                  addDescription="Save this location for future stock records and challans."
                />
                <p className="text-sm text-muted-foreground">
                  Available at source: <strong className="text-foreground tabular-nums">{available === null ? "Select item and location" : formatQuantity(available)}</strong>
                </p>
              </div>
              <div className="grid gap-2">
                <PersistentSelectField
                  label="To location"
                  id="transfer-to"
                  value={toLocation}
                  onChange={setToLocation}
                  searchable
                  emptyHint={locations.length < 2 ? "Add a second location to transfer stock." : "Choose a different destination location."}
                  options={locations.filter((place) => place !== fromLocation)}
                  onAdd={onCreateLocation}
                  onDeleteOption={onDeleteLocation}
                  onRenameOption={onRenameLocation}
                  addDescription="Save this location for future stock records and challans."
                />
                <p className="text-sm text-muted-foreground">
                  Available at destination: <strong className="text-foreground tabular-nums">{destinationLoading ? "Loading…" : destinationAvailable === null ? "Select item and destination" : formatQuantity(destinationAvailable)}</strong>
                </p>
              </div>
              <Field label="Quantity" id="transfer-quantity" className="sm:col-span-2">
                <Input
                  id="transfer-quantity"
                  type="number"
                  min="0.000001"
                  step="any"
                  required
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                />
              </Field>
            </FieldGroup>
            <DialogFooter className="mt-0 flex-row justify-end border-t px-6 py-5 pb-6">
              <Button
                type="button"
                variant="outline"
                onClick={() => { setEditorOpen(false); setEditingTransferId(null); }}
              >
                Cancel
              </Button>
              <Button
                data-operator-save
                title="Transfer stock (Ctrl+S)"
                type="submit"
                disabled={
                  saving ||
                  !itemCode ||
                  !fromLocation ||
                  !toLocation ||
                  fromLocation === toLocation ||
                  !quantity
                }
              >
                {saving ? "Saving…" : editingTransferId ? "Save changes" : "Transfer stock"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
