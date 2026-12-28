import type { Account } from "@/types";

export type HierarchicalAccount = {
  code: string;
  description: string;
  parentCode: string | null;
};

export type AccountHierarchyRow<T extends HierarchicalAccount> = {
  account: T;
  depth: number;
  hasChildren: boolean;
};

export function buildAccountHierarchy<T extends HierarchicalAccount>(
  accounts: T[],
): AccountHierarchyRow<T>[] {
  const byCode = new Map<string, T>();
  for (const account of accounts) {
    if (!byCode.has(account.code)) byCode.set(account.code, account);
  }
  const ordered = [...byCode.values()];
  const children = new Map<string, T[]>();
  const roots: T[] = [];
  for (const account of ordered) {
    if (
      !account.parentCode ||
      account.parentCode === account.code ||
      !byCode.has(account.parentCode)
    ) {
      roots.push(account);
    } else {
      const list = children.get(account.parentCode) ?? [];
      list.push(account);
      children.set(account.parentCode, list);
    }
  }
  const rows: AccountHierarchyRow<T>[] = [];
  const visited = new Set<string>();
  const visit = (account: T, depth: number) => {
    if (visited.has(account.code)) return;
    visited.add(account.code);
    const childAccounts = (children.get(account.code) ?? []).filter(
      (child) => !visited.has(child.code),
    );
    rows.push({ account, depth, hasChildren: childAccounts.length > 0 });
    for (const child of childAccounts) visit(child, depth + 1);
  };
  for (const root of roots) visit(root, 0);
  for (const account of ordered) {
    if (!visited.has(account.code)) visit(account, 0);
  }
  return rows;
}

export function accountDescendantCodes(accounts: Account[], code: string) {
  const codes = new Set<string>([code]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const account of accounts) {
      if (
        account.parentCode &&
        codes.has(account.parentCode) &&
        !codes.has(account.code)
      ) {
        codes.add(account.code);
        changed = true;
      }
    }
  }
  return codes;
}

export function cashAndBankAccountCodes(accounts: Account[]) {
  const assets = new Set(
    accounts
      .filter((account) => account.description.trim().toLocaleLowerCase() === "assets")
      .map((account) => account.code),
  );
  const root = accounts.find(
    (account) =>
      ["cash & banks", "cash and banks"].includes(
        account.description.trim().toLocaleLowerCase(),
      ) && account.parentCode && assets.has(account.parentCode),
  );
  if (!root) return new Set<string>();
  const descendants = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const account of accounts) {
      if (
        account.parentCode &&
        (account.parentCode === root.code || descendants.has(account.parentCode)) &&
        !descendants.has(account.code)
      ) {
        descendants.add(account.code);
        changed = true;
      }
    }
  }
  return descendants;
}

export function cashAndBankAccounts(accounts: Account[]) {
  const descendants = cashAndBankAccountCodes(accounts);
  const parents = new Set(accounts.filter((account) => account.parentCode).map((account) => account.parentCode!));
  return accounts.filter(
    (account) => descendants.has(account.code) && !parents.has(account.code),
  );
}

export function bankAccounts(accounts: Account[]) {
  const assets = new Set(
    accounts
      .filter((account) => account.description.trim().toLocaleLowerCase() === "assets")
      .map((account) => account.code),
  );
  const root = accounts.find(
    (account) => account.description.trim().toLocaleLowerCase() === "banks" && account.parentCode && assets.has(account.parentCode),
  );
  if (!root) return [];
  const descendants = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const account of accounts) {
      if (account.parentCode && (account.parentCode === root.code || descendants.has(account.parentCode)) && !descendants.has(account.code)) {
        descendants.add(account.code);
        changed = true;
      }
    }
  }
  const parents = new Set(accounts.filter((account) => account.parentCode).map((account) => account.parentCode!));
  return accounts.filter((account) => descendants.has(account.code) && !parents.has(account.code));
}
