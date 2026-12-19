import assert from "node:assert/strict";
import test from "node:test";
import { resolveSalePurchaseRate } from "./sale-purchase-rate.ts";
import type { Challan, ChallanLine, Item } from "../types.ts";

const item = (overrides: Partial<Item> = {}): Item => ({
  code: "ITM-1",
  description: "Item",
  unit: "Unit",
  purchaseRate: 1900,
  itemRate: 0,
  saleRate: 0,
  stockQuantity: 0,
  brands: [],
  categories: [],
  ...overrides,
});

const purchaseChallan = (
  number: string,
  date: string,
  lines: Array<{ itemCode: string; purchaseRate: number; lineNumber?: number }>,
): Challan => ({
  number,
  type: "PURCHASE",
  date,
  description: "",
  party: "PARTY",
  location: "SHOP",
  total: 0,
  lines: lines.map((line, index) => ({
    lineNumber: line.lineNumber ?? index + 1,
    itemCode: line.itemCode,
    quantity: 1,
    rate: line.purchaseRate,
    purchaseRate: line.purchaseRate,
    saleRate: 0,
    amount: line.purchaseRate,
    discountPercent: 0,
    discountAmount: 0,
    additionalRatePercent: 0,
    brand: "",
    category: "",
    unit: "Unit",
    itemLabel: "",
  })) as ChallanLine[],
});

test("uses a stored purchase rate that is a real cost distinct from the list rate", () => {
  const rate = resolveSalePurchaseRate({
    line: { rate: 1900, purchaseRate: 855 },
    item: item(),
  });
  assert.equal(rate, 855);
});

test("ignores the rate-list copy stored on old sale lines and uses the latest purchase", () => {
  const rate = resolveSalePurchaseRate({
    line: { rate: 1900, purchaseRate: 1900, itemCode: "ITM-1" },
    item: item(),
    purchaseChallans: [
      purchaseChallan("PUR-1", "2026-12-08", [
        { itemCode: "ITM-1", purchaseRate: 1400 },
      ]),
      purchaseChallan("PUR-2", "2026-12-12", [
        { itemCode: "ITM-1", purchaseRate: 988 },
      ]),
    ],
    saleDate: "2026-12-15",
  });
  assert.equal(rate, 988);
});

test("uses the item's purchase rate before purchase history", () => {
  const rate = resolveSalePurchaseRate({
    line: { rate: 1900, purchaseRate: 1900, itemCode: "ITM-1" },
    item: item({ itemRate: 875 }),
    purchaseChallans: [
      purchaseChallan("PUR-1", "2026-12-08", [
        { itemCode: "ITM-1", purchaseRate: 988 },
      ]),
    ],
    saleDate: "2026-12-15",
  });
  assert.equal(rate, 875);
});

test("ignores purchases that happened after the sale date", () => {
  const rate = resolveSalePurchaseRate({
    line: { rate: 1900, purchaseRate: 1900, itemCode: "ITM-1" },
    item: item(),
    purchaseChallans: [
      purchaseChallan("PUR-1", "2026-12-18", [
        { itemCode: "ITM-1", purchaseRate: 500 },
      ]),
    ],
    saleDate: "2026-12-15",
  });
  assert.equal(rate, 1900);
});

test("falls back to the item rate list when no cost is available", () => {
  const rate = resolveSalePurchaseRate({
    line: { rate: 0, purchaseRate: 0, itemCode: "ITM-1" },
    item: item(),
  });
  assert.equal(rate, 1900);
});
