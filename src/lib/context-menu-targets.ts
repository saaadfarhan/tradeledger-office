import { toast } from "sonner";
import type {
  ContextMenuAction,
  ContextMenuDefinition,
} from "@/components/context/CursorContextMenu";
import { copyText } from "@/lib/clipboard";
import type { ThemeMode } from "@/lib/theme";

export type TextMenuCommand =
  | "undo"
  | "redo"
  | "cut"
  | "copy"
  | "paste"
  | "selectAll";

export function truncateLabel(text: string, max = 44) {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= max) return normalized;
  return `${normalized.slice(0, Math.max(1, max - 1))}…`;
}

export function serializeRowsToTsv(headers: string[], rows: string[][]) {
  const clean = (cell: string) => cell.replace(/[\t\r\n]+/g, " ").trim();
  const lines: string[] = [];
  if (headers.length) {
    lines.push(headers.map(clean).join("\t"));
  }
  for (const row of rows) {
    lines.push(row.map(clean).join("\t"));
  }
  return lines.join("\n");
}

function copyAndNotify(value: string, what: string) {
  if (!value) return;
  void copyText(value).then((ok) => {
    if (ok) toast.success(`Copied ${what}`);
    else toast.error("Could not copy to clipboard");
  });
}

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
  return truncateLabel(label, 52);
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
      return (
        label.toLowerCase().startsWith(`${verb.toLowerCase()} `) ||
        label.toLowerCase() === verb.toLowerCase()
      );
    }) ?? null
  );
}

function findTableWrapper(element: Element | null): HTMLElement | null {
  const container = element?.closest('[data-slot="table-container"]');
  if (!container) return null;
  return container.parentElement;
}

function findTableFilterInput(wrapper: HTMLElement | null) {
  return (
    wrapper?.querySelector<HTMLInputElement>("input[data-operator-search]") ??
    null
  );
}

function findTableControlButton(wrapper: HTMLElement | null, ariaLabel: string) {
  return (
    wrapper?.querySelector<HTMLButtonElement>(
      `button[aria-label="${ariaLabel}"]`,
    ) ?? null
  );
}

function extractVisibleTableTsv(table: HTMLTableElement) {
  const headCells = Array.from(
    table.querySelectorAll("thead tr:first-child th"),
  );
  const skipIndices = new Set<number>();
  const headers: string[] = [];

  headCells.forEach((th, index) => {
    const text = (th.textContent ?? "").replace(/\s+/g, " ").trim();
    const hasCheckbox = Boolean(th.querySelector('[data-slot="checkbox"], input[type="checkbox"]'));
    if ((hasCheckbox && !text) || /^actions?$|^controls?$/i.test(text)) {
      skipIndices.add(index);
      return;
    }
    headers.push(text);
  });

  const bodyRows = Array.from(table.querySelectorAll("tbody tr, tfoot tr"))
    .filter((tr) => {
      const cells = tr.querySelectorAll("td");
      if (cells.length === 1 && cells[0]?.hasAttribute("colspan")) {
        return false;
      }
      return cells.length > 0;
    })
    .map((tr) => {
      const cells = Array.from(tr.querySelectorAll("td"));
      return cells
        .filter((_, index) => !skipIndices.has(index))
        .map((td) => (td.innerText ?? "").replace(/\s+/g, " ").trim());
    });

  if (!headers.length && !bodyRows.length) return "";
  return serializeRowsToTsv(headers, bodyRows);
}

function buildTableUtilityActions(
  wrapper: HTMLElement | null,
  table: HTMLTableElement | null,
): ContextMenuAction[] {
  const actions: ContextMenuAction[] = [];
  const filterInput = findTableFilterInput(wrapper);
  const resetSortBtn = findTableControlButton(wrapper, "Reset sort to default");
  const prevPageBtn = findTableControlButton(wrapper, "Previous table page");
  const nextPageBtn = findTableControlButton(wrapper, "Next table page");
  const tsv = table ? extractVisibleTableTsv(table) : "";

  if (filterInput) {
    actions.push({
      id: "table-focus-filter",
      label: "Focus table filter",
      icon: "search",
      shortcut: "Ctrl+F",
      onSelect: () => {
        filterInput.focus();
        filterInput.select();
      },
    });
    if (filterInput.value) {
      actions.push({
        id: "table-clear-filter",
        label: "Clear table filter",
        icon: "cancel",
        onSelect: () => clearEditableValue(filterInput),
      });
    }
  }

  if (tsv) {
    actions.push({
      id: "table-copy-tsv",
      label: "Copy visible table (TSV)",
      icon: "copy",
      separatorBefore: actions.length > 0,
      onSelect: () => copyAndNotify(tsv, "table as TSV"),
    });
  }

  if (resetSortBtn) {
    actions.push({
      id: "table-reset-sort",
      label: "Reset sort to default",
      icon: "refresh",
      disabled: resetSortBtn.disabled,
      separatorBefore: actions.length > 0,
      onSelect: () => resetSortBtn.click(),
    });
  }

  if (prevPageBtn || nextPageBtn) {
    if (prevPageBtn) {
      actions.push({
        id: "table-prev-page",
        label: "Previous page",
        icon: "chevronLeft",
        disabled: prevPageBtn.disabled,
        separatorBefore: actions.length > 0,
        onSelect: () => prevPageBtn.click(),
      });
    }
    if (nextPageBtn) {
      actions.push({
        id: "table-next-page",
        label: "Next page",
        icon: "chevronRight",
        disabled: nextPageBtn.disabled,
        onSelect: () => nextPageBtn.click(),
      });
    }
  }

  return actions;
}

/**
 * Builds the conventional list-item menu for a record row: open/edit/print,
 * selection, clipboard, table utilities submenu, then destructive delete last.
 */
export function buildRecordRowMenu(
  row: HTMLTableRowElement,
  cell: Element | null,
): ContextMenuDefinition | null {
  const checkbox = row.querySelector<HTMLElement>('[data-slot="checkbox"]');
  const openButton =
    findRowActionButton(row, "open") ?? findRowActionButton(row, "view");
  const editButton = findRowActionButton(row, "edit");
  const printButton = findRowActionButton(row, "print");
  const deleteButton =
    findRowActionButton(row, "delete") ?? findRowActionButton(row, "remove");
  const cells = rowTextCells(row);
  const clickableRow = row.classList.contains("cursor-pointer") && !checkbox;

  if (
    !checkbox &&
    !openButton &&
    !editButton &&
    !printButton &&
    !deleteButton &&
    !clickableRow &&
    !cells.length
  ) {
    return null;
  }

  const selected = checkbox?.getAttribute("aria-checked") === "true";
  const actions: ContextMenuAction[] = [];

  if (openButton || clickableRow) {
    actions.push({
      id: "open",
      label: "Open",
      icon: "view",
      onSelect: () => (openButton ? openButton.click() : row.click()),
    });
  }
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
  if (checkbox) {
    actions.push({
      id: selected ? "deselect" : "select",
      label: selected ? "Deselect row" : "Select row",
      icon: selected ? "checkboxChecked" : "checkboxUnchecked",
      checked: selected,
      separatorBefore: actions.length > 0,
      onSelect: () => checkbox.click(),
    });
  }

  if (inspectedCell) {
    actions.push({
      id: "copy-cell",
      label: `Copy “${truncateLabel(inspectedCell, 24)}”`,
      icon: "copy",
      separatorBefore: actions.length > 0 && !checkbox,
      onSelect: () => copyAndNotify(inspectedCell, "cell"),
    });
  }
  if (cells.length) {
    actions.push({
      id: "copy-row",
      label: "Copy row",
      icon: "table",
      onSelect: () => copyAndNotify(cells.join("\t"), "row"),
    });
  }

  const table = row.closest("table");
  const tableUtilities = buildTableUtilityActions(findTableWrapper(row), table);
  if (tableUtilities.length) {
    actions.push({
      id: "table-submenu",
      label: "Table",
      icon: "table",
      separatorBefore: true,
      children: tableUtilities,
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
  return {
    label: rowLabel(row),
    headerIcon: "table",
    actions,
  };
}

export function buildTableHeadMenu(
  th: HTMLTableCellElement,
): ContextMenuDefinition {
  const headerText = (th.textContent ?? "").replace(/\s+/g, " ").trim() || "Column";
  const ariaSort = th.getAttribute("aria-sort");
  const sortable = ariaSort !== null;
  const table = th.closest("table");
  const wrapper = findTableWrapper(th);
  const resetSortBtn = findTableControlButton(wrapper, "Reset sort to default");

  const headerRow = th.parentElement;
  const columnIndex = headerRow
    ? Array.from(headerRow.children).indexOf(th)
    : -1;
  const columnValues =
    table && columnIndex >= 0
      ? Array.from(table.querySelectorAll("tbody tr"))
          .filter((tr) => {
            const cells = tr.querySelectorAll("td");
            return !(cells.length === 1 && cells[0]?.hasAttribute("colspan"));
          })
          .map((tr) => cellText(tr.querySelectorAll("td").item(columnIndex)))
          .filter(Boolean)
      : [];

  const actions: ContextMenuAction[] = [];

  if (sortable) {
    actions.push(
      {
        id: "sort-asc",
        label: "Sort ascending",
        icon: "arrowUp",
        checked: ariaSort === "ascending",
        onSelect: () => {
          if (ariaSort !== "ascending") th.click();
        },
      },
      {
        id: "sort-desc",
        label: "Sort descending",
        icon: "arrowDown",
        checked: ariaSort === "descending",
        onSelect: () => {
          if (ariaSort === "ascending") {
            th.click();
          } else if (ariaSort !== "descending") {
            th.click();
            requestAnimationFrame(() => th.click());
          }
        },
      },
    );
    if (resetSortBtn) {
      actions.push({
        id: "reset-sort",
        label: "Reset sort to default",
        icon: "refresh",
        disabled: resetSortBtn.disabled,
        separatorBefore: true,
        onSelect: () => resetSortBtn.click(),
      });
    }
  }

  if (columnValues.length) {
    actions.push({
      id: "copy-column",
      label: `Copy column values (${columnValues.length})`,
      icon: "copy",
      separatorBefore: actions.length > 0,
      onSelect: () =>
        copyAndNotify(columnValues.join("\n"), `${headerText} values`),
    });
  }

  actions.push({
    id: "copy-header",
    label: "Copy column header",
    icon: "copy",
    separatorBefore: actions.length > 0 && !columnValues.length,
    onSelect: () => copyAndNotify(headerText, "column header"),
  });

  return {
    label: headerText,
    headerIcon: "sort",
    subtitle: "Column",
    actions,
  };
}

export function buildTableSummaryMenu(
  row: HTMLTableRowElement,
  cell: Element | null,
): ContextMenuDefinition | null {
  const cells = rowTextCells(row);
  const inspectedCell = cellText(cell);
  const table = row.closest("table");
  const tsv = table ? extractVisibleTableTsv(table) : "";
  const actions: ContextMenuAction[] = [];

  if (inspectedCell) {
    actions.push({
      id: "copy-summary-cell",
      label: `Copy “${truncateLabel(inspectedCell, 24)}”`,
      icon: "copy",
      onSelect: () => copyAndNotify(inspectedCell, "summary value"),
    });
  }
  if (cells.length) {
    actions.push({
      id: "copy-summary-row",
      label: "Copy summary row",
      icon: "table",
      onSelect: () => copyAndNotify(cells.join("\t"), "summary row"),
    });
  }
  if (tsv) {
    actions.push({
      id: "copy-full-table",
      label: "Copy visible table (TSV)",
      icon: "copy",
      separatorBefore: actions.length > 0,
      onSelect: () => copyAndNotify(tsv, "table as TSV"),
    });
  }

  if (!actions.length) return null;
  return {
    label: "Summary",
    headerIcon: "calculator",
    actions,
  };
}

export function buildTableContainerMenu(
  container: HTMLElement,
): ContextMenuDefinition | null {
  const table = container.querySelector("table");
  const wrapper = container.parentElement;
  const actions = buildTableUtilityActions(wrapper, table);
  if (!actions.length) return null;
  return {
    label: "Table",
    headerIcon: "table",
    actions,
  };
}

function clearEditableValue(element: HTMLElement) {
  element.focus();
  if (element instanceof HTMLInputElement) {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(element, "");
    element.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  if (element instanceof HTMLTextAreaElement) {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set;
    setter?.call(element, "");
    element.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  if (element.isContentEditable) {
    element.textContent = "";
    element.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

function editableValue(element: HTMLElement) {
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement
  ) {
    return element.value;
  }
  return element.textContent ?? "";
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
): ContextMenuDefinition {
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
  const currentValue = editableValue(element);
  const hasValue = currentValue.length > 0;
  const fieldName =
    element.getAttribute("aria-label")?.trim() ||
    element.getAttribute("placeholder")?.trim() ||
    "";

  const run = (command: TextMenuCommand) => {
    element.focus();
    runCommand(command);
  };

  return {
    label: fieldName ? truncateLabel(fieldName, 26) : "Text",
    headerIcon: "edit",
    subtitle: readOnly ? "Read-only" : undefined,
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
        disabled: disabled || !hasValue,
        onSelect: () => run("selectAll"),
      },
      {
        id: "clear",
        label: "Clear",
        icon: "cancel",
        disabled: disabled || readOnly || !hasValue,
        onSelect: () => clearEditableValue(element),
      },
    ],
  };
}

export function buildSelectionMenu(
  text: string,
  handlers: {
    onSearch: (query: string) => void;
    onSelectAll: () => void;
  },
): ContextMenuDefinition {
  const clean = text.replace(/\s+/g, " ").trim();
  return {
    label: "Selection",
    headerIcon: "selectAll",
    actions: [
      {
        id: "copy-selection",
        label: "Copy",
        icon: "copy",
        shortcut: "Ctrl+C",
        onSelect: () => copyAndNotify(text, "selection"),
      },
      {
        id: "search-selection",
        label: `Search “${truncateLabel(clean, 24)}”`,
        icon: "search",
        onSelect: () => handlers.onSearch(clean),
      },
      {
        id: "select-all-doc",
        label: "Select all",
        icon: "selectAll",
        shortcut: "Ctrl+A",
        separatorBefore: true,
        onSelect: handlers.onSelectAll,
      },
    ],
  };
}

export function buildLinkMenu(link: HTMLAnchorElement): ContextMenuDefinition {
  const text = (link.textContent ?? "").replace(/\s+/g, " ").trim();
  const href = link.href;
  const actions: ContextMenuAction[] = [
    {
      id: "open-link",
      label: "Open link",
      icon: "arrowRight",
      onSelect: () => link.click(),
    },
    {
      id: "copy-link-href",
      label: "Copy link address",
      icon: "copy",
      separatorBefore: true,
      onSelect: () => copyAndNotify(href, "link address"),
    },
  ];
  if (text) {
    actions.push({
      id: "copy-link-text",
      label: "Copy link text",
      icon: "copy",
      onSelect: () => copyAndNotify(text, "link text"),
    });
  }
  return {
    label: truncateLabel(text || href, 32),
    headerIcon: "share",
    subtitle: "Link",
    actions,
  };
}

export function buildBadgeMenu(
  badge: HTMLElement,
  onSearch: (query: string) => void,
): ContextMenuDefinition | null {
  const text = (badge.innerText ?? "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  return {
    label: truncateLabel(text, 28),
    headerIcon: "info",
    subtitle: "Badge",
    actions: [
      {
        id: "copy-badge",
        label: `Copy “${truncateLabel(text, 24)}”`,
        icon: "copy",
        onSelect: () => copyAndNotify(text, "text"),
      },
      {
        id: "search-badge",
        label: "Search in Global Search",
        icon: "search",
        onSelect: () => onSearch(text),
      },
    ],
  };
}

export function buildCardMenu(
  card: HTMLElement,
  handlers: {
    busy: boolean;
    onRefresh: () => void;
    onHome: () => void;
    isHome: boolean;
  },
): ContextMenuDefinition {
  const titleEl = card.querySelector<HTMLElement>('[data-slot="card-title"]');
  const title = (titleEl?.innerText ?? "").replace(/\s+/g, " ").trim();
  const summaryText = (card.innerText ?? "").replace(/\n{3,}/g, "\n\n").trim();

  const actions: ContextMenuAction[] = [];
  if (summaryText) {
    actions.push({
      id: "copy-card",
      label: "Copy card content",
      icon: "copy",
      onSelect: () => copyAndNotify(summaryText, "card content"),
    });
  }
  actions.push({
    id: "card-refresh",
    label: "Refresh data",
    icon: "refresh",
    shortcut: "F5",
    separatorBefore: actions.length > 0,
    disabled: handlers.busy,
    onSelect: handlers.onRefresh,
  });
  if (!handlers.isHome) {
    actions.push({
      id: "card-home",
      label: "Go to Home",
      icon: "home",
      shortcut: "Alt+Home",
      onSelect: handlers.onHome,
    });
  }

  return {
    label: title ? truncateLabel(title, 30) : "Card",
    headerIcon: "grid",
    actions,
  };
}

export function buildPageHeaderMenu(
  header: HTMLElement,
  handlers: {
    pageTitle: string;
    busy: boolean;
    canGoBack: boolean;
    canGoForward: boolean;
    onRefresh: () => void;
    onBack: () => void;
    onForward: () => void;
  },
): ContextMenuDefinition {
  const heading =
    header.querySelector<HTMLElement>("h1")?.innerText?.trim() ||
    handlers.pageTitle;
  const printButton = Array.from(
    document.querySelectorAll<HTMLButtonElement>("main button"),
  ).find(
    (btn) =>
      !btn.disabled &&
      /\bprint\b/i.test(
        `${btn.textContent ?? ""} ${btn.getAttribute("aria-label") ?? ""}`,
      ),
  );

  const actions: ContextMenuAction[] = [
    {
      id: "header-refresh",
      label: "Refresh data",
      icon: "refresh",
      shortcut: "F5",
      disabled: handlers.busy,
      onSelect: handlers.onRefresh,
    },
  ];
  if (printButton) {
    actions.push({
      id: "header-print",
      label: "Print",
      icon: "print",
      onSelect: () => printButton.click(),
    });
  }
  actions.push(
    {
      id: "header-copy-title",
      label: "Copy page title",
      icon: "copy",
      separatorBefore: true,
      onSelect: () => copyAndNotify(heading, "page title"),
    },
    {
      id: "header-back",
      label: "Back",
      icon: "arrowLeft",
      shortcut: "Alt+←",
      separatorBefore: true,
      disabled: !handlers.canGoBack,
      onSelect: handlers.onBack,
    },
    {
      id: "header-forward",
      label: "Forward",
      icon: "arrowRight",
      shortcut: "Alt+→",
      disabled: !handlers.canGoForward,
      onSelect: handlers.onForward,
    },
  );

  return {
    label: truncateLabel(heading, 30),
    headerIcon: "page",
    actions,
  };
}

export function buildDialogMenu(dialog: HTMLElement): ContextMenuDefinition {
  const titleEl = dialog.querySelector<HTMLElement>(
    '[data-slot="dialog-title"], [data-slot="sheet-title"], [data-slot="alert-dialog-title"], h2',
  );
  const title = (titleEl?.innerText ?? "").replace(/\s+/g, " ").trim() || "Dialog";
  const closeBtn = dialog.querySelector<HTMLButtonElement>(
    '[data-slot="dialog-close"], [data-slot="sheet-close"], button[aria-label="Close"]',
  );

  const actions: ContextMenuAction[] = [
    {
      id: "dialog-copy-title",
      label: "Copy title",
      icon: "copy",
      onSelect: () => copyAndNotify(title, "title"),
    },
    {
      id: "dialog-close",
      label: "Close",
      icon: "cancel",
      shortcut: "Esc",
      separatorBefore: true,
      onSelect: () => {
        if (closeBtn) {
          closeBtn.click();
        } else {
          document.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
          );
        }
      },
    },
  ];

  return {
    label: truncateLabel(title, 30),
    headerIcon: "page",
    actions,
  };
}

export function buildChromeMenu(handlers: {
  sidebarPinned: boolean;
  onToggleSidebar: () => void;
  themeMode: ThemeMode;
  onThemeChange: (mode: ThemeMode) => void;
  busy: boolean;
  onRefresh: () => void;
  onReload: () => void;
  onKeybindings: () => void;
  onSettings?: () => void;
}): ContextMenuDefinition {
  const actions: ContextMenuAction[] = [
    {
      id: "chrome-toggle-pane",
      label: "Pin navigation pane",
      icon: handlers.sidebarPinned ? "paneClose" : "paneDockLeft",
      checked: handlers.sidebarPinned,
      onSelect: handlers.onToggleSidebar,
    },
    {
      id: "chrome-theme",
      label: "Theme",
      icon: handlers.themeMode === "dark" ? "moon" : "sun",
      children: [
        {
          id: "theme-light",
          label: "Light",
          icon: "sun",
          checked: handlers.themeMode === "light",
          onSelect: () => handlers.onThemeChange("light"),
        },
        {
          id: "theme-dark",
          label: "Dark",
          icon: "moon",
          checked: handlers.themeMode === "dark",
          onSelect: () => handlers.onThemeChange("dark"),
        },
        {
          id: "theme-system",
          label: "System",
          icon: "desktop",
          checked: handlers.themeMode === "system",
          onSelect: () => handlers.onThemeChange("system"),
        },
      ],
    },
    {
      id: "chrome-refresh",
      label: "Refresh data",
      icon: "refresh",
      shortcut: "F5",
      separatorBefore: true,
      disabled: handlers.busy,
      onSelect: handlers.onRefresh,
    },
    {
      id: "chrome-reload",
      label: "Reload application",
      icon: "refresh",
      shortcut: "Ctrl+R",
      onSelect: handlers.onReload,
    },
    {
      id: "chrome-keybindings",
      label: "Keybindings",
      icon: "keyboard",
      shortcut: "F1",
      separatorBefore: true,
      onSelect: handlers.onKeybindings,
    },
  ];

  if (handlers.onSettings) {
    actions.push({
      id: "chrome-settings",
      label: "Settings",
      icon: "settings",
      onSelect: handlers.onSettings,
    });
  }

  return {
    label: "Workspace",
    headerIcon: "desktop",
    actions,
  };
}
