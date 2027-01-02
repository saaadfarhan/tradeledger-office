import * as React from "react";
import { defaultFilter } from "cmdk";
import {
  Field as UiField,
  FieldDescription,
  FieldLabel,
} from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Mdl2Icon } from "@/components/ui/mdl2-icon";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import type { Item } from "@/types";
import { focusNextAvailableFormControlAfter, focusNextFormControl, focusNextFormControlAfterSelection } from "@/lib/form-navigation";
import { formatPakistaniNumberInput } from "@/lib/formatters";
import { ConfirmActionDialog } from "@/components/feedback/ConfirmActionDialog";
import { Checkbox } from "@/components/ui/checkbox";
import { HighlightedText } from "@/components/ui/highlighted-text";

type PakistaniNumberInputProps = Omit<
  React.ComponentProps<typeof Input>,
  "type" | "value" | "onChange"
> & {
  value: string;
  onChange: (value: string) => void;
};

export function PakistaniNumberInput({
  value,
  onChange,
  onFocus,
  onBlur,
  ...props
}: PakistaniNumberInputProps) {
  const sanitize = (draft: string) => {
    const filtered = draft.replace(/,/g, "").replace(/[^\d.-]/g, "");
    const negative = filtered.startsWith("-");
    const unsigned = filtered.replace(/-/g, "");
    const decimalIndex = unsigned.indexOf(".");
    const normalized = decimalIndex < 0
      ? unsigned
      : `${unsigned.slice(0, decimalIndex)}.${unsigned.slice(decimalIndex + 1).replace(/\./g, "")}`;
    return `${negative ? "-" : ""}${normalized}`;
  };
  return (
    <Input
      {...props}
      type="text"
      inputMode="decimal"
      value={formatPakistaniNumberInput(value)}
      onFocus={onFocus}
      onChange={(event) => {
        const input = event.currentTarget;
        const selectionStart = input.selectionStart ?? input.value.length;
        const nextValue = sanitize(input.value);
        const rawCaret = sanitize(input.value.slice(0, selectionStart)).length;
        onChange(nextValue);
        window.requestAnimationFrame(() => {
          if (document.activeElement !== input) return;
          const formatted = formatPakistaniNumberInput(nextValue);
          let formattedCaret = 0;
          let rawCharacters = 0;
          while (formattedCaret < formatted.length && rawCharacters < rawCaret) {
            if (formatted[formattedCaret] !== ",") rawCharacters += 1;
            formattedCaret += 1;
          }
          input.setSelectionRange(formattedCaret, formattedCaret);
        });
      }}
      onBlur={(event) => {
        onBlur?.(event);
      }}
    />
  );
}

export function SearchableItemSelect({
  id,
  value,
  onChange,
  items,
  placeholder = "Search catalog items",
  emptyHint,
  disabled = false,
  clearable = false,
  nextFocusId,
  showStock = false,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  items: Item[];
  placeholder?: string;
  emptyHint?: string;
  disabled?: boolean;
  clearable?: boolean;
  nextFocusId?: string;
  showStock?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const selected = items.find((item) => item.code === value);
  const hasItems = items.length > 0;
  return (
    <div className="grid gap-1.5">
      <div className="relative min-w-0">
        <Popover
          open={open}
          onOpenChange={(nextOpen) => {
            setOpen(nextOpen);
            if (nextOpen) setSearchQuery("");
          }}
        >
          <PopoverTrigger
            render={
              <Button
                id={id}
                type="button"
                variant="outline"
                role="combobox"
                aria-expanded={open}
                disabled={disabled || !hasItems}
                className="h-10 w-full justify-between px-3 text-base font-normal"
              />
            }
          >
            <span
              className={
                selected
                  ? `truncate text-left ${clearable && value ? "mr-8" : ""}`
                  : "truncate text-left text-muted-foreground"
              }
            >
              {selected
                ? selected.description
                : hasItems
                  ? placeholder
                  : "No catalog items available"}
            </span>
            <Mdl2Icon name="chevronDown" data-icon="inline-end" />
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="w-[min(28rem,calc(100vw-2rem))] p-0"
          >
            <Command>
              <CommandInput
                placeholder="Search by code, name, brand, or category…"
                value={searchQuery}
                onValueChange={setSearchQuery}
              />
              <CommandList>
                <CommandEmpty>
                  {emptyHint ?? "No matching catalog items."}
                </CommandEmpty>
                <CommandGroup>
                  {clearable && value && (
                    <CommandItem
                      value="clear selection"
                      onSelect={() => {
                        onChange("");
                        setOpen(false);
                        focusNextFormControlAfterSelection(id, nextFocusId);
                      }}
                    >
                      Clear selection
                    </CommandItem>
                  )}
                  {items.map((item) => (
                    <CommandItem
                      key={item.code}
                      value={`${item.code} ${item.description} ${showStock ? item.stockQuantity : ""}`}
                      data-active={value === item.code ? "true" : "false"}
                      className="w-full justify-between data-[active=true]:bg-accent data-[active=true]:text-accent-foreground [&>svg:last-child]:hidden"
                      onSelect={() => {
                        onChange(item.code);
                        setOpen(false);
                        focusNextFormControlAfterSelection(id, nextFocusId);
                      }}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {item.description}
                      </span>
                      {showStock && (
                        <span className="shrink-0 whitespace-nowrap text-right text-xs text-muted-foreground">
                          Stock: {item.stockQuantity}
                        </span>
                      )}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
        {clearable && value && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Clear ${placeholder.toLowerCase()}`}
            title="Clear selection"
            className="absolute top-1/2 right-8 -translate-y-1/2 text-muted-foreground"
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onChange("");
            }}
          >
            <Mdl2Icon name="cancel" />
          </Button>
        )}
      </div>
      {!hasItems && (
        <FieldDescription>
          {emptyHint ?? "Add a catalog item first, then return here."}
        </FieldDescription>
      )}
    </div>
  );
}

export function FormSelect({
  id,
  value,
  onChange,
  options,
  placeholder,
  disabled = false,
  emptyHint,
  clearable = true,
  ariaLabel,
  triggerClassName,
  emptyLabel,
  showEmptyHint = true,
  disableWhenEmpty = true,
  searchable = false,
  saveOnLast = false,
  includeEmptyOption = false,
  side,
  nextFocusId,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string; depth?: number }>;
  placeholder: string;
  disabled?: boolean;
  emptyHint?: string;
  clearable?: boolean;
  ariaLabel?: string;
  triggerClassName?: string;
  emptyLabel?: string;
  showEmptyHint?: boolean;
  disableWhenEmpty?: boolean;
  searchable?: boolean;
  saveOnLast?: boolean;
  includeEmptyOption?: boolean;
  side?: "top" | "bottom" | "left" | "right";
  nextFocusId?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const selectableOptions = options.filter(
    (option) => includeEmptyOption || option.value !== "",
  );
  const hasChoices = selectableOptions.length > 0;
  const shouldSearch = searchable || selectableOptions.length >= 8;
  const isDisabled = disabled || (disableWhenEmpty && !hasChoices);
  const hasClearOption = clearable && Boolean(value) && !isDisabled;
  let clearValue = "__clear_selection__";
  while (selectableOptions.some((option) => option.value === clearValue))
    clearValue += "_";
  const selectItems = hasClearOption
    ? [{ value: clearValue, label: "Clear selection" }, ...selectableOptions]
    : selectableOptions;
  const selectedOption = selectableOptions.find(
    (option) => option.value === value,
  );
  const searchLabel = placeholder.replace(/^select /i, "").toLowerCase();
  const matchingOptionCount = selectableOptions.filter((option) =>
    defaultFilter(`${option.label} ${option.value}`, searchQuery.trim()) > 0,
  ).length;
  const selectControl = shouldSearch ? (
    <Popover open={open} onOpenChange={(nextOpen) => { setOpen(nextOpen); if (nextOpen) setSearchQuery(""); }}>
      <PopoverTrigger
        render={
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-label={ariaLabel ?? placeholder}
            disabled={isDisabled}
            className={`h-10 w-full min-w-0 justify-between px-3 text-base font-normal ${triggerClassName ?? ""}`}
          />
        }
      >
        <span
          className={
            selectedOption
              ? `min-w-0 flex-1 truncate text-left ${hasClearOption ? "mr-8" : ""}`
              : "min-w-0 flex-1 truncate text-left text-muted-foreground"
          }
        >
          {selectedOption?.label ??
            (hasChoices ? placeholder : (emptyLabel ?? "No options available"))}
        </span>
        <Mdl2Icon name="chevronDown" data-icon="inline-end" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side={side}
        className={`${selectableOptions.length > 10 ? "w-[min(36rem,calc(100vw-2rem))]" : "w-[min(28rem,calc(100vw-2rem))]"} p-0`}
      >
        <Command>
          <CommandInput placeholder={`Search ${searchLabel}…`} value={searchQuery} onValueChange={setSearchQuery} />
          {selectableOptions.length > 10 && (
            <p className="px-3 py-1 text-xs text-muted-foreground" aria-live="polite">
              {searchQuery.trim()
                ? `${matchingOptionCount} of ${selectableOptions.length} options`
                : `${selectableOptions.length} options. Search by label or value.`}
            </p>
          )}
          <CommandList>
            <CommandEmpty>
              {emptyHint ?? `No matching ${searchLabel}.`}
            </CommandEmpty>
            <CommandGroup>
              {hasClearOption && (
                <CommandItem
                  value="clear selection"
                  onSelect={() => {
                    onChange("");
                    setOpen(false);
                    focusNextFormControlAfterSelection(id, nextFocusId);
                  }}
                >
                  Clear selection
                </CommandItem>
              )}
              {selectableOptions.map((option) => (
                <CommandItem
                  key={option.value}
                  value={`${option.label} ${option.value}`}
                  data-active={value === option.value ? "true" : "false"}
                  className="data-[active=true]:bg-accent data-[active=true]:text-accent-foreground"
                  onSelect={() => {
                    onChange(option.value);
                    setOpen(false);
                    focusNextFormControlAfterSelection(id, nextFocusId, saveOnLast);
                  }}
                >
                  <span
                    className="flex min-w-0 items-center gap-1.5"
                    style={option.depth ? { paddingLeft: `${option.depth * 14}px` } : undefined}
                  >
                    {option.depth ? (
                      <Mdl2Icon
                        name="cornerDownRight"
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                    ) : null}
                    <span className="truncate"><HighlightedText text={option.label} query={searchQuery} /></span>
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  ) : (
    <Select
      items={selectItems}
      value={value || null}
      onValueChange={(next) => {
        onChange(next === clearValue ? "" : (next ?? ""));
        focusNextFormControlAfterSelection(
          id,
          nextFocusId,
          saveOnLast && next !== clearValue,
        );
      }}
      disabled={isDisabled}
    >
      <SelectTrigger
        id={id}
        aria-label={ariaLabel}
        className={`${hasClearOption ? "h-10 w-full pr-3" : "h-10 w-full"} text-base ${triggerClassName ?? ""}`}
      >
        <SelectValue
          className={hasClearOption ? "mr-8" : undefined}
          placeholder={
            hasChoices ? placeholder : (emptyLabel ?? "No options available")
          }
        />
      </SelectTrigger>
      <SelectContent side={side}>
        <SelectGroup>
          {hasClearOption && (
            <SelectItem key="clear-selection" value={clearValue}>
              Clear selection
            </SelectItem>
          )}
          {selectableOptions.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              <span
                style={option.depth ? { paddingLeft: `${option.depth * 14}px` } : undefined}
              >
                {option.label}
              </span>
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
  return (
    <div className="grid min-w-0 gap-1.5">
      <div className="relative min-w-0">
        {selectControl}
        {hasClearOption && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Clear ${placeholder.toLowerCase()}`}
            title="Clear selection"
            className="absolute top-1/2 right-8 -translate-y-1/2 text-muted-foreground"
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onChange("");
            }}
          >
            <Mdl2Icon name="cancel" />
          </Button>
        )}
      </div>
      {!hasChoices && showEmptyHint && (
        <FieldDescription>
          {emptyHint ??
            "No choices have been added yet. Add one in the relevant setup page, then come back here."}
        </FieldDescription>
      )}
    </div>
  );
}

export function FormMultiSelect({
  id,
  values,
  onChange,
  options,
  placeholder,
  disabled = false,
  emptyHint,
  ariaLabel,
  triggerClassName,
  emptyLabel,
  side,
  escapeFocusId,
}: {
  id?: string;
  values: string[];
  onChange: (values: string[]) => void;
  options: Array<{ value: string; label: string; depth?: number }>;
  placeholder: string;
  disabled?: boolean;
  emptyHint?: string;
  ariaLabel?: string;
  triggerClassName?: string;
  emptyLabel?: string;
  side?: "top" | "bottom" | "left" | "right";
  escapeFocusId?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const selectedSet = React.useMemo(() => new Set(values), [values]);
  const hasChoices = options.length > 0;
  const isDisabled = disabled || !hasChoices;
  const searchLabel = placeholder.replace(/^select |^all /i, "").toLowerCase();
  const selectedOptions = options.filter((option) => selectedSet.has(option.value));
  const summaryLabel =
    selectedOptions.length === 0
      ? hasChoices
        ? placeholder
        : (emptyLabel ?? "No options available")
      : selectedOptions.length === 1
        ? selectedOptions[0].label
        : `${selectedOptions.length} selected (${selectedOptions.map((option) => option.value).join(", ")})`;

  const toggleValue = (targetValue: string) => {
    if (selectedSet.has(targetValue)) {
      onChange(values.filter((value) => value !== targetValue));
    } else {
      onChange([...values, targetValue]);
    }
  };

  const handleEscapeNavigate = (event: React.KeyboardEvent) => {
    if (event.key !== "Escape" || values.length === 0 || !escapeFocusId) return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
    setSearchQuery("");
    requestAnimationFrame(() => {
      const target = document.getElementById(escapeFocusId);
      if (target instanceof HTMLElement && target.matches(":disabled")) {
        if (focusNextAvailableFormControlAfter(target)) return;
      } else if (target instanceof HTMLElement && target.getAttribute("aria-disabled") === "true") {
        if (focusNextAvailableFormControlAfter(target)) return;
      } else if (target instanceof HTMLElement) {
        target.focus();
        return;
      }
      const current = id ? document.getElementById(id) : null;
      if (current instanceof HTMLElement) focusNextFormControl(current);
    });
  };

  const hasClearOption = values.length > 0 && !isDisabled;

  return (
    <div className="relative min-w-0">
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        setSearchQuery("");
      }}
    >
      <PopoverTrigger
        render={
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-label={ariaLabel ?? placeholder}
            disabled={isDisabled}
            onKeyDown={handleEscapeNavigate}
            className={`h-10 w-full min-w-0 justify-between px-3 text-base font-normal ${triggerClassName ?? ""}`}
          />
        }
      >
        <span
          className={
            selectedOptions.length > 0
              ? `min-w-0 flex-1 truncate text-left ${hasClearOption ? "mr-8" : ""}`
              : "min-w-0 flex-1 truncate text-left text-muted-foreground"
          }
        >
          {summaryLabel}
        </span>
        <Mdl2Icon name="chevronDown" data-icon="inline-end" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side={side}
        onKeyDownCapture={handleEscapeNavigate}
        className="w-[min(28rem,calc(100vw-2rem))] p-0"
      >
        <Command>
          <CommandInput
            placeholder={`Search ${searchLabel}…`}
            value={searchQuery}
            onValueChange={setSearchQuery}
          />
          <CommandList>
            <CommandEmpty>
              {emptyHint ?? `No matching ${searchLabel}.`}
            </CommandEmpty>
            <CommandGroup>
              <CommandItem
                value="no value"
                onSelect={() => {
                  onChange([]);
                  setOpen(false);
                  setSearchQuery("");
                }}
              >
                No value
              </CommandItem>
              {values.length > 0 && (
                <CommandItem
                  value="clear selection"
                  onSelect={() => onChange([])}
                >
                  Clear selection ({values.length})
                </CommandItem>
              )}
              {options.map((option) => {
                const checked = selectedSet.has(option.value);
                return (
                  <CommandItem
                    key={option.value}
                    value={`${option.label} ${option.value}`}
                    onSelect={() => toggleValue(option.value)}
                  >
                    <Checkbox
                      checked={checked}
                      tabIndex={-1}
                      aria-hidden="true"
                      className="pointer-events-none mr-2"
                    />
                    <span
                      className="flex min-w-0 items-center gap-1.5"
                      style={option.depth ? { paddingLeft: `${option.depth * 14}px` } : undefined}
                    >
                      {option.depth ? (
                        <Mdl2Icon
                          name="cornerDownRight"
                          className="size-3.5 shrink-0 text-muted-foreground"
                        />
                      ) : null}
                      <span className="truncate">
                        <HighlightedText text={option.label} query={searchQuery} />
                      </span>
                    </span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
    {hasClearOption && (
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={`Clear ${placeholder.toLowerCase()}`}
        title="Clear selection"
        className="absolute top-1/2 right-8 -translate-y-1/2 text-muted-foreground"
        onPointerDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onChange([]);
        }}
      >
        <Mdl2Icon name="cancel" />
      </Button>
    )}
    </div>
  );
}

function containsRequiredControl(node: React.ReactNode): boolean {
  return React.Children.toArray(node).some((child) => {
    if (!React.isValidElement(child)) return false;
    const props = child.props as {
      required?: boolean;
      children?: React.ReactNode;
    };
    return props.required === true || containsRequiredControl(props.children);
  });
}

export function Field({
  label,
  labelSuffix,
  id,
  children,
  required = false,
  className,
}: {
  label?: React.ReactNode;
  labelSuffix?: React.ReactNode;
  id: string;
  children: React.ReactNode;
  required?: boolean;
  className?: string;
}) {
  const isRequired = required || containsRequiredControl(children);
  return (
    <UiField className={className}>
      {label !== undefined && (
        <FieldLabel
          htmlFor={id}
          className={isRequired ? "gap-0" : undefined}
        >
          {label}
          {isRequired && (
            <span aria-hidden="true" className="ml-px text-destructive">
              *
            </span>
          )}
          {labelSuffix}
        </FieldLabel>
      )}
      {children}
    </UiField>
  );
}

export function PersistentSelectField({
  label,
  id,
  value,
  onChange,
  options,
  onAdd,
  addDescription,
  showField = true,
  onDeleteOption,
  onRenameOption,
  required = true,
  emptyHint,
  triggerClassName,
  emptyLabel,
  showEmptyHint = true,
  disableWhenEmpty = true,
  searchable = false,
  showNoValueOption = false,
  openOnFocus = false,
  popoverContentClassName,
  multiple = false,
  values,
  onChangeValues,
  nextFocusId,
  saveOnLast = false,
  optionLabel,
  optionSearchText,
}: {
  label?: string;
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: string[];
  onAdd?: (value: string) => Promise<void>;
  addDescription?: string;
  showField?: boolean;
  onDeleteOption?: (value: string) => Promise<void | boolean>;
  onRenameOption?: (oldValue: string, newValue: string) => Promise<void | boolean>;
  required?: boolean;
  emptyHint?: string;
  triggerClassName?: string;
  emptyLabel?: string;
  showEmptyHint?: boolean;
  disableWhenEmpty?: boolean;
  searchable?: boolean;
  showNoValueOption?: boolean;
  openOnFocus?: boolean;
  popoverContentClassName?: string;
  multiple?: boolean;
  values?: string[];
  onChangeValues?: (values: string[]) => void;
  nextFocusId?: string;
  saveOnLast?: boolean;
  optionLabel?: (option: string) => string;
  optionSearchText?: (option: string) => string;
}) {
  const [saving, setSaving] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [draft, setDraft] = React.useState("");
  const [editingOption, setEditingOption] = React.useState("");
  const [editDraft, setEditDraft] = React.useState("");
  const [editOpen, setEditOpen] = React.useState(false);
  const [pendingDeleteOption, setPendingDeleteOption] = React.useState<string | null>(null);
  const [searchQuery, setSearchQuery] = React.useState("");
  const skipFocusOpen = React.useRef(false);
  const pendingPickerFocus = React.useRef(false);
  const pendingPickerSaveWhenNoNext = React.useRef(saveOnLast);
  const pendingDialogFocus = React.useRef(false);
  const closePicker = (focusNext = false, saveWhenNoNext = saveOnLast) => {
    if (focusNext) {
      pendingPickerFocus.current = true;
      pendingPickerSaveWhenNoNext.current = saveWhenNoNext;
    }
    skipFocusOpen.current = true;
    window.setTimeout(() => {
      skipFocusOpen.current = false;
    }, 150);
    setPickerOpen(false);
  };
  const handlePickerTriggerFocus = () => {
    if (skipFocusOpen.current) {
      skipFocusOpen.current = false;
      return;
    }
    if (openOnFocus) setPickerOpen(true);
  };
  const selectedValues = multiple ? (values ?? []) : value ? [value] : [];
  const commitOption = (option: string, toggleSelected = false) => {
    if (multiple) {
      const selected = selectedValues.findIndex(
        (value) => value.toLocaleLowerCase() === option.toLocaleLowerCase(),
      );
      if (selected >= 0) {
        if (toggleSelected)
          onChangeValues?.(selectedValues.filter((_, index) => index !== selected));
      } else onChangeValues?.([...selectedValues, option]);
    } else onChange(option);
  };
  const selectedIsSaved = options.some(
    (option) => option.toLocaleLowerCase() === value.trim().toLocaleLowerCase(),
  );
  async function saveOption(input: string, fromSearch = false) {
    const next = input.trim();
    if (!next || saving || !onAdd) return;
    const existing = options.find(
      (option) => option.trim().toLocaleLowerCase() === next.toLocaleLowerCase(),
    );
    if (existing) {
      commitOption(existing);
      if (fromSearch) {
        closePicker(true);
        setSearchQuery("");
      } else {
        pendingDialogFocus.current = true;
        setOpen(false);
      }
      return;
    }
    setSaving(true);
    try {
      await onAdd(next);
      commitOption(next);
      setDraft("");
      if (fromSearch) {
        closePicker(true);
        setSearchQuery("");
      } else {
        pendingDialogFocus.current = true;
        setOpen(false);
      }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : typeof error === "string" && error.trim()
            ? error
            : `Could not save ${label?.toLowerCase() || "option"}`,
      );
    } finally {
      setSaving(false);
    }
  }
  function addOption(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void saveOption(draft);
  }
  async function renameOption(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = editDraft.trim();
    if (!next || saving || !onRenameOption) return;
    setSaving(true);
    try {
      const renamed = await onRenameOption(editingOption, next);
      if (renamed === false) {
        setEditOpen(false);
        return;
      }
      if (multiple) {
        const renamedValues = selectedValues.map((selected) =>
          selected.toLocaleLowerCase() === editingOption.toLocaleLowerCase()
            ? next
            : selected,
        );
        onChangeValues?.([...new Set(renamedValues)]);
      } else if (
        value.toLocaleLowerCase() === editingOption.toLocaleLowerCase()
      ) {
        onChange(next);
      }
      setEditOpen(false);
      toast.success(`${label || "Option"} updated`);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : `Could not update ${label?.toLowerCase() || "option"}`,
      );
    } finally {
      setSaving(false);
    }
  }
  async function confirmDeleteOption() {
    const option = pendingDeleteOption;
    if (!option || !onDeleteOption) return;
    setPendingDeleteOption(null);
    try {
      const deleted = await onDeleteOption(option);
      if (deleted === false) return;
      if (multiple) {
        onChangeValues?.(selectedValues.filter((value) => value !== option));
      } else if (value.toLocaleLowerCase() === option.toLocaleLowerCase()) {
        onChange("");
      }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : `Could not delete ${label?.toLowerCase() || "option"}`,
      );
    }
  }
  const shouldSearch = searchable || options.length >= 8;
  const normalizedSearch = searchQuery.trim().toLocaleLowerCase();
  const hasSearchMatch = Boolean(
    normalizedSearch &&
      options.some((option) => defaultFilter(option, searchQuery.trim()) > 0),
  );
  const canAddSearchValue = Boolean(
    onAdd &&
      normalizedSearch &&
      !hasSearchMatch &&
      !options.some(
        (option) => option.trim().toLocaleLowerCase() === normalizedSearch,
      ),
  );
  const selectControl = shouldSearch ? (
    <Popover
      open={pickerOpen}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          skipFocusOpen.current = true;
          window.setTimeout(() => {
            skipFocusOpen.current = false;
          }, 150);
        }
        setPickerOpen(nextOpen);
        setSearchQuery("");
      }}
      onOpenChangeComplete={(nextOpen) => {
        if (!nextOpen && pendingPickerFocus.current) {
          pendingPickerFocus.current = false;
          focusNextFormControlAfterSelection(
            id,
            nextFocusId,
            pendingPickerSaveWhenNoNext.current,
          );
        }
      }}
    >
      <PopoverTrigger
        render={
          multiple ? (
            <div
              id={id}
              role="combobox"
              aria-expanded={pickerOpen}
              aria-haspopup="listbox"
              tabIndex={0}
              onFocus={handlePickerTriggerFocus}
              onKeyDown={(event) => {
                if (multiple && event.key === "Enter" && !pickerOpen) {
                  event.preventDefault();
                  event.stopPropagation();
                  setPickerOpen(true);
                }
              }}
              className={`flex min-h-10 h-auto w-full min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-1.5 text-base transition-colors outline-none hover:border-foreground/60 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring ${triggerClassName ?? ""}`}
            />
          ) : (
            <Button
              id={id}
              type="button"
              variant="outline"
              role="combobox"
              aria-expanded={pickerOpen}
              onFocus={handlePickerTriggerFocus}
              className={`h-10 w-full min-w-0 justify-between px-3 text-base font-normal ${triggerClassName ?? ""}`}
            />
          )
        }
      >
        <span
          className={
            multiple && selectedValues.length
              ? "flex min-w-0 flex-1 flex-wrap gap-1 text-left"
              : value
                ? "truncate text-left"
                : "truncate text-left text-muted-foreground"
          }
        >
          {multiple
            ? selectedValues.length
              ? selectedValues.map((selected) => (
                  <span key={selected} className="inline-flex max-w-full items-center gap-1 truncate rounded-md border bg-secondary py-0.5 pl-1.5 pr-1 text-xs leading-4 text-secondary-foreground">
                    {selected}
                    <button
                      type="button"
                      aria-label={`Remove ${selected} from ${label?.toLowerCase() || "selection"}`}
                      className="inline-flex size-4 shrink-0 items-center justify-center rounded-md text-secondary-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        onChangeValues?.(selectedValues.filter((value) => value !== selected));
                        window.requestAnimationFrame(() => document.getElementById(id)?.focus());
                      }}
                      onKeyDown={(event) => event.stopPropagation()}
                    >
                      <Mdl2Icon name="cancel" className="size-3" />
                    </button>
                  </span>
                ))
              : `Select ${label?.toLowerCase() || "options"}`
            : (value ? optionLabel?.(value) ?? value : `Select ${label?.toLowerCase() || "option"}`)}
        </span>
        <Mdl2Icon name="chevronDown" data-icon="inline-end" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className={`w-[min(24rem,calc(100vw-2rem))] p-0 ${popoverContentClassName ?? ""}`}
      >
        <Command>
          <CommandInput
            placeholder={`Search ${label?.toLowerCase() || "options"}…`}
            value={searchQuery}
            onValueChange={setSearchQuery}
            onKeyDown={(event) => {
              if (
                !multiple &&
                !value &&
                event.key === "Escape" &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                event.stopPropagation();
                closePicker(true, saveOnLast);
                return;
              }
              if (
                event.key === "Enter" &&
                canAddSearchValue &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                event.stopPropagation();
                void saveOption(searchQuery, true);
                return;
              }
              if (
                !multiple ||
                event.key !== "Enter" ||
                event.nativeEvent.isComposing
              )
                return;
              const activeId = event.currentTarget.getAttribute(
                "aria-activedescendant",
              );
              const activeOption = activeId
                ? document.getElementById(activeId)
                : null;
              if (activeOption?.dataset.valueSelected !== "true") return;
              event.preventDefault();
              event.stopPropagation();
              closePicker(true, false);
            }}
          />
          <CommandList>
            <CommandEmpty>
              {emptyHint ?? `No ${label?.toLowerCase() || "options"} found.`}
            </CommandEmpty>
            <CommandGroup>
              {showNoValueOption && !searchQuery.trim() && (
                <CommandItem
                  value="__no_value_entry__"
                  onSelect={() => {
                    onChange("");
                    closePicker(true, saveOnLast);
                  }}
                >
                  No value
                </CommandItem>
              )}
              {!showNoValueOption && !multiple && value && (
                <CommandItem
                  value="clear selection"
                  onSelect={() => {
                    onChange("");
                    closePicker(true, false);
                  }}
                >
                      Clear selection
                </CommandItem>
              )}
              {options.map((option, index) => {
                const isSelected = selectedValues.some((selected) => selected.toLocaleLowerCase() === option.toLocaleLowerCase());
                const previousIsSelected = multiple && index > 0 && selectedValues.some((selected) => selected.toLocaleLowerCase() === options[index - 1].toLocaleLowerCase());
                const nextIsSelected = multiple && index < options.length - 1 && selectedValues.some((selected) => selected.toLocaleLowerCase() === options[index + 1].toLocaleLowerCase());
                const selectedRounding = isSelected && multiple
                  ? `${previousIsSelected ? "rounded-t-none" : "rounded-t-[2px]"} ${nextIsSelected ? "rounded-b-none" : "rounded-b-[2px]"}`
                  : "";
                return <CommandItem
                  key={option}
                  value={optionSearchText?.(option) ?? option}
                  data-checked={!multiple && isSelected}
                  data-value-selected={multiple && isSelected ? "true" : undefined}
                  className={`${selectedRounding} ${onDeleteOption || onRenameOption ? "[&>svg:last-child]:hidden" : ""} data-[value-selected=true]:bg-accent data-[value-selected=true]:text-accent-foreground data-selected:bg-accent data-selected:text-accent-foreground`}
                  onSelect={() => {
                    commitOption(option, true);
                    if (!multiple) {
                      closePicker(true, saveOnLast);
                    }
                  }}
                >
                  <span className="min-w-0 flex-1 truncate"><HighlightedText text={optionLabel?.(option) ?? option} query={searchQuery} /></span>
                  {(onDeleteOption || onRenameOption) && (
                    <span className="ml-auto inline-flex shrink-0 items-center gap-1">
                  {onRenameOption && (
                    <button
                      type="button"
                      aria-label={`Rename ${option}`}
                      title={`Rename ${option}`}
                      className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setEditingOption(option);
                        setEditDraft(option);
                        closePicker();
                        setEditOpen(true);
                      }}
                    >
                      <Mdl2Icon name="edit" className="size-3.5" />
                    </button>
                  )}
                  {onDeleteOption && (
                    <button
                      type="button"
                      aria-label={`Delete ${option}`}
                      title={`Delete ${option} from saved ${label?.toLowerCase() || "options"}`}
                      className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setPendingDeleteOption(option);
                      }}
                    >
                      <Mdl2Icon name="delete" className="size-3.5" />
                    </button>
                  )}
                    </span>
                  )}
                </CommandItem>
              })}
            </CommandGroup>
          </CommandList>
        </Command>
        {canAddSearchValue && (
          <button
            type="button"
            disabled={saving}
            className="mx-1 mb-1 flex min-h-10 items-center gap-2 rounded-md border-t border-border px-3 text-left font-medium text-foreground hover:bg-accent hover:text-accent-foreground disabled:cursor-not-allowed disabled:opacity-50"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => void saveOption(searchQuery, true)}
          >
            <Mdl2Icon name="add" className="size-4 shrink-0" />
            <span className="min-w-0 truncate">
              Add “{searchQuery.trim()}” to list
            </span>
          </button>
        )}
      </PopoverContent>
    </Popover>
  ) : (
    <FormSelect
      id={id}
      value={value}
      onChange={onChange}
      options={options.map((option) => ({ value: option, label: option }))}
      placeholder={`Select ${label?.toLowerCase() || "option"}`}
      clearable={false}
      triggerClassName={triggerClassName}
      emptyLabel={emptyLabel}
      showEmptyHint={showEmptyHint}
      disableWhenEmpty={disableWhenEmpty}
      saveOnLast={saveOnLast}
      emptyHint={
        emptyHint ?? `Add a ${label?.toLowerCase() || "option"} to begin.`
      }
    />
  );
  const fieldContent = (
    <>
      <div className="flex min-w-0 gap-2">
        <div className="min-w-0 flex-1">{selectControl}</div>
        {onAdd && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={`Add ${label?.toLowerCase() || "option"}`}
            title={`Add ${label?.toLowerCase() || "option"}`}
            onClick={() => {
              setDraft("");
              setOpen(true);
            }}
          >
            <Mdl2Icon name="add" />
          </Button>
        )}
      </div>
      {onAdd && value && !selectedIsSaved && (
        <p className="text-xs text-muted-foreground">
          This value will be saved with the record.
        </p>
      )}
      {onAdd && (
        <Dialog
          open={open}
          onOpenChange={setOpen}
          onOpenChangeComplete={(nextOpen) => {
            if (!nextOpen && pendingDialogFocus.current) {
              pendingDialogFocus.current = false;
              focusNextFormControlAfterSelection(id, nextFocusId, saveOnLast);
            }
          }}
        >
          <DialogContent className="w-[min(26rem,calc(100vw-2rem))] p-0 sm:max-w-[26rem]">
            <form
              onSubmit={(event) => void addOption(event)}
              className="contents"
            >
              <DialogHeader className="border-b px-5 py-4">
                <DialogTitle>
                  Add {label?.toLowerCase() || "option"}
                </DialogTitle>
                <DialogDescription>
                  {addDescription ??
                    `Save a reusable ${label?.toLowerCase() || "option"} for future items.`}
                </DialogDescription>
              </DialogHeader>
              <div className="px-5 py-4">
                <Field label={label!} id={`${id}-new`} required>
                  <Input
                    id={`${id}-new`}
                    autoFocus
                    maxLength={100}
                    required
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    placeholder={`Enter ${label?.toLowerCase() || "option"}`}
                  />
                </Field>
              </div>
              <DialogFooter className="mx-0 mb-0 rounded-none px-5 py-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  data-operator-save
                  title="Save (Ctrl+S)"
                  type="submit"
                  disabled={!draft.trim() || saving}
                >
                  {saving
                    ? "Saving…"
                    : `Save ${label?.toLowerCase() || "option"}`}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
      {onRenameOption && (
        <Dialog open={editOpen} onOpenChange={setEditOpen}>
          <DialogContent className="w-[min(26rem,calc(100vw-2rem))] p-0 sm:max-w-[26rem]">
            <form onSubmit={(event) => void renameOption(event)} className="contents">
              <DialogHeader className="border-b px-5 py-4">
                <DialogTitle>Rename {label?.toLowerCase() || "option"}</DialogTitle>
                <DialogDescription>
                  Update this saved value wherever it is used.
                </DialogDescription>
              </DialogHeader>
              <div className="px-5 py-4">
                <Field label={label!} id={`${id}-rename`} required>
                  <Input
                    id={`${id}-rename`}
                    autoFocus
                    maxLength={100}
                    required
                    value={editDraft}
                    onChange={(event) => setEditDraft(event.target.value)}
                  />
                </Field>
              </div>
              <DialogFooter className="mx-0 mb-0 rounded-none px-5 py-4">
                <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={!editDraft.trim() || saving}>
                  {saving ? "Saving…" : "Save name"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
      {onDeleteOption && (
        <ConfirmActionDialog
          open={pendingDeleteOption !== null}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setPendingDeleteOption(null);
          }}
          title={`Delete “${pendingDeleteOption ?? ""}”?`}
          description={`This removes the saved ${label?.toLowerCase() || "option"} from the list.`}
          onConfirm={() => void confirmDeleteOption()}
        />
      )}
    </>
  );
  return showField ? (
    <Field label={label!} id={id} required={required} className="min-w-0">
      {fieldContent}
    </Field>
  ) : fieldContent;
}
