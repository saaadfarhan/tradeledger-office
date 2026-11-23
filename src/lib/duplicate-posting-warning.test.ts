import assert from "node:assert/strict";
import test from "node:test";
import { duplicatePostingWarnings } from "./duplicate-posting-warning.ts";
import type { Challan, Cheque, Voucher } from "../types.ts";

const voucher: Voucher = {
  number: "VCH-1", date: "2026-11-20", narration: "", reference: "",
  type: "JOURNAL VOUCHER", lines: [
    { accountCode: "PARTY", debit: 0, credit: 125 },
    { accountCode: "CASH", debit: 125, credit: 0 },
  ],
};
const challan = (overrides: Partial<Challan> = {}): Challan => ({
  number: "PUR-1", type: "PURCHASE", date: "2026-11-20", description: "",
  party: "PARTY", location: "Main", total: 125, lines: [], ...overrides,
});
const cheque = (overrides: Partial<Cheque> = {}): Cheque => ({
  number: "CHQ-1", bankCode: "BANK", date: "2026-11-19", party: "PARTY",
  amount: 125, status: "CLEARED", checkNumber: "CHECK-1", direction: "PAYMENT", bankAccountCode: "BANK-LEDGER",
  clearedDate: "2026-11-20", ...overrides,
});

test("warns on same-party/date/amount challans and cleared cheques", () => {
  const warnings = duplicatePostingWarnings(voucher, [challan()], [cheque()]);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /PUR-1/);
  assert.match(warnings[1], /CHQ-1/);
});

test("does not warn for other dates, parties, amounts, or uncleared cheques", () => {
  const warnings = duplicatePostingWarnings(voucher, [
    challan({ date: "2026-11-19" }), challan({ party: "OTHER" }), challan({ total: 126 }),
  ], [cheque({ status: "PENDING" }), cheque({ clearedDate: "2026-11-19" }), cheque({ party: "OTHER" })]);
  assert.deepEqual(warnings, []);
});

test("payment and receipt vouchers are outside the manual-voucher advisory", () => {
  assert.deepEqual(duplicatePostingWarnings({ ...voucher, type: "PAYMENT" }, [challan()], [cheque()]), []);
});
