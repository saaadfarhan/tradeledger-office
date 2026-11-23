import * as React from "react";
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
import { ChevronDown, Plus, Trash2, X } from "lucide-react";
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
import { focusNextFormControlAfterSelection } from "@/lib/form-navigation";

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
}) {
  const [open, setOpen] = React.useState(false);
  const selected = items.find((item) => item.code === value);
  const hasItems = items.length > 0;
  return (
    <div className="grid gap-1.5">
      <div className="relative min-w-0">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger
            render={
              <Button
                id={id}
                type="button"
                variant="outline"
                role="combobox"
                aria-expanded={open}
                disabled={disabled || !hasItems}
                className="h-9 w-full justify-between px-3 font-normal"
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
                ? `${selected.code} — ${selected.description}`
                : hasItems
                  ? placeholder
                  : "No catalog items available"}
            </span>
            <ChevronDown data-icon="inline-end" />
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="w-[min(28rem,calc(100vw-2rem))] p-0"
          >
            <Command>
              <CommandInput placeholder="Search by code, name, brand, or category…" />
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
                      value={`${item.code} ${item.description}`}
                      data-active={value === item.code ? "true" : "false"}
                      className="data-[active=true]:bg-accent data-[active=true]:text-accent-foreground"
                      onSelect={() => {
                        onChange(item.code);
                        setOpen(false);
                        focusNextFormControlAfterSelection(id, nextFocusId);
                      }}
                    >
                      <span className="truncate">
                        {item.code} — {item.description}
                      </span>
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
            <X />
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
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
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
}) {
  const [open, setOpen] = React.useState(false);
  const selectableOptions = options.filter((option) => option.value !== "");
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
  const selectControl = shouldSearch ? (
    <Popover open={open} onOpenChange={setOpen}>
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
            className={`h-9 w-full min-w-0 justify-between px-3 font-normal ${triggerClassName ?? ""}`}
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
        <ChevronDown data-icon="inline-end" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[min(28rem,calc(100vw-2rem))] p-0"
      >
        <Command>
          <CommandInput placeholder={`Search ${searchLabel}…`} />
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
                    focusNextFormControlAfterSelection(id);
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
                    focusNextFormControlAfterSelection(id);
                  }}
                >
                  <span className="truncate">{option.label}</span>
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
        focusNextFormControlAfterSelection(id);
      }}
      disabled={isDisabled}
    >
      <SelectTrigger
        id={id}
        aria-label={ariaLabel}
        className={`${hasClearOption ? "h-9 w-full pr-3" : "h-9 w-full"} ${triggerClassName ?? ""}`}
      >
        <SelectValue
          className={hasClearOption ? "mr-8" : undefined}
          placeholder={
            hasChoices ? placeholder : (emptyLabel ?? "No options available")
          }
        />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {hasClearOption && (
            <SelectItem key="clear-selection" value={clearValue}>
              Clear selection
            </SelectItem>
          )}
          {selectableOptions.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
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
            <X />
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
  id,
  children,
  required = false,
  className,
}: {
  label?: string;
  id: string;
  children: React.ReactNode;
  required?: boolean;
  className?: string;
}) {
  const isRequired = required || containsRequiredControl(children);
  return (
    <UiField className={className}>
      {label !== undefined && (
        <FieldLabel htmlFor={id} className={isRequired ? "gap-0" : undefined}>
          {label}
          {isRequired && (
            <span aria-hidden="true" className="ml-px text-destructive">
              *
            </span>
          )}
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
  onDeleteOption,
  required = true,
  emptyHint,
  triggerClassName,
  emptyLabel,
  showEmptyHint = true,
  disableWhenEmpty = true,
  searchable = false,
  multiple = false,
  values,
  onChangeValues,
  nextFocusId,
}: {
  label?: string;
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: string[];
  onAdd?: (value: string) => Promise<void>;
  onDeleteOption?: (value: string) => Promise<void>;
  required?: boolean;
  emptyHint?: string;
  triggerClassName?: string;
  emptyLabel?: string;
  showEmptyHint?: boolean;
  disableWhenEmpty?: boolean;
  searchable?: boolean;
  multiple?: boolean;
  values?: string[];
  onChangeValues?: (values: string[]) => void;
  nextFocusId?: string;
}) {
  const [saving, setSaving] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [draft, setDraft] = React.useState("");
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
  async function addOption(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = draft.trim();
    if (!next || saving || !onAdd) return;
    if (
      options.some(
        (option) => option.toLocaleLowerCase() === next.toLocaleLowerCase(),
      )
    ) {
      const existing = options.find(
        (option) => option.toLocaleLowerCase() === next.toLocaleLowerCase(),
      )!;
      commitOption(existing);
      setOpen(false);
      return;
    }
    setSaving(true);
    try {
      await onAdd(next);
      commitOption(next);
      setDraft("");
      setOpen(false);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : `Could not save ${label?.toLowerCase() || "option"}`,
      );
    } finally {
      setSaving(false);
    }
  }
  const shouldSearch = searchable || options.length >= 8;
  const selectControl = shouldSearch ? (
    <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
      <PopoverTrigger
        render={
          multiple ? (
            <div
              id={id}
              role="combobox"
              aria-expanded={pickerOpen}
              aria-haspopup="listbox"
              tabIndex={0}
              className={`flex min-h-9 h-auto w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 ${triggerClassName ?? ""}`}
            />
          ) : (
            <Button
              id={id}
              type="button"
              variant="outline"
              role="combobox"
              aria-expanded={pickerOpen}
              className={`min-h-9 h-auto w-full min-w-0 justify-between px-3 py-1.5 font-normal ${triggerClassName ?? ""}`}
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
                  <span key={selected} className="inline-flex max-w-full items-center gap-1 truncate rounded-md border bg-muted/60 py-0.5 pl-1.5 pr-1 text-xs leading-4">
                    {selected}
                    <button
                      type="button"
                      aria-label={`Remove ${selected} from ${label?.toLowerCase() || "selection"}`}
                      className="inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        onChangeValues?.(selectedValues.filter((value) => value !== selected));
                        window.requestAnimationFrame(() => document.getElementById(id)?.focus());
                      }}
                      onKeyDown={(event) => event.stopPropagation()}
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))
              : `Select ${label?.toLowerCase() || "options"}`
            : value || `Select ${label?.toLowerCase() || "option"}`}
        </span>
        <ChevronDown data-icon="inline-end" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[min(24rem,calc(100vw-2rem))] p-0"
      >
        <Command>
          <CommandInput
            placeholder={`Search ${label?.toLowerCase() || "options"}…`}
          />
          <CommandList>
            <CommandEmpty>
              {emptyHint ?? `No ${label?.toLowerCase() || "options"} found.`}
            </CommandEmpty>
            <CommandGroup>
              {!multiple && value && (
                <CommandItem
                  value="clear selection"
                  onSelect={() => {
                    onChange("");
                    setPickerOpen(false);
                    focusNextFormControlAfterSelection(id, nextFocusId);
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
                  ? `${previousIsSelected ? "rounded-t-none" : "rounded-t-md"} ${nextIsSelected ? "rounded-b-none" : "rounded-b-md"}`
                  : "";
                return <CommandItem
                  key={option}
                  value={option}
                  data-checked={!multiple && isSelected}
                  data-value-selected={multiple && isSelected ? "true" : undefined}
                  className={`${selectedRounding} ${onDeleteOption ? "[&>svg:last-child]:hidden" : ""} data-[value-selected=true]:bg-input/30 data-[value-selected=true]:text-foreground data-selected:bg-input/50`}
                  onSelect={() => {
                    commitOption(option, true);
                    if (!multiple) {
                      setPickerOpen(false);
                      focusNextFormControlAfterSelection(id, nextFocusId);
                    }
                  }}
                >
                  <span className="min-w-0 flex-1 truncate">{option}</span>
                  {onDeleteOption && (
                    <button
                      type="button"
                      aria-label={`Delete ${option}`}
                      title={`Delete ${option} from saved brand names`}
                      className="ml-auto inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        void onDeleteOption(option).catch((error) => toast.error(error instanceof Error ? error.message : "Could not delete brand"));
                      }}
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </CommandItem>
              })}
            </CommandGroup>
          </CommandList>
        </Command>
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
      emptyHint={
        emptyHint ?? `Add a ${label?.toLowerCase() || "option"} to begin.`
      }
    />
  );
  return (
    <Field label={label!} id={id} required={required} className="min-w-0">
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
            <Plus />
          </Button>
        )}
      </div>
      {onAdd && value && !selectedIsSaved && (
        <p className="text-xs text-muted-foreground">
          This value will be saved with the record.
        </p>
      )}
      {onAdd && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <form
              onSubmit={(event) => void addOption(event)}
              className="contents"
            >
              <DialogHeader>
                <DialogTitle>
                  Add {label?.toLowerCase() || "option"}
                </DialogTitle>
                <DialogDescription>
                  Save a reusable {label?.toLowerCase() || "option"} for future
                  items.
                </DialogDescription>
              </DialogHeader>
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
              <DialogFooter>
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
    </Field>
  );
}
