import wallpaperDark from "@/assets/wallpaper-dark.jpg";
import wallpaperLight from "@/assets/wallpaper-light.jpg";
import { useEffect, useRef, useState } from "react";
import { Mdl2Icon } from "@/components/ui/mdl2-icon";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DESKTOP_WALLPAPER_EVENT,
  readDesktopWallpaper,
  readTablePageSize,
  saveDesktopWallpaper,
  saveTablePageSize,
  TABLE_PAGE_SIZE_OPTIONS,
} from "@/lib/preferences";
import { APP_KEYBINDINGS } from "@/lib/app-keybindings";
import { PageHeader } from "@/components/layout/PageHeader";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import {
  ACCENT_PRESETS,
  TEXT_SCALE_DEFAULT,
  TEXT_SCALE_MAX,
  TEXT_SCALE_MIN,
  WALLPAPER_ACCENT,
  textScalePixels,
  type ContrastMode,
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
  wallpaperAccent,
  textScale,
  onTextScaleChange,
  desktopMode,
  onDesktopModeChange,
  simpleMode,
  onSimpleModeChange,
}: {
  themeMode: ThemeMode;
  onThemeModeChange: (mode: ThemeMode) => void;
  contrastMode: ContrastMode;
  onContrastModeChange: (mode: ContrastMode) => void;
  accentColor: string;
  onAccentColorChange: (color: string) => void;
  wallpaperAccent: string | null;
  textScale: TextScale;
  onTextScaleChange: (scale: TextScale) => void;
  desktopMode: boolean;
  onDesktopModeChange: (enabled: boolean) => void;
  simpleMode: boolean;
  onSimpleModeChange: (enabled: boolean) => void;
}) {
  const [pageSize, setPageSize] = useState(readTablePageSize);
  const [customWallpaper, setCustomWallpaper] = useState<string | null>(readDesktopWallpaper);
  const wallpaperInputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    const onWallpaperChange = (event: Event) => {
      const detail = (event as CustomEvent<string | null>).detail;
      setCustomWallpaper(detail ?? null);
    };
    window.addEventListener(DESKTOP_WALLPAPER_EVENT, onWallpaperChange);
    return () => window.removeEventListener(DESKTOP_WALLPAPER_EVENT, onWallpaperChange);
  }, []);
  const handleWallpaperPick = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCustomWallpaper(reader.result);
        saveDesktopWallpaper(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };
  const resetWallpaper = () => {
    setCustomWallpaper(null);
    saveDesktopWallpaper(null);
  };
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
    <section className="win10-page mx-auto flex w-full max-w-4xl flex-col gap-6">
      <PageHeader title="Settings" description="Preferences for this computer and signed-in account. These do not change office records." />

      <div className="space-y-2">
        <h2 className="px-1 text-sm font-semibold text-foreground">Personalization</h2>
        <div className="flex flex-col gap-1.5">
          {/* Workspace / Desktop mode */}
          <div className="flex flex-col justify-between gap-4 rounded-lg border border-border bg-card p-4 shadow-xs sm:flex-row sm:items-center">
            <div className="flex min-w-0 items-start gap-3.5">
              <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-foreground">
                <Mdl2Icon name="desktop" />
              </span>
              <div className="min-w-0">
                <p id="settings-desktop-mode" className="text-sm font-semibold text-foreground">Workspace mode</p>
                <p className="text-xs text-muted-foreground">
                  Switch between the standard single-pane app and a windowed desktop with shortcut icons, taskbar, and Start menu.
                </p>
              </div>
            </div>
            <div
              role="radiogroup"
              aria-labelledby="settings-desktop-mode"
              className="grid shrink-0 grid-cols-2 gap-1.5 sm:w-56"
            >
              <Button
                type="button"
                size="sm"
                variant={!desktopMode ? "default" : "outline"}
                className="justify-center"
                aria-pressed={!desktopMode}
                onClick={() => onDesktopModeChange(false)}
              >
                <Mdl2Icon name="paneDockLeft" data-icon="inline-start" />
                Standard
              </Button>
              <Button
                type="button"
                size="sm"
                variant={desktopMode ? "default" : "outline"}
                className="justify-center"
                aria-pressed={desktopMode}
                onClick={() => onDesktopModeChange(true)}
              >
                <Mdl2Icon name="desktop" data-icon="inline-start" />
                Desktop
              </Button>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-4 rounded-lg border border-border bg-card p-4 shadow-xs sm:flex-row sm:items-center">
            <div className="flex min-w-0 items-start gap-3.5">
              <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-foreground">
                <Mdl2Icon name="view" />
              </span>
              <div className="min-w-0">
                <p id="settings-simple-mode" className="text-sm font-semibold text-foreground">Simple mode</p>
                <p className="text-xs text-muted-foreground">
                  Reduces motion and transitions throughout the app. All pages, actions, and data remain available.
                </p>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant={simpleMode ? "default" : "outline"}
              aria-labelledby="settings-simple-mode"
              aria-pressed={simpleMode}
              onClick={() => onSimpleModeChange(!simpleMode)}
            >
              {simpleMode ? "On" : "Off"}
            </Button>
          </div>

          {/* Desktop Wallpaper */}
          <div className="flex flex-col justify-between gap-4 rounded-lg border border-border bg-card p-4 shadow-xs sm:flex-row sm:items-center">
            <div className="flex min-w-0 items-start gap-3.5">
              <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-muted text-foreground">
                <img
                  src={customWallpaper || (themeMode === "dark" ? wallpaperDark : wallpaperLight)}
                  alt=""
                  className="size-full object-cover"
                />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">Desktop wallpaper</p>
                <p className="text-xs text-muted-foreground">
                  {customWallpaper
                    ? "Using your custom wallpaper image."
                    : "Automatic light & dark wallpapers adapt to your app theme."}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <input
                ref={wallpaperInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleWallpaperPick}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => wallpaperInputRef.current?.click()}
              >
                Choose image…
              </Button>
              {customWallpaper && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={resetWallpaper}
                >
                  Reset
                </Button>
              )}
            </div>
          </div>

          {/* Theme */}
          <div className="flex flex-col justify-between gap-4 rounded-lg border border-border bg-card p-4 shadow-xs sm:flex-row sm:items-center">
            <div className="flex min-w-0 items-start gap-3.5">
              <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-foreground">
                <Mdl2Icon name="sun" />
              </span>
              <div className="min-w-0">
                <p id="settings-theme" className="text-sm font-semibold text-foreground">App mode</p>
                <p className="text-xs text-muted-foreground">
                  Follow Windows light/dark setting or choose a theme explicitly.
                </p>
              </div>
            </div>
            <div
              role="radiogroup"
              aria-labelledby="settings-theme"
              className="grid shrink-0 grid-cols-3 gap-1.5 sm:w-72"
            >
              {themeOptions.map((option) => (
                <Button
                  key={option.value}
                  type="button"
                  size="sm"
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
          </div>

          {/* Accent color */}
          <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4 shadow-xs">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="flex min-w-0 items-start gap-3.5">
                <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-foreground">
                  <Mdl2Icon name="settings" />
                </span>
                <div className="min-w-0">
                  <p id="settings-accent" className="text-sm font-semibold text-foreground">Accent color</p>
                  <p className="text-xs text-muted-foreground">
                    Use Windows Blue, extract from your desktop wallpaper, or pick a custom swatch.
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant={accentColor === "default" ? "secondary" : "outline"}
                  size="sm"
                  aria-pressed={accentColor === "default"}
                  onClick={() => onAccentColorChange("default")}
                >
                  Default
                </Button>
                <Button
                  type="button"
                  variant={
                    accentColor === WALLPAPER_ACCENT ? "secondary" : "outline"
                  }
                  size="sm"
                  aria-pressed={accentColor === WALLPAPER_ACCENT}
                  onClick={() => onAccentColorChange(WALLPAPER_ACCENT)}
                >
                  <span
                    aria-hidden="true"
                    className="inline-block size-3.5 rounded-sm border border-border"
                    style={{ backgroundColor: wallpaperAccent ?? "#0067c0" }}
                  />
                  Wallpaper
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3 sm:pl-12.5">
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
                      className="grid size-8 place-items-center rounded-md border border-border text-white shadow-xs outline-none transition-transform hover:scale-105 focus-visible:border-ring"
                      style={{ backgroundColor: preset.value }}
                    >
                      {selected && <Mdl2Icon name="accept" className="translate-y-0" />}
                    </button>
                  );
                },
              )}
              <label className="inline-flex h-8 items-center gap-2 rounded-md border border-border bg-background px-2.5 text-xs font-medium">
                <input
                  type="color"
                  aria-label="Custom accent color"
                  value={
                    accentColor === "default" ||
                    accentColor === WALLPAPER_ACCENT
                      ? (wallpaperAccent ?? "#0067c0")
                      : accentColor
                  }
                  onChange={(event) => onAccentColorChange(event.target.value)}
                  className="size-5 cursor-pointer border-0 bg-transparent p-0"
                />
                Custom
              </label>
            </div>
          </div>

          {/* Contrast */}
          <div className="flex flex-col justify-between gap-4 rounded-lg border border-border bg-card p-4 shadow-xs sm:flex-row sm:items-center">
            <div className="flex min-w-0 items-start gap-3.5">
              <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-foreground">
                <Mdl2Icon name="view" />
              </span>
              <div className="min-w-0">
                <p id="settings-contrast" className="text-sm font-semibold text-foreground">Contrast theme</p>
                <p className="text-xs text-muted-foreground">
                  Strengthens text, borders, and focus outlines. Forced-colors is always honoured.
                </p>
              </div>
            </div>
            <div
              role="radiogroup"
              aria-labelledby="settings-contrast"
              className="grid shrink-0 grid-cols-3 gap-1.5 sm:w-72"
            >
              {contrastOptions.map((option) => (
                <Button
                  key={option.value}
                  type="button"
                  size="sm"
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
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <h2 className="px-1 text-sm font-semibold text-foreground">Display &amp; Data</h2>
        <div className="flex flex-col gap-1.5">
          {/* Text size */}
          <div className="flex flex-col justify-between gap-4 rounded-lg border border-border bg-card p-4 shadow-xs sm:flex-row sm:items-center">
            <div className="flex min-w-0 items-start gap-3.5">
              <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-foreground">
                <Mdl2Icon name="edit" />
              </span>
              <div className="min-w-0">
                <label htmlFor="settings-text-scale" className="text-sm font-semibold text-foreground">Text size</label>
                <p className="text-xs text-muted-foreground">
                  Scales text and icons together ({textScale}% · {textScalePixels(textScale)}px).
                </p>
              </div>
            </div>
            <div className="flex w-full shrink-0 flex-col gap-1.5 sm:w-72">
              <div className="flex items-center gap-3">
                <span className="text-xs text-muted-foreground tabular-nums">{TEXT_SCALE_MIN}%</span>
                <input
                  id="settings-text-scale"
                  type="range"
                  data-slot="text-scale-slider"
                  min={TEXT_SCALE_MIN}
                  max={TEXT_SCALE_MAX}
                  step={1}
                  value={textScale}
                  aria-valuetext={`${textScale}% — about ${textScalePixels(textScale)}px`}
                  onChange={(event) => onTextScaleChange(Number(event.target.value))}
                />
                <span className="text-xs text-muted-foreground tabular-nums">{TEXT_SCALE_MAX}%</span>
              </div>
              {textScale !== TEXT_SCALE_DEFAULT && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="self-end text-xs"
                  onClick={() => onTextScaleChange(TEXT_SCALE_DEFAULT)}
                >
                  Reset to default ({TEXT_SCALE_DEFAULT}%)
                </Button>
              )}
            </div>
          </div>

          {/* Table page size */}
          <div className="flex flex-col justify-between gap-4 rounded-lg border border-border bg-card p-4 shadow-xs sm:flex-row sm:items-center">
            <div className="flex min-w-0 items-start gap-3.5">
              <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-foreground">
                <Mdl2Icon name="table" />
              </span>
              <div className="min-w-0">
                <label htmlFor="settings-page-size" className="text-sm font-semibold text-foreground">Items per table page</label>
                <p className="text-xs text-muted-foreground">
                  Applies to shared table search and pagination. Default: 25 rows.
                </p>
              </div>
            </div>
            <Select
              value={String(pageSize)}
              onValueChange={(value) => {
                if (value) updatePageSize(value);
              }}
            >
              <SelectTrigger
                id="settings-page-size"
                className="h-9 w-full shrink-0 sm:w-40"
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
          </div>
        </div>
      </div>
    </section>
  );
}

export function ManualPage() {
  const steps =
    "list-decimal space-y-2 pl-5 marker:font-medium marker:text-foreground";
  const note =
    "border-l-2 border-primary bg-muted/20 px-3 py-2 text-sm text-muted-foreground";
  return (
    <section className="win10-page mx-auto w-full max-w-5xl space-y-6">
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
              <Kbd>Ctrl+P</Kbd> to switch pages or <Kbd>Ctrl+Shift+P</Kbd> to
              open the command palette.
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
              Open <strong>Chart of Items</strong> and add each item with its brand,
              category, purchase rate, and sale rate.
            </li>
            <li>
              To enter starting inventory, choose <strong>Add item</strong> and
              fill in <strong>Quantity to add</strong> and{" "}
              <strong>Location</strong> in the same form. When editing an item,
              enter another quantity to add or leave it at 0 to keep stock
              unchanged. The added quantity appears in the table and inventory
              movement history.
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
          <CardTitle className="text-base">3. Maintain office lists</CardTitle>
          <CardDescription>Keep names, rates, and locations ready for daily entry.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <ol className={steps}>
            <li>In <strong>Chart of Accounts</strong>, use parent accounts to organize the tree. Add parties under Party and bank accounts under Cash &amp; Banks. Enter opening balance and choose its debit or credit side carefully.</li>
            <li>In <strong>Chart of Items</strong>, maintain item code, name, unit, purchase and sale rates, and brand/category assignments. Use the Categories page to maintain categories; manage brands and units from item controls.</li>
            <li>Use <strong>Rate List</strong> to review item purchase and sale rates. An item rate change may affect a challan when that challan is edited.</li>
            <li>In <strong>Locations</strong>, add warehouses or stock places before opening stock and transactions. Rename locations when needed; removal is blocked while records depend on them.</li>
          </ol>
          <p className={note}>Use table search and filters to find records. Deletion can be blocked when another record depends on an account, item, category, or location.</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            4. Record purchases, sales, and transfers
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
            5. Record money and cheques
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
              Record the related cheque in <strong>Cheque Receipt</strong> when
              applicable. Changing its status updates that cheque record only.
            </li>
            <li>
              If a cheque bounces, update its status in Cheque Receipt. This
              does not change the saved Payment / Receipt or challan.
            </li>
          </ol>
          <p className={note}>
            Manage cheque details in <strong>Cheque Receipt</strong>:
            choose a Cash &amp; Banks account and party, then enter the cheque
            date, amount, status, and optional number. A cleared cheque posts
            to financial reports; editing or deleting it updates those reports.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            6. Review, print, and correct records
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
              Open <strong>Audit Log</strong> to review recent sign-ins,
              saves, updates, deletions, postings, access changes, and database
              tool actions. Change log and Data dependencies each have a filter;
              Data dependencies shows stored and currently resolved references.
              The log keeps up to 1,000 recent events. It records actions and
              record identifiers; it does not keep before/after snapshots or
              restore old values.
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
            7. Manage users and protect data
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <ol className={steps}>
            <li>In <strong>User Rights</strong>, add an operator, assign only required pages, and keep at least one administrator. Use permission presets to reuse a role. Review or revoke device credentials when a device is no longer trusted.</li>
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
              In <strong>Database Tools</strong>, create a backup regularly and copy it to
              separate protected storage. Restore replaces the current local database; confirm the backup and retain a recent backup first. Export office data creates readable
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
      <Card>
        <CardHeader>
          <CardTitle className="text-base">8. Personalize the workspace and find records</CardTitle>
          <CardDescription>Preferences apply to this computer and do not change office records.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <ol className={steps}>
            <li>Use <strong>Settings</strong> to choose light, dark, or system theme, accent color, contrast, text size, and the number of rows shown per table page.</li>
            <li>Use <Kbd>Ctrl+Shift+F</Kbd> for global record search and <Kbd>Ctrl+F</Kbd> for the current page search. <Kbd>Ctrl+P</Kbd> switches pages and <Kbd>Ctrl+Shift+P</Kbd> opens the command palette (commands, instant record inspection, reports, and calculator).</li>
            <li>Home returns to the overview. Back and Forward follow pages visited this session; <Kbd>Alt+←</Kbd> and <Kbd>Alt+→</Kbd> use the same history.</li>
            <li>Open <strong>Keybindings</strong> for the full shortcut list. <Kbd>Ctrl+N</Kbd> starts a marked create action, <Kbd>Ctrl+S</Kbd> saves a marked form, and <Kbd>Esc</Kbd> closes a dialog when allowed.</li>
          </ol>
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
    <section className="win10-page mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PageHeader title="Keyboard shortcuts" description="Use Ctrl on Windows and Linux or Command on macOS. Windows may intercept Windows-key combinations before the app receives them." />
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
          {APP_KEYBINDINGS.map(({ keys, action, description }) => {
            const alternatives = keys.split(" or ");
            return (
              <div
                key={action}
                className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
              >
                <span className="text-sm">{description}</span>
                {alternatives.length > 1 ? (
                  <KbdGroup>
                    {alternatives.map((combo, index) => (
                      <span key={combo} className="inline-flex items-center gap-1">
                        {index > 0 && (
                          <span className="text-xs text-muted-foreground">or</span>
                        )}
                        <Kbd className="h-6 px-2 text-xs text-foreground">
                          {combo}
                        </Kbd>
                      </span>
                    ))}
                  </KbdGroup>
                ) : (
                  <Kbd className="h-6 px-2 text-xs text-foreground">
                    {keys}
                  </Kbd>
                )}
              </div>
            );
          })}
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span className="text-sm">Add a line from the last field in challan or Payment / Receipt editors</span>
            <Kbd className="h-6 px-2 text-xs text-foreground">Enter</Kbd>
          </div>
        </CardContent>
      </Card>
      <p className="text-xs leading-relaxed text-muted-foreground">
        <Kbd>Ctrl+P</Kbd> switches pages, and <Kbd>Ctrl+Shift+P</Kbd> opens the
        command palette (with <code>&gt;</code> actions, <code>@</code>{" "}
        accounts, <code>#</code> items, <code>/</code> pages, and{" "}
        <code>=</code> calculator). <Kbd>Ctrl+Shift+F</Kbd> opens global record
        search; <Kbd>Ctrl+F</Kbd> focuses the current page’s search.{" "}
        <Kbd>Ctrl+N</Kbd> and <Kbd>Ctrl+S</Kbd> activate marked create and save
        controls. <Kbd>Esc</Kbd> closes the active dialog or panel when allowed.{" "}
        <Kbd>F5</Kbd> refreshes office data, while <Kbd>Ctrl+R</Kbd> reloads
        the application. Right-click for additional navigation actions.
      </p>
    </section>
  );
}
