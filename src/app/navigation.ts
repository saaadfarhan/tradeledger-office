export type Page =
  | "home"
  | "company"
  | "accounts"
  | "items"
  | "pendingGoods"
  | "rateList"
  | "locations"
  | "transfer"
  | "purchase"
  | "sale"
  | "cheques"
  | "payment"
  | "paymentView"
  | "reports"
  | "users"
  | "audit"
  | "database"
  | "settings"
  | "manual"
  | "keybindings"
  | "search";

export const pageNames: Record<Page, string> = {
  home: "Home",
  company: "Company Profile",
  accounts: "Chart of Accounts",
  items: "Chart of Items",
  pendingGoods: "Pending Goods",
  rateList: "Rate List",
  locations: "Locations",
  transfer: "Transfer",
  purchase: "Purchase Challans",
  sale: "Sale Challans",
  cheques: "Cheque Receipt",
  payment: "Payment / Receipt",
  paymentView: "Payment / Receipt (view only)",
  reports: "Reports",
  users: "User Rights",
  audit: "Audit Log",
  database: "Database Tools",
  settings: "Settings",
  manual: "Manual",
  keybindings: "Keybindings",
  search: "Global Search",
};

// Keep the user-facing label "Home" while using the permission token accepted
// by the dashboard API and existing administrator accounts.
export const permissionPageNames: Record<Page, string> = {
  ...pageNames,
  home: "Overview",
  items: "Items",
  pendingGoods: "Items",
  rateList: "Items",
};

const legacyPermissionNames: Partial<Record<Page, string[]>> = {
  cheques: ["Cheque Detail"],
  items: ["Chart of Items"],
};

export function hasPagePermission(permissions: string[], page: Page): boolean {
  return [permissionPageNames[page], ...(legacyPermissionNames[page] ?? [])]
    .some((permission) => permissions.includes(permission));
}

export const permissionPages: Page[] = [
  "home",
  "accounts",
  "items",
  "locations",
  "transfer",
  "cheques",
  "purchase",
  "sale",
  "payment",
  "paymentView",
  "reports",
  "users",
  "audit",
  "database",
  "manual",
];
