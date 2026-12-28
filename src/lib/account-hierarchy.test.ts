import test from "node:test";
import assert from "node:assert/strict";
import type { Account } from "@/types";
import {
  accountDescendantCodes,
  buildAccountHierarchy,
} from "./account-hierarchy.ts";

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

test("buildAccountHierarchy places children under their parents in code order", () => {
  const accounts = [
    account("1100", "Cash", "1000"),
    account("1000", "Assets"),
    account("2100", "Payable", "2000"),
    account("2000", "Liabilities"),
    account("1200", "Bank", "1000"),
  ];
  const rows = buildAccountHierarchy(
    [...accounts].sort((a, b) => a.code.localeCompare(b.code)),
  ).map(({ account: row, depth, hasChildren }) => ({
    code: row.code,
    depth,
    hasChildren,
  }));
  assert.deepEqual(rows, [
    { code: "1000", depth: 0, hasChildren: true },
    { code: "1100", depth: 1, hasChildren: false },
    { code: "1200", depth: 1, hasChildren: false },
    { code: "2000", depth: 0, hasChildren: true },
    { code: "2100", depth: 1, hasChildren: false },
  ]);
});

test("buildAccountHierarchy treats accounts with missing parents as roots", () => {
  const rows = buildAccountHierarchy([
    account("1100", "Orphan", "9999"),
    account("1000", "Assets"),
  ]);
  assert.deepEqual(
    rows.map(({ account: row, depth }) => [row.code, depth]),
    [
      ["1100", 0],
      ["1000", 0],
    ],
  );
});

test("accountDescendantCodes includes recursive descendants", () => {
  const accounts = [
    account("1000", "Assets"),
    account("1100", "Bank", "1000"),
    account("1110", "Bank Operations", "1100"),
    account("2000", "Liabilities"),
  ];
  assert.deepEqual(
    [...accountDescendantCodes(accounts, "1000")].sort(),
    ["1000", "1100", "1110"],
  );
  assert.deepEqual([...accountDescendantCodes(accounts, "2000")], ["2000"]);
});
