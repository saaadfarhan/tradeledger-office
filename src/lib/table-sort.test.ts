import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import {
  compareTableText,
  inferTableFilterKind,
  isTableDateWithinRange,
  parseTableDate,
  parseTableNumber,
  tableNodeText,
} from "./table-sort.ts";

test("parseTableDate parses ISO, DD-MM-YYYY, and legacy DD/MM/YYYY dates and datetimes", () => {
  assert.equal(parseTableDate("2026-12-14"), Date.UTC(2026, 11, 14, 0, 0, 0));
  assert.equal(parseTableDate("14-12-2026"), Date.UTC(2026, 11, 14, 0, 0));
  assert.equal(parseTableDate("14-12-2026, 15:41"), Date.UTC(2026, 11, 14, 15, 41));
  assert.equal(parseTableDate("14/12/2026"), Date.UTC(2026, 11, 14, 0, 0));
  assert.equal(parseTableDate("14/12/2026, 15:41"), Date.UTC(2026, 11, 14, 15, 41));
  assert.ok(Number.isNaN(parseTableDate("INV-001")));
});

test("parseTableNumber parses numbers, currency, percentages, and accounting negatives", () => {
  assert.equal(parseTableNumber("1,250"), 1250);
  assert.equal(parseTableNumber("Rs. 1,250.50"), 1250.5);
  assert.equal(parseTableNumber("(500)"), -500);
  assert.equal(parseTableNumber("-12.5%"), -12.5);
  assert.equal(parseTableNumber("14/12/2026"), null);
  assert.equal(parseTableNumber("INV-001"), null);
  assert.equal(parseTableNumber("—"), null);
});

test("compareTableText sorts DD-MM-YYYY dates chronologically rather than as integers", () => {
  assert.ok(compareTableText("31-01-2026", "14-12-2026", "asc") < 0);
  assert.ok(compareTableText("31-01-2026", "14-12-2026", "desc") > 0);
  assert.ok(compareTableText("31/01/2026", "14/12/2026", "asc") < 0);
});

test("inferTableFilterKind identifies common date and choice columns", () => {
  assert.equal(inferTableFilterKind("Issued Date"), "date");
  assert.equal(inferTableFilterKind("Status"), "choice");
  assert.equal(inferTableFilterKind("Voucher Type"), "choice");
  assert.equal(inferTableFilterKind("Amount"), null);
});

test("isTableDateWithinRange compares displayed dates inclusively", () => {
  assert.equal(isTableDateWithinRange("31-01-2026", "2026-01-01", "2026-01-31"), true);
  assert.equal(isTableDateWithinRange("2026-01-31T23:59:00", "2026-01-01", "2026-01-31"), true);
  assert.equal(isTableDateWithinRange("01-02-2026", "2026-01-01", "2026-01-31"), false);
  assert.equal(isTableDateWithinRange("INV-001", "2026-01-01", ""), false);
});

test("compareTableText sorts accounting negatives and currency amounts numerically", () => {
  assert.ok(compareTableText("(1,250)", "500", "asc") < 0);
  assert.ok(compareTableText("Rs. 900", "Rs. 1,250", "asc") < 0);
});

test("compareTableText sorts document codes naturally", () => {
  assert.ok(compareTableText("INV-2", "INV-10", "asc") < 0);
});

test("tableNodeText reads text props from display components used in table cells", () => {
  const highlighted = createElement("mark", { text: "CHQ-10" });
  const nested = createElement("span", { children: ["Cheque ", highlighted] });
  assert.equal(tableNodeText(highlighted), "CHQ-10");
  assert.equal(tableNodeText(nested).replace(/\s+/g, " ").trim(), "Cheque CHQ-10");
});

test("compareTableText places empty and dash placeholders at the bottom", () => {
  assert.ok(compareTableText("—", "14-12-2026", "asc") > 0);
  assert.ok(compareTableText("—", "14-12-2026", "desc") > 0);
  assert.ok(compareTableText("1,250", "", "asc") < 0);
  assert.ok(compareTableText("1,250", "", "desc") < 0);
  assert.equal(compareTableText("—", "", "asc"), 0);
});
