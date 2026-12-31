import assert from "node:assert/strict";
import test from "node:test";
import {
  evaluatePaletteMath,
  fuzzyScoreText,
  parsePaletteInput,
} from "./command-palette.ts";

test("parsePaletteInput detects prefix modes and trims leading whitespace", () => {
  assert.deepEqual(parsePaletteInput("  > dark"), {
    mode: "actions",
    query: "dark",
  });
  assert.deepEqual(parsePaletteInput("@ali"), {
    mode: "accounts",
    query: "ali",
  });
  assert.deepEqual(parsePaletteInput("#copper"), {
    mode: "items",
    query: "copper",
  });
  assert.deepEqual(parsePaletteInput("/ledger"), {
    mode: "pages",
    query: "ledger",
  });
  assert.deepEqual(parsePaletteInput("= 12 * 5"), {
    mode: "calc",
    query: "12 * 5",
  });
  assert.deepEqual(parsePaletteInput("sale challan"), {
    mode: "all",
    query: "sale challan",
  });
});

test("fuzzyScoreText ranks exact, prefix, word-boundary, and subsequence matches", () => {
  const exact = fuzzyScoreText("Sale", "sale");
  const prefix = fuzzyScoreText("Sale Challan", "sale");
  const wordBoundary = fuzzyScoreText("Party Ledger", "ledg");
  const subseq = fuzzyScoreText("Purchase Challan", "pch");
  const miss = fuzzyScoreText("Purchase Challan", "xyz");

  assert.notEqual(exact, null);
  assert.notEqual(prefix, null);
  assert.notEqual(wordBoundary, null);
  assert.notEqual(subseq, null);
  assert.equal(miss, null);
  assert.ok((exact as number) < (prefix as number));
  assert.ok((prefix as number) < (wordBoundary as number));
  assert.ok((wordBoundary as number) < (subseq as number));
});

test("evaluatePaletteMath evaluates arithmetic, percentages, and commas safely", () => {
  assert.equal(evaluatePaletteMath("1042"), null);
  assert.equal(evaluatePaletteMath("alert(1)"), null);
  assert.equal(evaluatePaletteMath("10 / 0"), null);

  assert.deepEqual(evaluatePaletteMath("1,250 * 18 + 500"), {
    result: 23000,
    formatted: "23,000",
    compact: "23000",
  });

  assert.deepEqual(evaluatePaletteMath("15% of 84,000"), {
    result: 12600,
    formatted: "12,600",
    compact: "12600",
  });

  assert.deepEqual(evaluatePaletteMath("(100 + 20) / 4"), {
    result: 30,
    formatted: "30",
    compact: "30",
  });
});
