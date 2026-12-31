import { officeBridge } from "@/api/officeBridge";
import { useCallback, useEffect, useState } from "react";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import {
  BulkDeleteDialog,
  TableSelectionToolbar,
  toggleRowSelectionFromClick,
  useRowSelection,
  useTableActionShortcuts,
} from "@/components/tables/RowSelection";
import type { ItemCategory } from "@/types";
import { PageHeader } from "@/components/layout/PageHeader";

export function CategoriesPage() {
  const [categories, setCategories] = useState<ItemCategory[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ItemCategory | null>(null);
  const [value, setValue] = useState("");
  const [deleting, setDeleting] = useState<string[]>([]);
  const refresh = useCallback(
    async () => setCategories(await officeBridge.items.categories()),
    [],
  );
  const { selectedIds, setSelectedIds, toggle, toggleAll } = useRowSelection(
    categories.map((category) => category.name),
  );
  useTableActionShortcuts(
    selectedIds,
    (name) => {
      const category = categories.find((entry) => entry.name === name);
      if (category) edit(category);
    },
    setDeleting,
  );
  useEffect(() => {
    void refresh().catch((error) =>
      toast.error(
        error instanceof Error ? error.message : "Could not load categories",
      ),
    );
  }, [refresh]);
  function edit(category?: ItemCategory) {
    setEditing(category ?? null);
    setValue(category?.name ?? "");
    setOpen(true);
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    try {
      await officeBridge.items.saveCategory({
        name: value,
        description: editing?.description ?? "",
        ...(editing ? { originalName: editing.name } : {}),
      });
      await refresh();
      setOpen(false);
      toast.success(editing ? "Category updated" : "Category added");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not save category",
      );
    }
  }
  return (
    <section className="flex flex-col gap-5">
      <PageHeader
        title="Categories"
        description="Manage the categories available from the Chart of Items page."
      />
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Item categories</CardTitle>
            <CardDescription>
              These saved categories appear in the item category selector.
            </CardDescription>
          </div>
          <Button
            data-operator-new
            title="Add category (Ctrl+N)"
            onClick={() => edit()}
          >
            <Mdl2Icon name="add" data-icon="inline-start" />
            Add category
          </Button>
        </CardHeader>
        <CardContent className="grid gap-3">
          <TableSelectionToolbar
            count={selectedIds.length}
            onDelete={() => setDeleting(selectedIds)}
            onClear={() => setSelectedIds([])}
          />
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox
                      aria-label="Select all categories"
                      checked={
                        categories.length > 0 &&
                        selectedIds.length === categories.length
                      }
                      indeterminate={
                        selectedIds.length > 0 &&
                        selectedIds.length < categories.length
                      }
                      onCheckedChange={(checked) => toggleAll(checked === true)}
                    />
                  </TableHead>
                  <TableHead className="w-20">ID</TableHead>
                  <TableHead>Category name</TableHead>
                  <TableHead className="w-28 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {categories.map((category) => (
                  <TableRow
                    key={category.id}
                    onClick={(event) => toggleRowSelectionFromClick(event, () => toggle(category.name))}
                    className="cursor-pointer"
                    data-state={
                      selectedIds.includes(category.name)
                        ? "selected"
                        : undefined
                    }
                  >
                    <TableCell>
                      <Checkbox
                        aria-label={`Select ${category.name}`}
                        checked={selectedIds.includes(category.name)}
                        onCheckedChange={() => toggle(category.name)}
                      />
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {category.id}
                    </TableCell>
                    <TableCell className="font-medium">
                      {category.name}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Edit ${category.name}`}
                          onClick={() => edit(category)}
                        >
                          <Mdl2Icon name="edit" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Delete ${category.name}`}
                          onClick={() => setDeleting([category.name])}
                        >
                          <Mdl2Icon name="delete" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {!categories.length && (
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      className="h-24 text-center text-muted-foreground"
                    >
                      No categories saved yet.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[min(92vw,32rem)] overflow-hidden p-0">
          <DialogHeader className="border-b">
            <DialogTitle>
              {editing ? "Edit category" : "Add category"}
            </DialogTitle>
            <DialogDescription>
              Save a category name for item records.
            </DialogDescription>
          </DialogHeader>
          <form className="grid gap-4 p-5" onSubmit={(event) => void save(event)}>
            <label className="grid gap-2 text-sm font-medium">
              Category name
              <Input
                autoFocus
                required
                maxLength={100}
                value={value}
                onChange={(event) => setValue(event.target.value)}
              />
            </label>
            <DialogFooter className="mx-0 mb-0 rounded-b-[2px] border-t px-4 py-3">
              {" "}
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
              >
                Cancel
              </Button>
              <Button
                data-operator-save
                title="Save category (Ctrl+S)"
                type="submit"
              >
                Save category
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <BulkDeleteDialog
        ids={deleting}
        label="category"
        pluralLabel="categories"
        onOpenChange={(next) => {
          if (!next) setDeleting([]);
        }}
        onDelete={async (name) => {
          await officeBridge.items.deleteCategory(name);
          await refresh();
        }}
        onDeleted={(deleted) =>
          setSelectedIds((current) =>
            current.filter((name) => !deleted.includes(name)),
          )
        }
      />
    </section>
  );
}
