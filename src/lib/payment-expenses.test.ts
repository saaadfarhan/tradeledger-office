import assert from "node:assert/strict";
import test from "node:test";
import type { Account, Voucher } from "../types.ts";
import { buildPaymentExpenseBreakdown } from "./payment-expenses.ts";

function account(
  code: string,
  description: string,
  parentCode: string | null = null,
): Account {
  return {
    code,
    description,
    parentCode,
    openingBalance: 0,
    openingBalanceSide: "DEBIT",
    phoneNo: "",
    ntnNumber: "",
    mobileNo: "",
    gstNo: "",
    address: "",
  };
}

function voucher(
  type: Voucher["type"],
  date: string,
  lines: Array<[string, number, number]>,
): Voucher {
  return {
    number: `${type}-${date}`,
    date,
    narration: "",
    reference: "",
    type,
    lines: lines.map(([accountCode, debit, credit]) => ({
      accountCode,
      debit,
      credit,
    })),
  };
}

const accounts = [
  account("6000", "Operating Expenses"),
  account("6100", "Rent Expense", "6000"),
  account("6200", "Utilities Expense", "6000"),
  account("6500", "Zakat Fund", "6000"),
  account("1100", "Cash"),
];

test("zakat can be an independent account outside the expenses group", () => {
  const independentAccounts = [
    account("6000", "Expenses"),
    account("6100", "Daily Exp", "6000"),
    account("7000", "Zakat"),
    account("1100", "Cash"),
  ];
  const breakdown = buildPaymentExpenseBreakdown(
    [
      voucher("PAYMENT", "2026-12-10", [
        ["6100", 2500, 0],
        ["7000", 3000, 0],
        ["1100", 0, 5500],
      ]),
    ],
    independentAccounts,
    "2026-12-01",
    "2026-12-31",
  );

  assert.equal(breakdown.expenses, 2500);
  assert.equal(breakdown.zakat, 3000);
  assert.deepEqual(
    breakdown.subExpenses.map(({ code, description, amount }) => ({
      code,
      description,
      amount,
    })),
    [{ code: "6100", description: "Daily Exp", amount: 2500 }],
  );
});

test("expenses use Payment vouchers only and list every sub-expense", () => {
  const breakdown = buildPaymentExpenseBreakdown(
    [
      voucher("PAYMENT", "2026-01-10", [["6100", 5000, 0], ["1100", 0, 5000]]),
      voucher("PAYMENT", "2026-01-11", [["6200", 1200, 0], ["1100", 0, 1200]]),
      voucher("RECEIPT", "2026-01-12", [["6200", 9000, 0], ["1100", 0, 9000]]),
      voucher("JOURNAL VOUCHER", "2026-01-13", [["6100", 7000, 0], ["1100", 0, 7000]]),
      voucher("PAYMENT", "2026-02-01", [["6100", 4000, 0], ["1100", 0, 4000]]),
    ],
    accounts,
    "2026-01-01",
    "2026-01-31",
  );

  assert.equal(breakdown.expenses, 6200);
  assert.deepEqual(
    breakdown.subExpenses.map(({ code, description, amount }) => ({
      code,
      description,
      amount,
    })),
    [
      { code: "6100", description: "Rent Expense", amount: 5000 },
      { code: "6200", description: "Utilities Expense", amount: 1200 },
    ],
  );
});

test("zakat is split from expenses into its own payment-entry total", () => {
  const breakdown = buildPaymentExpenseBreakdown(
    [
      voucher("PAYMENT", "2026-01-10", [["6100", 1000, 0], ["6500", 250, 0], ["1100", 0, 1250]]),
    ],
    accounts,
    "2026-01-01",
    "2026-01-31",
  );

  assert.equal(breakdown.expenses, 1000);
  assert.equal(breakdown.zakat, 250);
  assert.deepEqual(
    breakdown.subExpenses.map(({ code }) => code),
    ["6100", "6200"],
  );
});
