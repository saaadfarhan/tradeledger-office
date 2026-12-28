import { useEffect, useRef, useState } from "react";
import { format, parseISO } from "date-fns";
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
  const dateSelected = useRef(false);
  const selectedDate = value ? parseISO(value) : undefined;
  const validSelectedDate =
    selectedDate && !Number.isNaN(selectedDate.getTime())
      ? selectedDate
      : undefined;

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
        if (!nextFocusId) return;
        const next = document.getElementById(nextFocusId);
        if (next instanceof HTMLElement && !next.matches(":disabled")) {
          next.focus({ preventScroll: true });
          return;
        }

        // The next control is unavailable (for example, Apply is disabled by
        // an invalid date range), so keep focus on the date field.
        const trigger = id ? document.getElementById(id) : null;
        if (trigger instanceof HTMLElement && !trigger.matches(":disabled")) {
          trigger.focus({ preventScroll: true });
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button
            id={id}
            type="button"
            variant="outline"
            disabled={disabled}
            aria-required={required || undefined}
            aria-expanded={open}
            aria-haspopup="dialog"
            data-enter-navigation-control
            className="h-10 w-full min-w-0 justify-between px-3 text-base font-normal"
          >
            <span
              className={`min-w-0 flex-1 truncate text-left ${validSelectedDate ? "" : "text-muted-foreground"}`}
            >
              {validSelectedDate
                ? format(validSelectedDate, "dd-MM-yyyy")
                : "Select date"}
            </span>
            <span className="ml-2 inline-flex h-6 shrink-0 items-center gap-2">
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
