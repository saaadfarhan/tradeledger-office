import { useEffect, useRef, useState } from "react";
import { format, parseISO } from "date-fns";
import { Input } from "@/components/ui/input";
import { focusNextFormControl } from "@/lib/form-navigation";
import { Mdl2Icon } from "@/components/ui/mdl2-icon";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

export function DatePicker({
  id,
  value,
  onChange,
  disabled,
  required = false,
  nextFocusId,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  nextFocusId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(
    value ? format(parseISO(value), "dd-MM-yyyy") : "",
  );
  const [manualError, setManualError] = useState("");
  const dateSelected = useRef(false);
  const segmentForPosition = (position: number) => position < 3 ? 0 : position < 6 ? 1 : 2;
  const segmentBounds = (segment: number): [number, number] =>
    segment === 0 ? [0, 2] : segment === 1 ? [3, 5] : [6, 10];
  const selectSegment = (input: HTMLInputElement, segment: number) => {
    const [start, end] = segmentBounds(Math.max(0, Math.min(2, segment)));
    input.setSelectionRange(start, end);
  };
  const writeSegmentDigits = (input: HTMLInputElement, digits: string, segment: number, replace: boolean) => {
    const parts = (draft || "--").split("-");
    while (parts.length < 3) parts.push("");
    const limit = segment === 2 ? 4 : 2;
    const current = replace ? "" : (parts[segment] ?? "");
    const next = `${current}${digits}`.slice(0, limit);
    parts[segment] = next;
    const nextDraft = parts.join("-");
    setDraft(nextDraft);
    setManualError("");
    if (segment === 2 && next.length === 4) commitDateText(nextDraft);
    requestAnimationFrame(() => {
      if (document.activeElement !== input) return;
      if (next.length >= limit && segment < 2) selectSegment(input, segment + 1);
      else {
        const [start] = segmentBounds(segment);
        const caret = start + next.length;
        input.setSelectionRange(caret, caret);
      }
    });
  };
  const selectedDate = value ? parseISO(value) : undefined;
  const validSelectedDate =
    selectedDate && !Number.isNaN(selectedDate.getTime())
      ? selectedDate
      : undefined;

  const normalizeDraft = (text: string) =>
    text
      .replace(/[^0-9 -]/g, "")
      .replace(/ +/g, "-")
      .replace(/-+/g, "-");

  const formatTypedDate = (text: string) => {
    const digits = text.replace(/\D/g, "").slice(0, 8);
    if (digits.length <= 2) return digits;
    if (digits.length <= 4) return `${digits.slice(0, 2)}-${digits.slice(2)}`;
    return `${digits.slice(0, 2)}-${digits.slice(2, 4)}-${digits.slice(4)}`;
  };

  const commitDateText = (text: string) => {
    const match = /^(\d{1,2})-(\d{1,2})-(\d{2}|\d{4})$/.exec(text);
    if (!match) return false;
    const [, dayText, monthText, yearText] = match;
    const day = Number(dayText);
    const month = Number(monthText);
    const year = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText);
    const date = new Date(year, month - 1, day);
    if (
      date.getFullYear() === year &&
      date.getMonth() === month - 1 &&
      date.getDate() === day
    ) {
      setManualError("");
      onChange(format(date, "yyyy-MM-dd"));
      return true;
    }
    setManualError("Enter a valid date.");
    return false;
  };

  useEffect(() => {
    setDraft(validSelectedDate ? format(validSelectedDate, "dd-MM-yyyy") : "");
    setManualError("");
  }, [value]);

  const commitManualDate = () => {
    if (!draft.trim()) {
      setManualError(required ? "Enter a date." : "");
      if (!required) onChange("");
      return;
    }
    const match = /^(\d{1,2})-(\d{1,2})-(\d{2}|\d{4})$/.exec(draft.trim());
    if (!match) {
      setManualError("Use dd-mm-yy or dd-mm-yyyy.");
      return;
    }
    const [, dayText, monthText, yearText] = match;
    const day = Number(dayText);
    const month = Number(monthText);
    const year = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText);
    const date = new Date(year, month - 1, day);
    if (
      date.getFullYear() === year &&
      date.getMonth() === month - 1 &&
      date.getDate() === day
    ) {
      setManualError("");
      onChange(format(date, "yyyy-MM-dd"));
    } else {
      setManualError("Enter a valid date.");
    }
  };

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>(
          '[data-slot="popover-content"] [data-slot="calendar"] button[data-day][tabindex="0"]',
        )
        ?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (nextOpen) {
          dateSelected.current = false;
        }
      }}
      onOpenChangeComplete={(nextOpen) => {
        if (nextOpen || !dateSelected.current) return;

        dateSelected.current = false;
        const trigger = id ? document.getElementById(id) : null;
        if (nextFocusId) {
          const next = document.getElementById(nextFocusId);
          if (next instanceof HTMLElement && !next.matches(":disabled")) {
            next.focus({ preventScroll: true });
            return;
          }
        } else if (
          trigger instanceof HTMLElement &&
          focusNextFormControl(trigger)
        ) {
          return;
        }

        // The next control is unavailable (for example, Apply is disabled by
        // an invalid date range), so keep focus on the date field.
        if (trigger instanceof HTMLElement && !trigger.matches(":disabled")) {
          trigger.focus({ preventScroll: true });
        }
      }}
    >
      <div className="flex min-w-0 items-center rounded-[2px] focus-within:ring-2 focus-within:ring-ring [&_[data-slot=input]]:focus-visible:border-input [&_[data-slot=input]]:focus-visible:ring-0 [&_[data-slot=input]]:ring-0 [&_[data-slot=input][aria-invalid]]:ring-0 [&_[data-slot=button]]:focus-visible:border-input [&_[data-slot=button][aria-invalid]]:ring-0">
        <Input
          id={id}
          type="text"
          inputMode="numeric"
          placeholder="dd-mm-yyyy"
          value={draft}
          disabled={disabled}
          required={required}
          aria-label="Date (dd-mm-yyyy)"
          aria-invalid={Boolean(manualError) || undefined}
          aria-describedby={manualError ? `${id}-date-error` : undefined}
          data-enter-navigation-control
          className="min-w-0 flex-1 rounded-r-none border-r-0 focus-visible:border-input focus-visible:ring-0"
          onChange={(event) => {
            const rawText = event.currentTarget.value;
            const nextDraft = /[- ]/.test(rawText)
              ? normalizeDraft(rawText).slice(0, 10)
              : formatTypedDate(rawText);
            setDraft(nextDraft);
            setManualError("");
            if (nextDraft.length === 10) commitDateText(nextDraft);
          }}
          onBlur={commitManualDate}
          onKeyDown={(event) => {
            const input = event.currentTarget;
            const position = input.selectionStart ?? 0;
            let segment = segmentForPosition(position);
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
              const current = segmentForPosition(event.key === "ArrowLeft" ? Math.max(0, position - 1) : position);
              const next = Math.max(0, Math.min(2, current + (event.key === "ArrowLeft" ? -1 : 1)));
              event.preventDefault();
              selectSegment(input, next);
              return;
            }
            if (event.key === "Backspace" || event.key === "Delete") {
              event.preventDefault();
              const [start] = segmentBounds(segment);
              const parts = (draft || "--").split("-");
              while (parts.length < 3) parts.push("");
              if (event.key === "Backspace" && position === start && segment > 0) segment -= 1;
              parts[segment] = "";
              const nextDraft = parts.join("-");
              setDraft(nextDraft);
              setManualError("");
              requestAnimationFrame(() => selectSegment(input, segment));
              return;
            }
            if (/^\d$/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
              event.preventDefault();
              const [start, end] = segmentBounds(segment);
              const replacing = position <= start || (input.selectionStart === start && input.selectionEnd === end);
              writeSegmentDigits(input, event.key, segment, replacing);
              return;
            }
            if (event.key === "Enter") {
              event.preventDefault();
              event.stopPropagation();
              commitManualDate();
              if (nextFocusId) {
                window.requestAnimationFrame(() => {
                  const next = document.getElementById(nextFocusId);
                  if (next instanceof HTMLElement && !next.matches(":disabled")) {
                    next.focus({ preventScroll: true });
                  }
                });
              }
            }
          }}
          onPaste={(event) => {
            const input = event.currentTarget;
            const digits = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 8);
            if (!digits) return;
            event.preventDefault();
            const nextDraft = formatTypedDate(digits);
            setDraft(nextDraft);
            setManualError("");
            if (digits.length === 8) commitDateText(nextDraft);
            requestAnimationFrame(() => selectSegment(input, digits.length >= 5 ? 2 : digits.length >= 3 ? 1 : 0));
          }}
        />
        <PopoverTrigger
          render={
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              aria-required={required || undefined}
              aria-expanded={open}
              aria-haspopup="dialog"
              aria-label="Choose date from calendar"
              className="h-10 shrink-0 rounded-l-none border-l-0 px-3 text-base font-normal hover:border-input hover:bg-background focus-visible:border-input focus-visible:ring-0"
            >
              <span className="inline-flex h-6 shrink-0 items-center gap-2">
                {validSelectedDate ? (
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label="Clear date"
                    title="Clear date"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={(event) => {
                      event.stopPropagation();
                      onChange("");
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        event.stopPropagation();
                        onChange("");
                      }
                    }}
                    className="inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <Mdl2Icon name="cancel" className="translate-y-0" />
                  </span>
                ) : null}
                <Mdl2Icon name="calendar" className="translate-y-0" />
              </span>
            </Button>
          }
        />
      </div>
      {manualError ? (
        <p id={id ? `${id}-date-error` : undefined} className="mt-1 text-sm text-destructive" role="alert">
          {manualError}
        </p>
      ) : null}
      <PopoverContent align="start" className="w-auto p-0" finalFocus={false}>
        <Calendar
          mode="single"
          selected={validSelectedDate}
          defaultMonth={validSelectedDate}
          autoFocus
          onDayEnter={() => {
            // Mark keyboard selection; the day button then uses the same
            // click path as mouse selection so DayPicker commits the date.
            dateSelected.current = true;
          }}
          onSelect={(date) => {
            // Mark mouse/keyboard selection so focus moves to the next field
            // once the popover has fully closed.
            dateSelected.current = true;
            if (date) onChange(format(date, "yyyy-MM-dd"));
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
