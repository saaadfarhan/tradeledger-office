export type Account = {
  code: string;
  description: string;
  parentCode: string | null;
  openingBalance: number;
  openingBalanceSide: "DEBIT" | "CREDIT";
  closingBalance?: number;
  phoneNo: string;
  ntnNumber: string;
  mobileNo: string;
  gstNo: string;
  address: string;
  bankName?: string;
  bankBranch?: string;
  systemManaged?: boolean;
};
export type Item = {
  code: string;
  description: string;
  unit: string;
  saleRate?: number;
  purchaseRate: number;
  itemRate?: number;
  stockQuantity: number;
  brands: string[];
  categories: string[];
  stockBreakdown?: Array<{ brand: string; category: string; location: string; quantity: number }>;
};
export type ItemAttributes = { brands: string[]; categories: string[]; units?: string[] };
export type ItemBrandDeletion = { attributes: ItemAttributes; usage: { items: number; challanLines: number } };
export type ItemBrandUsage = { items: number; challanLines: number };
export type ItemCategory = { id: number; name: string; description: string };
export type PendingGood = {
  id: number;
  partyName: string;
  brand: string;
  category: string;
  itemCode: string;
  itemName: string;
  quantity: number;
};
export type PendingGoodInput = {
  id?: number;
  partyName: string;
  brand: string;
  category: string;
  itemCode: string;
  quantity: number;
};
export type StockMovement = {
  id: number;
  date: string;
  document: string;
  type: string;
  itemCode: string;
  location: string;
  quantity: number;
  rate: number;
  amount: number;
  brand?: string;
  category?: string;
};
export type OpeningBalance = {
  id: number;
  date: string;
  document: string;
  itemCode: string;
  itemDescription: string | null;
  location: string;
  quantity: number;
  rate: number;
  amount: number;
};
export type ChallanLine = {
  lineNumber?: number;
  itemCode: string;
  itemLabel?: string;
  quantity: number;
  rate: number;
  purchaseRate: number;
  additionalRatePercent: number;
  saleRate: number;
  amount: number;
  discountPercent: number;
  discountAmount: number;
  brand: string;
  category: string;
  unit?: string;
};
export type ChallanInputLine = {
  itemCode?: string;
  itemLabel?: string;
  quantity: number;
  rate?: number;
  purchaseRate?: number;
  additionalRatePercent?: number;
  saleRate?: number;
  amount?: number;
  discountPercent?: number;
  discountAmount?: number;
  brand?: string;
  category?: string;
  unit?: string;
};
export type Challan = {
  number: string;
  type: string;
  date: string;
  description: string;
  party: string;
  location: string;
  addOn?: number;
  reduction?: number;
  total: number;
  dueDate?: string;
  paymentStatus?: string;
  paidAmount?: number;
  remainingAmount?: number;
  voucherNumber?: string;
  lines: ChallanLine[];
};
export type Cheque = {
  number: string;
  bankAccountCode: string;
  bankName?: string;
  bankBranch?: string;
  bankAccountNumber?: string;
  receivedDate?: string;
  date: string;
  party: string;
  amount: number;
  status: string;
  checkNumber: string;
  direction: "" | "PAYMENT" | "RECEIPT";
  clearedDate: string;
};
export type VoucherLine = {
  lineNumber?: number;
  accountCode: string;
  debit: number;
  credit: number;
  paymentMethod?: "CASH" | "CHEQUE" | "";
  chequeNumber?: string;
  narration?: string;
  systemGenerated?: boolean;
};
export type PaymentAllocation = {
  challanNumber: string;
  allocatedAmount: number;
};
export type Voucher = {
  number: string;
  date: string;
  narration: string;
  reference: string;
  type: "VOUCHER" | "JOURNAL VOUCHER" | "PAYMENT" | "RECEIPT";
  chequeNumber?: string;
  paymentMethod?: "CASH" | "CHEQUE" | "";
  isAuto?: boolean;
  sourceChallan?: string;
  allocations?: PaymentAllocation[];
  lines: VoucherLine[];
};
export type Dashboard = {
  today: string;
  counts: {
    accounts: number | null;
    items: number | null;
    purchasesToday: number | null;
    salesToday: number | null;
    challansToday: number | null;
  };
  brandTotals: Array<{
    brand: string;
    purchases: number | null;
    sales: number | null;
  }>;
  recent: Array<{
    number: string;
    type: string;
    date: string;
    party: string;
    total: number;
  }>;
  canSeeRecent: boolean;
  stockedItems: number | null;
};
export type DashboardPreferences = { pinnedTasks: string[]; pinnedSnapshot: string[] };
export type OfficeUser = {
  username: string;
  permissions: string[];
  macAddress: string;
  isAdministrator: boolean;
};
export type AuthorizedDevice = {
  deviceId: string;
  username: string;
  name: string;
  fingerprint: string;
  createdAt: string;
  revokedAt: string;
};
export type IssuedDeviceCredential = {
  device: AuthorizedDevice;
  bundle: {
    version: 1;
    deviceId: string;
    username: string;
    name: string;
    certificate: string;
    encryptedPrivateKey: string;
  };
  passphrase: string;
};
export type AuditEvent = {
  eventTime: string;
  username: string;
  action: string;
  details: string;
};
export type DataDependency = {
  sourceTable: string;
  sourceField: string;
  targetTable: string;
  targetField: string;
  kind: string;
  behavior: string;
  count: number;
  resolvedCount: number;
};
export type OfficeSession = {
  username: string;
  permissions: string[];
  isAdministrator: boolean;
};
export type UserPermissionPreset = {
  name: string;
  originalName?: string;
  description: string;
  permissions: string[];
};
export type OfficeConnection = {
  mode: "local" | "remote";
  url?: string;
  fingerprint?: string;
};
export type InstallationApprovalStatus = {
  authorized: boolean;
  request: {
    version: 1;
    requestId: string;
    installationPublicKey: string;
  } | null;
  authorizedFirstAdminUsername: string | null;
  error: string | null;
};
export type OfficeServerInfo = {
  urls: string[];
  fingerprint: string;
  port: number;
};
export type OfficeHostSyncInfo = {
  urls: string[];
  port: number;
  fingerprint: string;
  connectedClients: number;
  revision: number;
  lastChangeAt: number | null;
  lastChangeChannel: string | null;
};
export type OfficeSyncStatus = {
  mode: "local" | "remote";
  state:
    | "local"
    | "hosting"
    | "signed_out"
    | "connecting"
    | "connected"
    | "reconnecting"
    | "offline"
    | "auth_required";
  connected: boolean;
  lastSyncedAt: number | null;
  lastError: string | null;
  retryInMs: number | null;
  revision: number | null;
  usingCachedData?: boolean;
  hosting?: boolean;
  host?: OfficeHostSyncInfo | null;
};
export type DatabaseVerification = {
  ok: boolean;
  integrity: string[];
  foreignKeyViolations: Array<Record<string, unknown>>;
  // Optional for compatibility with shared-office hosts running an older app version.
  openingBalanceCheck?: { debits: number; credits: number; difference: number };
  tableCounts: Record<string, number>;
  checkedAt: string;
};
export type CompanyProfile = {
  name: string;
  address: string;
  phone: string;
  fiscalYear: string;
  logoPath: string;
};

export type WallpaperThemeResult = {
  signature: string;
  dataUrl: string | null;
  solidColor: string | null;
  unchanged: boolean;
};

export type OfficeBridge = {
  auth: {
    status: () => Promise<{
      hasUsers: boolean;
      hasCompanyProfile: boolean;
      hasAdminToolsPassword: boolean;
      adminToolsUnlockedUntil: number | null;
      companyProfile?: CompanyProfile | null;
      session: OfficeSession | null;
      localInstallation?: InstallationApprovalStatus;
    }>;
    downloadBootstrapRequest: (value: {
      firstAdminUsername: string | null;
    }) => Promise<{ canceled: boolean; path: string | null }>;
    authorizeBootstrap: (value: {
      request: {
        version: 1;
        requestId: string;
        installationPublicKey: string;
        firstAdminUsername: string | null;
      };
      grant: string;
    }) => Promise<{ authorized: boolean }>;
    setup: (value: {
      username: string;
      password: string;
    }) => Promise<OfficeSession>;
    login: (value: {
      username: string;
      password: string;
    }) => Promise<OfficeSession>;
    logout: () => Promise<void>;
    onSessionExpired?: (callback: () => void) => () => void;
  };
  sync: {
    onDataChanged: (callback: () => void) => () => void;
    onStatusChanged: (callback: (status: OfficeSyncStatus) => void) => () => void;
    status: () => Promise<OfficeSyncStatus>;
  };
  app: {
    quit: () => Promise<void>;
    canOpenDevTools: () => Promise<boolean>;
    openExternalUrl: (url: string) => Promise<void>;
    menuAction: (
      action:
        | "reload"
        | "forceReload"
        | "devTools"
        | "zoomIn"
        | "zoomOut"
        | "resetZoom"
        | "minimize"
        | "close"
        | "fullscreen"
        | "undo"
        | "redo"
        | "cut"
        | "copy"
        | "paste"
        | "selectAll",
    ) => Promise<void>;
    onScreenshotDownloadComplete: (
      callback: (result: { state: string; path: string }) => void,
    ) => () => void;
    wallpaperTheme: (
      knownSignature: string | null,
    ) => Promise<WallpaperThemeResult>;
  };
  connection: {
    get: () => Promise<OfficeConnection>;
    configureRemote: (value: {
      url: string;
      fingerprint: string;
    }) => Promise<OfficeConnection>;
    useLocal: () => Promise<OfficeConnection>;
  };
  device: {
    importCredential: (value: {
      bundle: string;
      passphrase: string;
    }) => Promise<{ deviceId: string; username: string; name: string }>;
  };
  security: {
    unlockAdminTools: (password: string) => Promise<{ expiresAt: number }>;
    lockAdminTools: () => Promise<void>;
    configureAdminToolsPassword: (value: {
      currentPassword: string;
      newPassword: string;
    }) => Promise<void>;
  };
  server: {
    start: () => Promise<OfficeServerInfo>;
    stop: () => Promise<void>;
    status: () => Promise<OfficeServerInfo | null>;
    getAutostart: () => Promise<boolean>;
    setAutostart: (enabled: boolean) => Promise<boolean>;
    allowFirewall: () => Promise<string>;
  };
  users: {
    list: () => Promise<OfficeUser[]>;
    save: (value: {
      username: string;
      password: string;
      permissions: string[];
      macAddress: string;
    }) => Promise<OfficeUser>;
    remove: (username: string) => Promise<void>;
  };
  presets: {
    list: () => Promise<UserPermissionPreset[]>;
    save: (value: UserPermissionPreset) => Promise<UserPermissionPreset[]>;
    remove: (name: string) => Promise<UserPermissionPreset[]>;
  };
  devices: {
    list: () => Promise<AuthorizedDevice[]>;
    create: (value: {
      username: string;
      name: string;
    }) => Promise<IssuedDeviceCredential>;
    revoke: (deviceId: string) => Promise<void>;
  };
  audit: { list: () => Promise<AuditEvent[]>; dependencies: () => Promise<DataDependency[]> };
  database: {
    backup: () => Promise<{ fileName: string; bytes: number; path: string }>;
    backupDirectory: () => Promise<{ directory: string }>;
    chooseBackupDirectory: () => Promise<{
      canceled: boolean;
      directory: string;
    }>;
    exportData: () => Promise<{
      canceled: boolean;
      path?: string;
      bytes?: number;
    }>;
    verify: () => Promise<DatabaseVerification>;
    openBackups: () => Promise<void>;
    restore: () => Promise<{ canceled: boolean; safetyBackupPath?: string }>;
  };
  reports: {
    run: (name: string, criteria: ReportCriteria) => Promise<ReportResult>;
    exportCsv: (fileName: string, title: string, subtitle: string, columns: string[], rows: Record<string, string | number | null>[]) => Promise<{ canceled: boolean; path?: string }>;
    exportExcel: (
      fileName: string,
      title: string,
      subtitle: string,
      columns: string[],
      rows: Record<string, string | number | null>[],
    ) => Promise<{ canceled: boolean; path?: string }>;
    exportPdf: (
      fileName: string,
      landscape: boolean,
      content?: string,
      share?: boolean,
    ) => Promise<{ canceled: boolean; path?: string }>;
  };
  ids: {
    next: (
      entity:
        | "account"
        | "item"
        | "purchaseChallan"
        | "saleChallan"
        | "cheque"
        | "transfer"
        | "voucher",
    ) => Promise<string>;
  };
  dashboard: (() => Promise<Dashboard>) & {
    preferences: {
      get: () => Promise<DashboardPreferences>;
      save: (value: DashboardPreferences) => Promise<DashboardPreferences>;
    };
  };
  company: {
    get: () => Promise<CompanyProfile>;
    save: (value: CompanyProfile) => Promise<CompanyProfile>;
    logo: () => Promise<string | null>;
    pathForFile: (file?: File) => Promise<string | null>;
  };
  accounts: {
    list: () => Promise<Account[]>;
    save: (
      value: Account & { __baseline?: Partial<Account> },
    ) => Promise<Account>;
    remove: (code: string) => Promise<void>;
  };
  items: {
    list: () => Promise<Item[]>;
    attributes: () => Promise<ItemAttributes>;
    categories: () => Promise<ItemCategory[]>;
    saveCategory: (value: {
      name: string;
      description: string;
      originalName?: string;
    }) => Promise<ItemCategory[]>;
    addAttribute: (value: {
      kind: "brand" | "category" | "unit";
      value: string;
    }) => Promise<ItemAttributes>;
    brandUsage: (name: string) => Promise<ItemBrandUsage>;
    renameBrand: (oldName: string, newName: string) => Promise<ItemAttributes>;
    deleteBrand: (name: string) => Promise<ItemBrandDeletion>;
    renameCategory: (
      oldName: string,
      newName: string,
    ) => Promise<ItemAttributes>;
    deleteCategory: (name: string) => Promise<ItemAttributes>;
    renameUnit: (oldName: string, newName: string) => Promise<ItemAttributes>;
    deleteUnit: (name: string) => Promise<ItemAttributes>;
    save: (value: Item & { __baseline?: Partial<Item> }) => Promise<Item>;
    remove: (code: string) => Promise<void>;
  };
  pendingGoods: {
    list: () => Promise<PendingGood[]>;
    save: (value: PendingGoodInput) => Promise<PendingGood>;
    remove: (id: number) => Promise<void>;
  };
  challans: {
    list: (type?: string) => Promise<Challan[]>;
    post: (
      value: Omit<Challan, "total" | "lines"> & { lines: ChallanInputLine[] },
    ) => Promise<Challan>;
    update: (
      value: Omit<Challan, "total" | "lines"> & {
        lines: ChallanInputLine[];
        __baseline?: Partial<Challan>;
      },
    ) => Promise<Challan>;
    remove: (number: string) => Promise<void>;
  };
  cheques: {
    list: () => Promise<Cheque[]>;
    save: (value: Cheque & { __baseline?: Partial<Cheque> }) => Promise<Cheque>;
    remove: (number: string) => Promise<void>;
  };
  vouchers: {
    list: () => Promise<Voucher[]>;
    save: (
      value: Voucher & { update?: boolean; __baseline?: Partial<Voucher> },
    ) => Promise<Voucher>;
    remove: (number: string) => Promise<void>;
  };
  stock: {
    locations: () => Promise<string[]>;
    quantity: (itemCode: string, location: string) => Promise<number>;
    movements: () => Promise<StockMovement[]>;
    openings: () => Promise<OpeningBalance[]>;
    addOpening: (value: {
      itemCode: string;
      location: string;
      quantity: number;
      date: string;
      rate: number;
    }) => Promise<{
      itemCode: string;
      location: string;
      quantity: number;
      rate: number;
      amount: number;
    }>;
    updateOpening: (value: {
      id: number;
      itemCode: string;
      location: string;
      quantity: number;
      date: string;
      rate: number;
    }) => Promise<void>;
    removeOpening: (id: number) => Promise<void>;
    transfer: (value: {
      itemCode: string;
      fromLocation: string;
      toLocation: string;
      quantity: number;
      brand: string;
      category: string;
    }) => Promise<{
      transferId: string;
      date: string;
      itemCode: string;
      fromLocation: string;
      toLocation: string;
      quantity: number;
      brand: string;
      category: string;
    }>;
    updateTransfer: (value: { transferId: string; itemCode: string; fromLocation: string; toLocation: string; quantity: number; brand: string; category: string }) => Promise<void>;
    removeTransfer: (transferId: string) => Promise<void>;
  };
  locations: {
    save: (name: string | { name: string; originalName?: string }) => Promise<string>;
    remove: (name: string) => Promise<void>;
  };
};

export type ReportCriteria = { from: string; to: string; filter: string; party: string; account: string; item: string; location: string; brand: string; category: string };
export type ReportResult = { columns: string[]; rows: Record<string, string | number | null>[] };
