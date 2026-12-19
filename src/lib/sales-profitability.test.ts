import assert from "node:assert/strict";
import test from "node:test";
import type { Challan, Item } from "../types.ts";
import { buildSalesProfitabilityRows } from "./sales-profitability.ts";

const item: Item = {
  code: "I-1",
  description: "Widget",
  unit: "pcs",
  purchaseRate: 0,
  saleRate: 0,
  itemRate: 8,
  stockQuantity: 0,
  brands: [],
  categories: [],
};

function challan(type: Challan["type"], number: string, date: string): Challan {
  return {
    type,
    number,
    date,
    description: "",
    party: "P-1",
    location: "Main",
    total: 20,
    lines: [{
      itemCode: "I-1",
      itemLabel: "Widget",
      quantity: 2,
      rate: 15,
      purchaseRate: 0,
      additionalRatePercent: 0,
      saleRate: 15,
      discountPercent: 0,
      discountAmount: 0,
      amount: 30,
      brand: "",
      category: "",
    }],
  };
}

test("builds dated sale profit rows and excludes sales outside the date range", () => {
  const rows = buildSalesProfitabilityRows(
    [challan("SALE", "SC-2", "2026-02-02"), challan("SALE", "SC-1", "2026-01-02"), challan("PURCHASE", "PC-1", "2026-01-01")],
    [item],
    "2026-02-01",
    "2026-02-28",
  );

  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.["Ref #"], "SC-2");
  assert.equal(rows[0]?.Quantity, 2);
  assert.equal(rows[0]?.["Purchase rate"], 8);
  assert.equal(rows[0]?.["Sale rate"], 15);
  assert.equal(rows[0]?.["Purchase amount"], 16);
  assert.equal(rows[0]?.Profit, 14);
  assert.equal(rows[0]?.["Profit %"], 87.5);
});
