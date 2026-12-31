import * as React from "react";
import type { FluentIcon } from "@fluentui/react-icons";
import {
  AddRegular,
  ArrowClockwiseRegular,
  ArrowDownRegular,
  ArrowDownloadRegular,
  ArrowLeftRegular,
  ArrowRedoRegular,
  ArrowRightRegular,
  ArrowSortRegular,
  ArrowSwapRegular,
  ArrowSyncRegular,
  ArrowTurnDownRightRegular,
  ArrowUndoRegular,
  ArrowUpRegular,
  ArrowUploadRegular,
  BookOpenRegular,
  BoxRegular,
  BuildingBankRegular,
  BuildingRegular,
  CalculatorRegular,
  CalendarDayRegular,
  CalendarRegular,
  CheckboxCheckedRegular,
  CheckboxUncheckedRegular,
  CheckmarkCircleRegular,
  CheckmarkRegular,
  ChevronDownRegular,
  ChevronLeftRegular,
  ChevronRightRegular,
  ChevronUpRegular,
  ClipboardPasteRegular,
  CopyRegular,
  CutRegular,
  DatabaseRegular,
  DeleteRegular,
  DesktopRegular,
  DismissRegular,
  DocumentRegular,
  DocumentTextRegular,
  EditRegular,
  ErrorCircleRegular,
  EyeOffRegular,
  EyeRegular,
  FilterRegular,
  FolderRegular,
  GridRegular,
  HistoryRegular,
  HomeRegular,
  InfoRegular,
  KeyboardRegular,
  KeyRegular,
  LineHorizontal3Regular,
  LocationRegular,
  LockClosedRegular,
  MoreHorizontalRegular,
  PanelLeftContractRegular,
  PanelLeftExpandRegular,
  PanelLeftRegular,
  PaymentRegular,
  PersonSettingsRegular,
  PrintRegular,
  SearchRegular,
  SelectAllOnRegular,
  ServerRegular,
  SettingsRegular,
  ShareRegular,
  ShieldErrorRegular,
  ShieldRegular,
  SignOutRegular,
  StopRegular,
  SubtractRegular,
  TableRegular,
  WalletRegular,
  WarningRegular,
  WeatherMoonRegular,
  WeatherSunnyRegular,
  Wifi1Regular,
  WindowConsoleRegular,
  WrenchRegular,
} from "@fluentui/react-icons";
import { cn } from "@/lib/utils";

/**
 * Fluent System Icons (MIT) used in place of the redistributed Segoe MDL2
 * font. The exported names keep the original semantic API so call sites do not
 * need to change.
 */
export const MDL2_GLYPHS = {
  accept: CheckmarkRegular,
  add: AddRegular,
  admin: PersonSettingsRegular,
  archive: BoxRegular,
  arrowDown: ArrowDownRegular,
  arrowLeft: ArrowLeftRegular,
  arrowLeftRight: ArrowSwapRegular,
  arrowRight: ArrowRightRegular,
  arrowUp: ArrowUpRegular,
  bank: BuildingBankRegular,
  bookOpen: BookOpenRegular,
  building: BuildingRegular,
  calculator: CalculatorRegular,
  calendar: CalendarRegular,
  calendarDay: CalendarDayRegular,
  cancel: DismissRegular,
  chart: GridRegular,
  check: CheckmarkRegular,
  checkCircle: CheckmarkCircleRegular,
  checkboxChecked: CheckboxCheckedRegular,
  checkboxUnchecked: CheckboxUncheckedRegular,
  chevronDown: ChevronDownRegular,
  chevronLeft: ChevronLeftRegular,
  chevronRight: ChevronRightRegular,
  chevronUp: ChevronUpRegular,
  command: WindowConsoleRegular,
  copy: CopyRegular,
  cornerDownRight: ArrowTurnDownRightRegular,
  cut: CutRegular,
  dashboard: GridRegular,
  database: DatabaseRegular,
  delete: DeleteRegular,
  desktop: DesktopRegular,
  document: DocumentRegular,
  download: ArrowDownloadRegular,
  edit: EditRegular,
  error: ErrorCircleRegular,
  filter: FilterRegular,
  folder: FolderRegular,
  grid: GridRegular,
  hide: EyeOffRegular,
  history: HistoryRegular,
  home: HomeRegular,
  info: InfoRegular,
  keyboard: KeyboardRegular,
  location: LocationRegular,
  lock: LockClosedRegular,
  mapPin: LocationRegular,
  menu: LineHorizontal3Regular,
  moon: WeatherMoonRegular,
  more: MoreHorizontalRegular,
  package: BoxRegular,
  page: DocumentRegular,
  paneClose: PanelLeftContractRegular,
  paneDockLeft: PanelLeftRegular,
  paneOpen: PanelLeftExpandRegular,
  paste: ClipboardPasteRegular,
  paymentCards: PaymentRegular,
  permissions: KeyRegular,
  print: PrintRegular,
  refresh: ArrowClockwiseRegular,
  redo: ArrowRedoRegular,
  remove: SubtractRegular,
  repair: WrenchRegular,
  report: DocumentTextRegular,
  search: SearchRegular,
  selectAll: SelectAllOnRegular,
  server: ServerRegular,
  settings: SettingsRegular,
  share: ShareRegular,
  shield: ShieldRegular,
  shieldAlert: ShieldErrorRegular,
  signOut: SignOutRegular,
  sort: ArrowSortRegular,
  stop: StopRegular,
  sun: WeatherSunnyRegular,
  sync: ArrowSyncRegular,
  table: TableRegular,
  undo: ArrowUndoRegular,
  upload: ArrowUploadRegular,
  view: EyeRegular,
  walletCards: WalletRegular,
  warning: WarningRegular,
  wifi: Wifi1Regular,
} satisfies Record<string, FluentIcon>;

export type Mdl2GlyphName = keyof typeof MDL2_GLYPHS;

export interface Mdl2IconProps extends React.HTMLAttributes<HTMLSpanElement> {
  name: Mdl2GlyphName;
}

/**
 * Renders a Fluent System icon in a square Em box. The wrapper keeps the
 * original `data-mdl2-icon` hook so existing sizing rules keep working, and
 * directional glyphs mirror automatically in right-to-left layouts.
 *
 * The default box is 1.125em rather than a fixed rem size, so an icon measures
 * itself against the text it sits beside and never dwarfs its label: ~19px next
 * to 17px body text, ~16px next to a 14px table cell. Because it is `em`, the
 * Settings text size still moves type and icons together.
 *
 * `translate-y-[0.08em]` is an optical correction, not a layout hack: a flex
 * row centres the icon box on the text's *line box*, but the ink of a label
 * sits below the middle of that line box (leading is split evenly over a font
 * whose ascent is far larger than its descent). Measured in Chromium at the
 * default scale, a centred icon lands 1px above the label's optical centre at
 * 17px and 2.5px above it at 14px; ~0.08em puts it back on the label's centre.
 * Call sites that supply their own translate (for example the absolutely
 * positioned search glyphs) override this class.
 */
export function Mdl2Icon({
  name,
  className,
  style,
  "aria-label": ariaLabel,
  ...props
}: Mdl2IconProps) {
  const Icon = MDL2_GLYPHS[name];
  return (
    <span
      data-mdl2-icon={name}
      aria-hidden={ariaLabel ? undefined : true}
      aria-label={ariaLabel}
      role={ariaLabel ? "img" : undefined}
      className={cn(
        "mdl2-icon pointer-events-none inline-flex size-[1.125em] shrink-0 translate-y-[0.08em] select-none items-center justify-center leading-none",
        (name === "cornerDownRight" ||
          name === "arrowLeft" ||
          name === "arrowRight" ||
          name === "arrowLeftRight" ||
          name === "chevronLeft" ||
          name === "chevronRight") &&
          "rtl-mirror",
        className,
      )}
      style={style}
      {...props}
    >
      <Icon className="pointer-events-none size-full shrink-0" />
    </span>
  );
}
