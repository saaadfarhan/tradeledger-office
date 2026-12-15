# TradeLedger Office Design System

TradeLedger Office follows the **Windows 10 UWP / Metro** design language as
adapted for a dense desktop accounting application. It is not a literal copy of
the 2012 Windows 8 Metro start screen: live tiles, charms, hubs, pivots used as
primary navigation, and semantic zoom are intentionally omitted because they
solve content-discovery problems this app does not have.

## Principles

1. **Content first.** The workspace is flat, white/dark, and free of decorative
   cards and gradients. Accent colour marks action and current location only.
2. **Typography carries hierarchy.** Segoe UI (or Selawik on non-Windows
   platforms) plus weight and size, not colour or ornament.
3. **One system shell.** A 48px app header, command bar, collapsible nav pane,
   page header, and workspace canvas.
4. **Windows owns the platform.** Theme, contrast, accent, and text size follow
   Windows where the platform exposes them; the app only stores overrides.
5. **Restraint over novelty.** 2px radii, square iconography, and a single
   content transition.

## Tokens

All tokens live in `src/index.css`.

| Token | Light | Dark | Notes |
|---|---|---|---|
| `--primary` | `#0078d7` | `#0078d7` | Default Windows accent; user-selectable |
| `--background` | `#ffffff` | `#1f1f1f` | Page surface |
| `--canvas` | `#f2f2f2` | `#171717` | Workspace behind content |
| `--card` | `#ffffff` | `#2b2b2b` | Panels and flyouts |
| `--border` | `#d9d9d9` | `#3d3d3d` | 1px structural lines |
| `--destructive` | `#c42b1c` | `#e81123` | Destructive commands |
| `--ring` | accent | lightened accent | 2px keyboard focus |
| `--radius` | `0.125rem` | `0.125rem` | Square-ish Win10 corners |

High contrast is a separate token set under `.hc` / `.dark.hc`, and the browser
`forced-colors` palette always wins.

### Accent

`src/lib/theme.ts` applies a custom accent by setting `--primary`, `--ring`,
`--chart-1`, and the derived tint tokens inline. High contrast ignores the
custom accent and uses the system palette.

### Type ramp

Windows 10 ramp (scaled to a 17px default):

| Role | Size / line | Weight |
|---|---|---|
| Dashboard greeting | 32 / 40 | 400 |
| Page title | 24 / 32 | 400 |
| Section title | 24 / 28 | 400 |
| Subtitle | 20 / 24 | 400 |
| Body | 17 / 26 | 400 |
| Caption / table head | 13 / 18 | 600 |
| Button | 15 | 500–600 |

Selawik Light/Semilight/Regular/Semibold/Bold are bundled (SIL OFL). Windows
uses the locally installed Segoe UI faces first. The user's text-size preference
is respected because the root uses a percentage, not a fixed pixel size.

Settings exposes that percentage as an interface scale from 100% to 125%
(default 106% ≈ 17px). `--ui-text-scale` multiplies the root font size and every
size in the app is relative to it, icons included: `Mdl2Icon` defaults to a
`1.125em` box, so an icon renders at roughly its own text size (~19px beside 17px
body text, ~16px beside a 14px table cell) rather than at a fixed pixel size
that dwarfs the label when the scale changes.

Titles use 400 rather than the 300 of the original Metro ramp. Light display
weights at 32px were the most common legibility complaint about Metro; in a
dense records app the page title has to stay readable while the user scans.

## Layout and adaptive behaviour

| Window width | Navigation |
|---|---|
| ≤ 640px | Overlay sheet opened from the header |
| 641–1007px | 48px compact icon rail; hover/click expands to 320px |
| ≥ 1008px | 320px expanded pane, pinnable to 48px |

The native window minimum is 640×560 so compact states are reachable.

## Components

- **CommandBar** (`src/components/ui/command-bar.tsx`): primary icon commands +
  `…` overflow. Opening the overflow reveals labels for primary commands, as in
  UWP.
- **Navigation pane** (`src/app/App.tsx`): grouped accordion, accent rail on the
  current page, hover expansion, back/forward/home.
- **Tables** (`src/components/ui/table.tsx`): 44px rows, tinted header, 2px
  selection accent rail, tabular numerals.
- **Tabs**: pivot-like underline tabs.
- **ToggleSwitch**: Win10 switch.
- **ProgressRing / ProgressBar** (`src/components/ui/progress-ring.tsx`):
  indeterminate and determinate progress.
- **Icons** (`src/components/ui/mdl2-icon.tsx`): Fluent System Icons (MIT),
  rendered as SVG and sized in `em`. The semantic `Mdl2Icon name="…"` API is
  unchanged from the earlier Segoe MDL2 implementation.

Two Metro habits are deliberately reversed because they hurt desktop use:

- **Visible scrollbars.** `.app-workspace` keeps a thin scrollbar and a stable
  gutter, so a page that continues below the fold looks scrollable.
- **Hover boundaries on commands.** Ghost/app-bar buttons gain a 1px border on
  hover. Navigation rows stay a flat fill, as in the Win10 nav pane.

## Accessibility

- All interactive controls are keyboard reachable with a 2px focus rectangle.
- Icon-only buttons carry `aria-label`/tooltips.
- The command palette and global search are keyboard first (`Ctrl+K`,
  `Ctrl+Shift+F`).
- `prefers-reduced-motion` disables page transitions and slows progress
  animations.
- `forced-colors` maps borders, focus, and progress to system colours.
- High-contrast and custom text-size modes are persisted per computer. The
  text-size scale runs 100–125% and moves type and icons together.

## Internationalization and RTL

Settings exposes left-to-right / right-to-left layout direction. The root
`dir` attribute mirrors directional icons and the navigation rail. Strings are
currently English; adding a translation catalogue is a follow-up that does not
require layout changes.

## Print

Printed documents intentionally switch to Arial and black-on-white for
legibility and ink economy. The Metro identity is a screen language, not a
document language.

## Intentional omissions

- Live tiles, charms, hubs, and semantic zoom (tablet/phone content discovery).
- Pivot as top-level navigation (the nav pane owns navigation).
- Decorative motion and elevation.

## Adding a page

1. Add the page id, label, icon, and permission name in
   `src/app/navigation.ts`.
2. Add the page to a group in `navigationGroups` in `src/app/App.tsx`.
3. Use `PageHeader` with an optional `commandBar`.
4. Use `Card` + `CardContent` for sections, `Table` for record lists, and
   `ToggleSwitch`/`Select`/`Field` for settings.
5. Use `Mdl2Icon` rather than importing an icon library directly.
