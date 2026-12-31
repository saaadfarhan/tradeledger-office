import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_WHATSAPP_SHARE_MESSAGE_LENGTH,
  buildWhatsAppShareMessage,
  buildWhatsAppWebUrl,
} from "./whatsapp-share.ts";

test("builds a readable document summary with figures and table rows", () => {
  const message = buildWhatsAppShareMessage({
    company: { name: "Acme Traders" },
    title: "Sale Challan",
    subtitle: "Order 14",
    reportFilters: ["Challan No: SC-0001", "Date: 31-12-2026"],
    challan: {
      number: "SC-0001",
      date: "2026-12-31",
      party: "ABC Store",
      partyLabel: "Customer",
      location: "Main",
    },
    summaryFigures: [{ label: "Grand total", value: "12,500" }],
    totalDetails: [{ label: "Add on", value: "500" }],
    total: "13,000",
    columns: ["Item", "Qty"],
    rows: [
      ["Pencil", "10"],
      ["Pen", "5"],
    ],
  });

  assert.match(message, /^\*Acme Traders\*/);
  assert.match(message, /\*Sale Challan\*/);
  assert.match(message, /Order 14/);
  assert.match(message, /Customer: ABC Store/);
  assert.match(message, /Challan No: SC-0001/);
  assert.match(message, /Grand total: 12,500/);
  assert.match(message, /Add on: 500/);
  assert.match(message, /\*Total:\* 13,000/);
  assert.match(message, /\*Item \| Qty\*/);
  assert.match(message, /Pencil \| 10/);
  assert.match(message, /Pen \| 5/);
});

test("works without company or table rows", () => {
  const message = buildWhatsAppShareMessage({ title: "Rate List" });
  assert.equal(message, "*Rate List*");
});

test("caps long row lists and reports the omitted row count", () => {
  const rows = Array.from({ length: 200 }, (_, index) => [
    `Item ${index + 1}`,
    "Long description ".repeat(4),
  ]);
  const message = buildWhatsAppShareMessage({
    title: "Rate List",
    columns: ["Item", "Description"],
    rows,
  });

  assert.ok(message.length <= MAX_WHATSAPP_SHARE_MESSAGE_LENGTH);
  assert.match(message, /… and \d+ more rows?$/);
  assert.doesNotMatch(message, /Item 200/);
});

test("caps oversized headers", () => {
  const message = buildWhatsAppShareMessage({
    title: "Header ".repeat(1000),
  });
  assert.ok(message.length <= MAX_WHATSAPP_SHARE_MESSAGE_LENGTH);
  assert.match(message, /\(truncated\)$/);
});

test("builds an encoded WhatsApp Web share URL", () => {
  const message = "*Acme*\nSale Challan\nItem | Qty\nPen & Pencil | 5";
  const url = buildWhatsAppWebUrl(message);
  assert.ok(url.startsWith("https://web.whatsapp.com/send?text="));
  const parsed = new URL(url);
  assert.equal(parsed.origin, "https://web.whatsapp.com");
  assert.equal(parsed.pathname, "/send");
  assert.equal(parsed.searchParams.get("text"), message);
});
