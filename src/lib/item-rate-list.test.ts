import assert from "node:assert/strict";
import test from "node:test";
import type { Item } from "../types.ts";
import {
  buildRateListHierarchy,
  discountPercentFromNetRate,
  filterRateListHierarchy,
  netRateFromDiscount,
} from "./item-rate-list.ts";

const item = (
  code: string,
  description: string,
  brands: string[],
  categories: string[],
): Item => ({
  code,
  description,
  unit: "PCS",
  purchaseRate: 100,
  itemRate: 100,
  saleRate: 100,
  stockQuantity: 0,
  brands,
  categories,
});

test("hierarchy sorts brands, then categories, then item names", () => {
  const hierarchy = buildRateListHierarchy([
    item("2", "Zeta", ["Brand B"], ["Cat B"]),
    item("1", "Beta", ["Brand B"], ["Cat A"]),
    item("3", "Alpha", ["Brand A"], ["Cat B"]),
    item("4", "Gamma", ["Brand A"], ["Cat A"]),
  ]);
  assert.deepEqual(
    hierarchy.map((brand) => brand.name),
    ["Brand A", "Brand B"],
  );
  assert.deepEqual(
    hierarchy[0].categories.map((category) => category.name),
    ["Cat A", "Cat B"],
  );
  assert.deepEqual(
    hierarchy[1].categories[0].items.map((entry) => entry.description),
    ["Beta"],
  );
  assert.deepEqual(
    hierarchy[0].categories[1].items.map((entry) => entry.description),
    ["Alpha"],
  );
});

test("item appears under every brand and category combination", () => {
  const hierarchy = buildRateListHierarchy([
    item("1", "Shared", ["B1", "B2"], ["C1"]),
  ]);
  assert.equal(hierarchy.length, 2);
  assert.equal(hierarchy[0].categories[0].items.length, 1);
  assert.equal(hierarchy[1].categories[0].items.length, 1);
});

test("filters combine across brand, category, and item name", () => {
  const hierarchy = buildRateListHierarchy([
    item("1", "Alpha Pencil", ["Faber"], ["Writing"]),
    item("2", "Beta Eraser", ["Faber"], ["Writing"]),
    item("3", "Gamma Pen", ["Dollar"], ["Writing"]),
  ]);
  const filtered = filterRateListHierarchy(hierarchy, {
    brand: "fab",
    category: "writ",
    item: "gamma",
  });
  assert.deepEqual(filtered, []);
  const match = filterRateListHierarchy(hierarchy, {
    brand: "fab",
    category: "writ",
    item: "beta",
  });
  assert.equal(match.length, 1);
  assert.equal(match[0].categories[0].items.length, 1);
  assert.equal(match[0].categories[0].items[0].code, "2");
});

test("rate calculations follow whole-rupee challan rounding", () => {
  assert.equal(netRateFromDiscount(100, 10), 90);
  assert.equal(netRateFromDiscount(125, 12.5), 109);
  assert.equal(discountPercentFromNetRate(100, 90), 10);
  assert.equal(discountPercentFromNetRate(100, 120), 0);
  assert.equal(discountPercentFromNetRate(100, -5), 100);
  assert.equal(discountPercentFromNetRate(0, 90), 0);
});
