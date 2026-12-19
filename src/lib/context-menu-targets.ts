import type { ContextMenuAction } from "@/components/context/CursorContextMenu";
import { copyText } from "@/lib/clipboard";

export type TextMenuCommand =
  | "undo"
  | "redo"
  | "cut"
  | "copy"
  | "paste"
  | "selectAll";

function cellText(cell: Element | null) {
  if (!cell) return "";
  return (cell as HTMLElement).innerText.replace(/\s+/g, " ").trim();
}

function rowTextCells(row: HTMLTableRowElement) {
  return Array.from(row.querySelectorAll("td"))
    .map((cell) => (cell.innerText ?? "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function rowLabel(row: HTMLTableRowElement) {
  const explicit = row.dataset.rowLabel?.trim();
  if (explicit) return explicit;
  const cells = rowTextCells(row);
  const label = cells.slice(0, 2).join(" · ");
  if (!label) return "Row";
  return label.length > 52 ? `${label.slice(0, 51)}…` : label;
}

function findRowActionButton(row: HTMLTableRowElement, verb: string) {
  const explicit = row.querySelector<HTMLButtonElement>(
    `[data-row-action="${verb.toLowerCase()}"]`,
  );
  const candidates = explicit
    ? [explicit]
    : Array.from(row.querySelectorAll<HTMLButtonElement>("button"));
  return (
    candidates.find((button) => {
      if (
        button.disabled ||
        button.getAttribute("aria-disabled") === "true"
      ) {
        return false;
      }
      const label = (
        button.getAttribute("aria-label") ??
        button.getAttribute("title") ??
        ""
      ).trim();
      return label.toLowerCase().startsWith(`${verb.toLowerCase()} `) ||
        label.toLowerCase() === verb.toLowerCase();
    }) ?? null
  );
}

/**
 * Builds the conventional list-item menu for a record row: edit, print,
 * selection, clipboard, then the destructive delete action last.
 *
 * The actions are delegated to the row's own controls so every table in the
 * app gets the same menu without each page re-declaring its commands.
 */
export function buildRecordRowMenu(
  row: HTMLTableRowElement,
  cell: Element | null,
): { label: string; actions: ContextMenuAction[] } | null {
  const checkbox = row.querySelector<HTMLElement>('[data-slot="checkbox"]');
  const editButton = findRowActionButton(row, "edit");
  const printButton = findRowActionButton(row, "print");
  const deleteButton =
    findRowActionButton(row, "delete") ?? findRowActionButton(row, "remove");
  const cells = rowTextCells(row);

  if (!checkbox && !editButton && !printButton && !deleteButton && !cells.length) {
    return null;
  }

  const selected = checkbox?.getAttribute("aria-checked") === "true";
  const actions: ContextMenuAction[] = [];

  if (editButton) {
    actions.push({
      id: "edit",
      label: "Edit",
      icon: "edit",
      onSelect: () => editButton.click(),
    });
  }
  if (printButton) {
    actions.push({
      id: "print",
      label: "Print",
      icon: "print",
      onSelect: () => printButton.click(),
    });
  }

  const inspectedCell = cellText(cell);
  if (checkbox && !selected) {
    actions.push({
      id: "select",
      label: "Select row",
      icon: "checkboxUnchecked",
      separatorBefore: actions.length > 0,
      onSelect: () => checkbox.click(),
    });
  } else if (checkbox && selected) {
    actions.push({
      id: "deselect",
      label: "Deselect row",
      icon: "checkboxChecked",
      separatorBefore: actions.length > 0,
      onSelect: () => checkbox.click(),
    });
  }

  if (inspectedCell) {
    actions.push({
      id: "copy-cell",
      label: "Copy cell",
      icon: "copy",
      onSelect: () => void copyText(inspectedCell),
    });
  }
  if (cells.length) {
    actions.push({
      id: "copy-row",
      label: "Copy row",
      icon: "table",
      onSelect: () => void copyText(cells.join("\t")),
    });
  }

  if (deleteButton) {
    actions.push({
      id: "delete",
      label: "Delete",
      icon: "delete",
      variant: "destructive",
      separatorBefore: actions.length > 0,
      onSelect: () => deleteButton.click(),
    });
  }

  if (!actions.length) return null;
  return { label: rowLabel(row), actions };
}

function selectedText(target: HTMLElement) {
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement
  ) {
    try {
      const start = target.selectionStart ?? 0;
      const end = target.selectionEnd ?? 0;
      return target.value.slice(Math.min(start, end), Math.max(start, end));
    } catch {
      return "";
    }
  }
  return window.getSelection()?.toString() ?? "";
}

/**
 * Builds the conventional editable-surface menu. Clipboard commands reuse the
 * application menu so the webview — not this menu — performs the operation on
 * whatever field currently owns focus.
 */
export function buildTextMenu(
  target: HTMLElement,
  runCommand: (command: TextMenuCommand) => void,
): { label: string; actions: ContextMenuAction[] } {
  const field = target.closest<HTMLElement>("input, textarea, [contenteditable]");
  const element = field ?? target;
  const disabled =
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLButtonElement
      ? element.disabled
      : false;
  const readOnly =
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement
      ? element.readOnly
      : element.getAttribute("contenteditable") === "false";

  const hasSelection = selectedText(element).length > 0;
  const run = (command: TextMenuCommand) => {
    element.focus();
    runCommand(command);
  };

  return {
    label: "Text",
    actions: [
      {
        id: "undo",
        label: "Undo",
        icon: "undo",
        shortcut: "Ctrl+Z",
        disabled: disabled || readOnly,
        onSelect: () => run("undo"),
      },
      {
        id: "redo",
        label: "Redo",
        icon: "redo",
        shortcut: "Ctrl+Y",
        disabled: disabled || readOnly,
        onSelect: () => run("redo"),
      },
      {
        id: "cut",
        label: "Cut",
        icon: "cut",
        shortcut: "Ctrl+X",
        separatorBefore: true,
        disabled: disabled || readOnly || !hasSelection,
        onSelect: () => run("cut"),
      },
      {
        id: "copy",
        label: "Copy",
        icon: "copy",
        shortcut: "Ctrl+C",
        disabled: disabled || !hasSelection,
        onSelect: () => run("copy"),
      },
      {
        id: "paste",
        label: "Paste",
        icon: "paste",
        shortcut: "Ctrl+V",
        disabled: disabled || readOnly,
        onSelect: () => run("paste"),
      },
      {
        id: "select-all",
        label: "Select all",
        icon: "selectAll",
        shortcut: "Ctrl+A",
        separatorBefore: true,
        disabled,
        onSelect: () => run("selectAll"),
      },
    ],
  };
}
