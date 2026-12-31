import { useEffect, useState } from "react";
import type { MouseEvent } from "react";
import { Mdl2Icon } from "@/components/ui/mdl2-icon";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmActionDialog } from "@/components/feedback/ConfirmActionDialog";

export function useRowSelection<T extends string | number>(ids: T[]) {
  const [selectedIds, setSelectedIds] = useState<T[]>([]);
  useEffect(() => {
    const available = new Set(ids);
    setSelectedIds((current) => {
      const next = current.filter((id) => available.has(id));
      return next.length === current.length ? current : next;
    });
  }, [ids]);
  const toggle = (id: T) =>
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  const toggleAll = (checked: boolean) => setSelectedIds(checked ? ids : []);
  return { selectedIds, setSelectedIds, toggle, toggleAll };
}

export function toggleRowSelectionFromClick(
  event: MouseEvent<HTMLTableRowElement>,
  toggle: () => void,
) {
  const target = event.target;
  if (
    target instanceof Element &&
    target.closest("button, [role='checkbox'], a, input, select, textarea")
  ) {
    return;
  }
  toggle();
}

export function useTableActionShortcuts<T extends string | number>(
  selectedIds: T[],
  onEdit?: (id: T) => void,
  onDelete?: (ids: T[]) => void,
) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!selectedIds.length || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest("input:not([type='checkbox']), textarea, select, [contenteditable='true'], [role='dialog']")) return;
      const key = event.key.toLowerCase();
      if (key === "e" && selectedIds.length === 1 && onEdit) {
        event.preventDefault();
        onEdit(selectedIds[0]);
      } else if (key === "d" && onDelete) {
        event.preventDefault();
        onDelete(selectedIds);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedIds, onEdit, onDelete]);
}

export function TableSelectionToolbar({
  count,
  onDelete,
  onClear,
}: {
  count: number;
  onDelete: () => void;
  onClear: () => void;
}) {
  if (!count) return null;
  return (
    <div className="flex h-10 min-w-0 items-center justify-between gap-2 rounded-md border border-primary/25 bg-accent/55 px-2.5 py-0 shadow-xs">
      <div className="flex min-w-0 items-center gap-2 whitespace-nowrap" aria-live="polite">
        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground tabular-nums">
          {count}
        </span>
        <span className="text-sm font-medium text-foreground">selected</span>
        <span className="hidden text-xs text-muted-foreground sm:inline">
          {count === 1 ? "E to edit · " : ""}D to delete
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button type="button" variant="ghost" size="xs" className="h-7 px-2 text-xs" onClick={onClear}>
          Clear
        </Button>
        <Button type="button" variant="destructive" size="xs" className="h-7 px-2.5 text-xs" onClick={onDelete}>
          <Mdl2Icon name="delete" data-icon="inline-start" />
          Delete
        </Button>
      </div>
    </div>
  );
}

export function BulkDeleteDialog<T extends string | number>({
  ids,
  label,
  pluralLabel,
  onOpenChange,
  onDelete,
  onDeleted,
}: {
  ids: T[];
  label: string;
  pluralLabel?: string;
  onOpenChange: (open: boolean) => void;
  onDelete: (id: T) => Promise<void>;
  onDeleted: (ids: T[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const preview = ids.slice(0, 5).join(", ");
  const plural = pluralLabel ?? `${label}s`;
  const confirm = async () => {
    if (busy || !ids.length) return;
    setBusy(true);
    const deleted: T[] = [];
    try {
      for (const id of ids) {
        await onDelete(id);
        deleted.push(id);
      }
      onDeleted(deleted);
      onOpenChange(false);
      toast.success(`${deleted.length} ${label}${deleted.length === 1 ? "" : "s"} deleted`);
    } catch (error) {
      onDeleted(deleted);
      toast.error(error instanceof Error
        ? `${deleted.length} deleted; ${error.message}`
        : `${deleted.length} deleted; remaining records could not be deleted`);
      if (deleted.length === ids.length) onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <ConfirmActionDialog
      open={ids.length > 0}
      onOpenChange={onOpenChange}
      title={ids.length === 1 ? `Delete ${label} ${ids[0]}?` : `Delete ${ids.length} ${plural}?`}
      description={ids.length === 1
        ? "This action cannot be undone."
        : `This permanently deletes the selected ${plural}: ${preview}${ids.length > 5 ? ` and ${ids.length - 5} more` : ""}. If a record is protected by dependencies, deletion stops and the remaining selection stays available for review.`}
      confirmLabel={busy ? "Deleting…" : `Delete ${ids.length === 1 ? label : `${ids.length} ${plural}`}`}
      onConfirm={() => void confirm()}
    />
  );
}
