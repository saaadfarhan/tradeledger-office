import assert from "node:assert/strict";
import test from "node:test";
import type { Challan, Item, StockMovement } from "../types.ts";
import { buildFifoCostOfSales } from "./inventory-profit.ts";

function movement(
  id: number,
  date: string,
  type: string,
  quantity: number,
  rate: number,
): StockMovement {
  return {
    id,
    date,
    document: `${type}-${id}`,
    type,
    itemCode: "ITM-1",
    location: "SHOP",
    quantity,
    rate,
    amount: quantity * rate,
  };
}

test("cost of sales consumes purchase lots FIFO and filters by period", () => {
  const movements = [
    movement(1, "2026-11-01", "PURCHASE", 10, 100),
    movement(2, "2026-12-01", "PURCHASE", 10, 200),
    movement(3, "2026-12-10", "SALE", -5, 250),
    movement(4, "2026-12-20", "SALE", -10, 300),
  ];

  assert.equal(
    buildFifoCostOfSales(movements, [] as Challan[], [] as Item[], "2026-12-01", "2026-12-31"),
    5 * 100 + 5 * 100 + 5 * 200,
  );
  assert.equal(
    buildFifoCostOfSales(movements, [] as Challan[], [] as Item[], "2026-12-15", "2026-12-31"),
    5 * 100 + 5 * 200,
  );
});
