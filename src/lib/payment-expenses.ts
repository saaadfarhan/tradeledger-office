import type { Account, Voucher } from "../types.ts";
import { accountDescendantCodes } from "./account-hierarchy.ts";

export type SubExpense = {
  code: string;
  description: string;
  amount: number;
};

export type PaymentExpenseBreakdown = {
  expenses: number;
  subExpenses: SubExpense[];
  zakat: number;
};

function isZakatDescription(description: string) {
  return /\bzakat\b/i.test(description);
}

/**
 * Expenses are taken from Payment vouchers only. Lines posted to expense accounts
 * are summed as debit less credit for the selected period. Zakat is detected as
 * its own independent account, whether or not it is nested under Expenses.
 */
export function buildPaymentExpenseBreakdown(
  vouchers: Voucher[],
  accounts: Account[],
  from: string,
  to: string,
): PaymentExpenseBreakdown {
  const zakatCodes = new Set<string>();
  for (const account of accounts) {
    if (!isZakatDescription(account.description)) continue;
    for (const code of accountDescendantCodes(accounts, account.code)) {
      zakatCodes.add(code);
    }
  }
  const expenseCodes = new Set<string>();
  for (const account of accounts) {
    if (!/expense/i.test(account.description)) continue;
    for (const code of accountDescendantCodes(accounts, account.code)) {
      if (!zakatCodes.has(code)) expenseCodes.add(code);
    }
  }
  if ((!expenseCodes.size && !zakatCodes.size) || !from || !to) {
    return { expenses: 0, subExpenses: [], zakat: 0 };
  }

  const amounts = new Map<string, number>();
  for (const voucher of vouchers) {
    if (voucher.type !== "PAYMENT") continue;
    if (voucher.date < from || voucher.date > to) continue;
    for (const line of voucher.lines) {
      if (!expenseCodes.has(line.accountCode) && !zakatCodes.has(line.accountCode)) continue;
      const amount = Number(line.debit || 0) - Number(line.credit || 0);
      amounts.set(line.accountCode, (amounts.get(line.accountCode) ?? 0) + amount);
    }
  }

  const accountsByCode = new Map(accounts.map((account) => [account.code, account]));
  const zakat = [...zakatCodes].reduce(
    (sum, code) => sum + (amounts.get(code) ?? 0),
    0,
  );
  const childParents = new Set(
    [...expenseCodes].flatMap((code) => {
      const parentCode = accountsByCode.get(code)?.parentCode;
      return parentCode && expenseCodes.has(parentCode) ? [parentCode] : [];
    }),
  );
  const subExpenses = [...expenseCodes]
    .map((code) => {
      const account = accountsByCode.get(code);
      return {
        code,
        description: account?.description ?? code,
        amount: amounts.get(code) ?? 0,
        hasChildren: childParents.has(code),
      };
    })
    .filter((entry) => !entry.hasChildren || entry.amount !== 0)
    .sort(
      (a, b) =>
        a.code.localeCompare(b.code, undefined, {
          numeric: true,
          sensitivity: "base",
        }) ||
        a.description.localeCompare(b.description, undefined, {
          sensitivity: "base",
        }),
    )
    .map(({ code, description, amount }) => ({ code, description, amount }));

  return {
    expenses: subExpenses.reduce((sum, entry) => sum + entry.amount, 0),
    subExpenses,
    zakat,
  };
}
