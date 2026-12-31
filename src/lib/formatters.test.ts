import test from "node:test";
import assert from "node:assert/strict";
import { formatDate, formatDateTime, formatMoney, formatQuantity } from "./formatters.ts";

test("formatDate renders ISO dates as dd-mm-yyyy", () => {
  assert.equal(formatDate("2026-12-14"), "14-12-2026");
  assert.equal(formatDate("2026-01-31T09:30:00"), "31-01-2026");
  assert.equal(formatDate("not-a-date"), "not-a-date");
});

test("formatDateTime renders dates and times with hyphens", () => {
  const formatted = formatDateTime("2026-12-14T15:41:00");
  assert.match(formatted, /^14-12-2026/);
  assert.match(formatted, /15:41$/);
});

test("money and quantity formatting use three-digit grouping", () => {
  assert.equal(formatMoney(110000), "110,000");
  assert.equal(formatMoney(-110000), "(110,000)");
  assert.equal(formatQuantity(1234567), "1,234,567");
});
