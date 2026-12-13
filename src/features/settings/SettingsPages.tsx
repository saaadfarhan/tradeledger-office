import { useState } from "react";
import { Mdl2Icon } from "@/components/ui/mdl2-icon";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  readTablePageSize,
  saveTablePageSize,
  TABLE_PAGE_SIZE_OPTIONS,
} from "@/lib/preferences";
import { APP_KEYBINDINGS } from "@/lib/app-keybindings";
import { Field } from "@/components/forms/Fields";
import { PageHeader } from "@/components/layout/PageHeader";
import { Kbd } from "@/components/ui/kbd";
import {
  ACCENT_PRESETS,
  TEXT_SCALE_OPTIONS,
  type ContrastMode,
  type Direction,
  type TextScale,
  type ThemeMode,
} from "@/lib/theme";

export function SettingsPage({
  themeMode,
  onThemeModeChange,
  contrastMode,
  onContrastModeChange,
  accentColor,
  onAccentColorChange,
  textScale,
  onTextScaleChange,
  direction,
  onDirectionChange,
}: {
  themeMode: ThemeMode;
  onThemeModeChange: (mode: ThemeMode) => void;
  contrastMode: ContrastMode;
  onContrastModeChange: (mode: ContrastMode) => void;
  accentColor: string;
  onAccentColorChange: (color: string) => void;
  textScale: TextScale;
  onTextScaleChange: (scale: TextScale) => void;
  direction: Direction;
  onDirectionChange: (direction: Direction) => void;
}) {
  const [pageSize, setPageSize] = useState(readTablePageSize);
  const updatePageSize = (value: string) => {
    const next = Number(value);
    if (
      !TABLE_PAGE_SIZE_OPTIONS.includes(
        next as (typeof TABLE_PAGE_SIZE_OPTIONS)[number],
      )
    )
      return;
    setPageSize(next);
    saveTablePageSize(next);
  };
  const themeOptions: Array<{ value: ThemeMode; label: string; icon: "sun" | "moon" | "desktop" }> = [
    { value: "light", label: "Light", icon: "sun" },
    { value: "dark", label: "Dark", icon: "moon" },
    { value: "system", label: "System", icon: "desktop" },
  ];
  const contrastOptions: Array<{ value: ContrastMode; label: string }> = [
    { value: "normal", label: "Normal" },
    { value: "high", label: "High" },
    { value: "system", label: "System" },
  ];
  return (
    <section className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <PageHeader title="Settings" description="Preferences for this computer and signed-in account. These do not change office records." />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Appearance</CardTitle>
          <CardDescription>
            Follow Windows or choose a theme explicitly. Accent, contrast, and
            text size preferences are saved on this computer.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <Field label="Theme" id="settings-theme">
            <div
              role="radiogroup"
              aria-label="Theme"
              className="grid w-full max-w-md grid-cols-3 gap-2"
            >
              {themeOptions.map((option) => (
                <Button
                  key={option.value}
                  type="button"
                  variant={themeMode === option.value ? "default" : "outline"}
                  className="justify-center"
                  aria-pressed={themeMode === option.value}
                  onClick={() => onThemeModeChange(option.value)}
                >
                  <Mdl2Icon name={option.icon} data-icon="inline-start" />
                  {option.label}
                </Button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              System follows the Windows light/dark setting and updates
              automatically. You can also switch themes from the header.
            </p>
          </Field>
          <Field label="Accent color" id="settings-accent">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant={accentColor === "default" ? "secondary" : "outline"}
                size="sm"
                aria-pressed={accentColor === "default"}
                onClick={() => onAccentColorChange("default")}
              >
                <Mdl2Icon name="settings" data-icon="inline-start" />
                Default
              </Button>
              {ACCENT_PRESETS.filter((preset) => preset.id !== "default").map(
                (preset) => {
                  const selected = accentColor === preset.value;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.label}
                      aria-label={preset.label}
                      aria-pressed={selected}
                      onClick={() => onAccentColorChange(preset.value)}
                      className="grid size-9 place-items-center rounded-[2px] border-2 border-border text-white outline-none transition-transform hover:scale-105 focus-visible:border-ring"
                      style={{ backgroundColor: preset.value }}
                    >
                      {selected && <Mdl2Icon name="accept" />}
                    </button>
                  );
                },
              )}
              <label className="inline-flex h-9 items-center gap-2 rounded-[2px] border border-input px-2 text-sm">
                <input
                  type="color"
                  aria-label="Custom accent color"
                  value={accentColor === "default" ? "#0078d7" : accentColor}
                  onChange={(event) => onAccentColorChange(event.target.value)}
                  className="size-6 cursor-pointer border-0 bg-transparent p-0"
                />
                Custom
              </label>
            </div>
            <p className="text-xs text-muted-foreground">
              High contrast keeps the Windows system palette and ignores the
              custom accent.
            </p>
          </Field>
          <Field label="Contrast" id="settings-contrast">
            <div
              role="radiogroup"
              aria-label="Contrast"
              className="grid w-full max-w-md grid-cols-3 gap-2"
            >
              {contrastOptions.map((option) => (
                <Button
                  key={option.value}
                  type="button"
                  variant={
                    contrastMode === option.value ? "default" : "outline"
                  }
                  className="justify-center"
                  aria-pressed={contrastMode === option.value}
                  onClick={() => onContrastModeChange(option.value)}
                >
                  {option.label}
                </Button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Strengthens text, borders, and focus outlines. System follows the
              Windows high-contrast setting; the browser forced-colors palette
              is always honoured.
            </p>
          </Field>
          <Field label="Text size" id="settings-text-scale">
            <Select
              value={String(textScale)}
              onValueChange={(value) => {
                const next = Number(value) as TextScale;
                if (TEXT_SCALE_OPTIONS.includes(next)) onTextScaleChange(next);
              }}
            >
              <SelectTrigger id="settings-text-scale" className="h-10 w-full max-w-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {TEXT_SCALE_OPTIONS.map((scale) => (
                    <SelectItem key={scale} value={String(scale)}>
                      {scale === 100
                        ? "Compact (100%)"
                        : scale === 106
                          ? "Default (106%)"
                          : "Large (118%)"}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Scales the whole interface while respecting the Windows text-size
              setting.
            </p>
          </Field>
          <Field label="Layout direction" id="settings-direction">
            <div
              role="radiogroup"
              aria-label="Layout direction"
              className="flex w-full max-w-xs gap-2"
            >
              <Button
                type="button"
                variant={direction === "ltr" ? "default" : "outline"}
                className="flex-1 justify-center"
                aria-pressed={direction === "ltr"}
                onClick={() => onDirectionChange("ltr")}
              >
                <Mdl2Icon name="arrowRight" data-icon="inline-start" />
                Left to right
              </Button>
              <Button
                type="button"
                variant={direction === "rtl" ? "default" : "outline"}
                className="flex-1 justify-center"
                aria-pressed={direction === "rtl"}
                onClick={() => onDirectionChange("rtl")}
              >
                <Mdl2Icon name="arrowLeft" data-icon="inline-start" />
                Right to left
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Mirrors directional icons and navigation rails. Localized strings
              can be layered on top without further layout changes.
            </p>
          </Field>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Table display</CardTitle>
          <CardDescription>
            Preferences are saved on this computer and applied throughout the
            app.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup className="gap-6">
            <Field label="Items per table page" id="settings-page-size">
              <Select
                value={String(pageSize)}
                onValueChange={(value) => {
                  if (value) updatePageSize(value);
                }}
              >
                <SelectTrigger
                  id="settings-page-size"
                  className="h-10 w-full max-w-xs"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {TABLE_PAGE_SIZE_OPTIONS.map((size) => (
                      <SelectItem key={size} value={String(size)}>
                        {size} rows
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Applies to shared table search and pagination. Default: 25 rows.
              </p>
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>
    </section>
  );
}

export function ManualPage() {
  const steps =
    "list-decimal space-y-2 pl-5 marker:font-medium marker:text-foreground";
  const note =
    "rounded-[2px] border bg-muted/40 p-3 text-sm text-muted-foreground";
  return (
    <section className="mx-auto max-w-5xl space-y-5">
      <PageHeader title="User Manual" description="Guidance for common office workflows, record entry, and reports." />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">1. Set up the office</CardTitle>
          <CardDescription>
            Complete these steps once for your company.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <ol className={steps}>
            <li>
              On first launch, create an administrator account with a unique
              username and a password of at least eight characters.
            </li>
            <li>
              Enter your company name, address, phone, and fiscal year. Set an
              administrator password of at least 12 characters that differs from
              your sign-in password. A logo is optional.
            </li>
            <li>
              Use the administrator password to open{" "}
              <strong>User Rights</strong> or <strong>Database Tools</strong>.
              Access locks again after ten minutes. In{" "}
              <strong>User Rights</strong>, create an account for each operator
              and grant only the pages they need. Keep at least one
              administrator account.
            </li>
            <li>
              Use the toolbar’s Home button to return to the overview. Press{" "}
              <Kbd>Win+K / Ctrl+K</Kbd> to find
              a page or command.
            </li>
          </ol>
          <p className={note}>
            The app assigns record IDs. Review each ID when saving and edit the
            record if you need to correct it.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            2. Prepare accounts and inventory
          </CardTitle>
          <CardDescription>
            Create the records that selectors and transactions depend on.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <ol className={steps}>
            <li>
              In <strong>Chart of Accounts</strong>, create parent accounts
              before child accounts. Add a “Party” account and customer/supplier
              accounts beneath it if you need those parties in transaction
              forms. “Cash in Hand” is offered as a cash account.
            </li>
            <li>
              Open <strong>Items</strong> and add each item with its brand,
              category, purchase rate, and sale rate.
            </li>
            <li>
              To enter starting inventory, choose <strong>Add item</strong> and
              fill in <strong>Quantity to add</strong> and{" "}
              <strong>Location</strong> in the same form. When editing an item,
              enter another quantity to add or leave it at 0 to keep stock
              unchanged. The added quantity appears in the table and inventory
              movement history. You can also use{" "}
              <strong>Item Opening Balances</strong>.
            </li>
            <li>
              Add bank accounts as leaf sub-accounts under{" "}
              <strong>Cash &amp; Banks</strong> in the Chart of Accounts before
              entering cheques.
            </li>
          </ol>
          <p className={note}>
            Opening quantity uses the item’s current purchase rate for
            valuation. Referenced accounts and items may be blocked from
            deletion while dependent records exist.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            3. Record purchases, sales, and transfers
          </CardTitle>
          <CardDescription>
            These workflows change inventory quantities by location.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <ol className={steps}>
            <li>
              Open <strong>Purchase Challans</strong> or{" "}
              <strong>Sale Challans</strong>, then choose{" "}
              <strong>New challan</strong>.
            </li>
            <li>
              Check the generated number, date, party, and location. Add each
              item and enter a positive quantity. The app fills rates from the
              item record.
            </li>
            <li>
              Review the lines and total, then save. Purchases add stock at the
              selected location; sales subtract it. A sale that would exceed
              available stock is rejected.
            </li>
            <li>
              For location-to-location movement, open <strong>Transfer</strong>,
              choose the item and two different locations, enter a positive
              quantity, then save. The source must have enough stock.
            </li>
            <li>
              Use Edit to correct a saved challan and Delete only when you
              intend to remove it permanently. The app may refuse an edit or
              deletion if the resulting stock would be negative.
            </li>
          </ol>
          <p className={note}>
            Changing an item’s purchase or sale rate can affect rates when an
            old challan is edited. Check the recalculated total before saving.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            4. Record money and cheques
          </CardTitle>
          <CardDescription>
            Use Payment / Receipt for a simple party voucher. Bills are not
            selected or allocated on this screen.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <ol className={steps}>
            <li>
              Create a Sale or Purchase Challan. Saving it records stock and
              party activity; it does not create a voucher.
            </li>
            <li>
              Open the separate <strong>Payment / Receipt</strong> screen
              (separate from <strong>Journal Voucher</strong>), choose Payment
              or Receipt, then enter the Party, date, amount, Cash or Cheque,
              and narration.
            </li>
            <li>
              Save the simple voucher. It records the payment or receipt for
              the party; there is no bill selection or per-bill allocation.
            </li>
            <li>
              Record the related cheque in <strong>Cheque Detail</strong> when
              applicable. Changing its status updates that cheque record only.
            </li>
            <li>
              If a cheque bounces, update its status in Cheque Detail. This
              does not change the saved Payment / Receipt or challan.
            </li>
          </ol>
          <p className={note}>
            Manage cheque details in <strong>Cheque Detail</strong>:
            choose a Cash &amp; Banks account and party, then enter the cheque
            date, amount, status, and optional number. A cleared cheque posts
            to financial reports; editing or deleting it updates those reports.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            5. Review, print, and correct records
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <ol className={steps}>
            <li>
              Open <strong>Reports</strong>. Party Ledger, Stock Ledger, and
              Aging Report are available; other reports are intentionally
              disabled per client request. Use the report filters, CSV export,
              or print when available.
            </li>
            <li>
              The simple <strong>Aging Report</strong> shows Party, Total,
              Paid, and Remaining. Challan Due Date is informational only; the
              report has no Days Overdue, Overdue Only filter, or aging buckets.
            </li>
            <li>
              Use the print action on a challan or voucher to review the
              document layout before printing.
            </li>
            <li>
              Open <strong>Audit Log</strong> to review recent sign-ins and
              saves, updates, deletions, and postings. It records activity but
              does not restore old values.
            </li>
            <li>
              If an edit says another user changed the record, close or cancel
              the editor, reopen the latest record, and reapply your intended
              change.
            </li>
          </ol>
          <p className={note}>
            TradeLedger Office v0.3.1 Simplified Mode supports Office
            Operations + Simple Udhaar; it is not a full accounting suite.
            Review report meaning and totals against authorized office records
            before official use.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            6. Work with another computer and protect data
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <ol className={steps}>
            <li>
              For shared use, choose one trusted office PC as host. Sign in as
              administrator, open <strong>Database Tools</strong>, and start the
              shared office server.
            </li>
            <li>
              In User Rights, issue a device credential for each operator
              device. Share its JSON file and one-time passphrase separately.
              Import the credential on the client, then configure the HTTPS
              address and SHA-256 server fingerprint. Each operator signs in
              with their own account.
            </li>
            <li>
              Keep the host powered on, signed in, and connected. A host
              shutdown, quit, crash, or network loss disconnects clients. Do not
              keep separate editable database copies; there is no offline merge.
            </li>
            <li>
              In Database Tools, create a backup regularly and copy it to
              separate protected storage. Export office data creates readable
              JSON, not a restorable backup. Verify checks database integrity
              but does not repair problems.
            </li>
          </ol>
          <p className={note}>
            Keep the server on a trusted private network or approved VPN. Do not
            expose it to the public internet. The app does not encrypt the live
            database file; protect the host account and enable device
            encryption. Offline changes do not merge, and there is no
            forgot-password flow. This is not a full accounting suite.
          </p>
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        Navigation: Back/Forward follows pages visited this session;{" "}
        <Kbd>Alt+←</Kbd> and <Kbd>Alt+→</Kbd> do the same.
        Table-size settings are local to this computer.
      </p>
    </section>
  );
}

export function KeybindingsPage() {
  return (
    <section className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <PageHeader title="Keyboard shortcuts" description="Use keyboard commands to move around and complete common tasks. On macOS, Ctrl means Command." />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Application and editing shortcuts
          </CardTitle>
          <CardDescription>
            Shortcuts for navigation, search, record entry, display, and common
            text editing. Search, new, and save controls also show their
            shortcuts in tooltips.
          </CardDescription>
        </CardHeader>
        <CardContent className="divide-y">
          {APP_KEYBINDINGS.map(({ keys, action, description }) => (
            <div
              key={action}
              className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
            >
              <span className="text-sm">{description}</span>
              <Kbd className="h-6 px-2 font-mono text-foreground">
                {keys}
              </Kbd>
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span className="text-sm">Add a line from the last field in challan or Payment / Receipt editors</span>
            <Kbd className="h-6 px-2 font-mono text-foreground">Enter</Kbd>
          </div>
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        Win+K on Windows, Ctrl+K on Linux, or Command+K on macOS opens navigation commands. Ctrl+Shift+F opens global record
        search; Ctrl+F focuses the current page’s search. Ctrl+N and Ctrl+S
        activate marked create and save controls. Esc closes the active dialog
        or panel when allowed. F5 refreshes office data, while Ctrl+R reloads
        the application. Right-click for additional navigation actions.
      </p>
    </section>
  );
}
