import type { Account } from "@/types";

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
