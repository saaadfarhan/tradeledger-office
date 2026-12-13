import * as React from "react";
import type { FluentIcon } from "@fluentui/react-icons";
import {
  AddRegular,
  ArrowClockwiseRegular,
  ArrowDownRegular,
  ArrowDownloadRegular,
  ArrowLeftRegular,
  ArrowRightRegular,
  ArrowSortRegular,
  ArrowSwapRegular,
  ArrowSyncRegular,
  ArrowTurnDownRightRegular,
  ArrowUpRegular,
  ArrowUploadRegular,
  BookOpenRegular,
  BoxRegular,
  BuildingBankRegular,
  BuildingRegular,
  CalculatorRegular,
  CalendarDayRegular,
  CalendarRegular,
  CheckmarkCircleRegular,
  CheckmarkRegular,
  ChevronDownRegular,
  ChevronLeftRegular,
  ChevronRightRegular,
  ChevronUpRegular,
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
  ServerRegular,
  SettingsRegular,
  ShieldErrorRegular,
  ShieldRegular,
  SignOutRegular,
  StopRegular,
  SubtractRegular,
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
  check: CheckmarkRegular,
  checkCircle: CheckmarkCircleRegular,
  chevronDown: ChevronDownRegular,
  chevronLeft: ChevronLeftRegular,
  chevronRight: ChevronRightRegular,
  chevronUp: ChevronUpRegular,
  command: WindowConsoleRegular,
  cornerDownRight: ArrowTurnDownRightRegular,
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
  paneClose: PanelLeftContractRegular,
  paneDockLeft: PanelLeftRegular,
  paneOpen: PanelLeftExpandRegular,
  paymentCards: PaymentRegular,
  permissions: KeyRegular,
  print: PrintRegular,
  refresh: ArrowClockwiseRegular,
  remove: SubtractRegular,
  repair: WrenchRegular,
  report: DocumentTextRegular,
  search: SearchRegular,
  server: ServerRegular,
  settings: SettingsRegular,
  shield: ShieldRegular,
  shieldAlert: ShieldErrorRegular,
  signOut: SignOutRegular,
  sort: ArrowSortRegular,
  stop: StopRegular,
  sun: WeatherSunnyRegular,
  sync: ArrowSyncRegular,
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
        "mdl2-icon pointer-events-none inline-flex size-[1.375rem] shrink-0 select-none items-center justify-center leading-none",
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
