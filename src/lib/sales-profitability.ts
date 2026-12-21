import type { Challan, Item } from "../types.ts";
import { resolveSalePurchaseRate } from "./sale-purchase-rate.ts";

export function buildSalesProfitabilityRows(
  challans: Challan[],
  items: Item[],
  from: string,
  to: string,
): Array<Record<string, string | number>> {
  return challans
    .filter((challan) => challan.type === "SALE" && (!from || challan.date >= from) && (!to || challan.date <= to))
    .map((challan) => {
      const totals = challan.lines.reduce((sum, line) => {
        const item = items.find((record) => record.code === line.itemCode);
        const purchaseRate = resolveSalePurchaseRate({
          line,
          item,
          purchaseChallans: challans,
          saleDate: challan.date,
        });
        const purchaseAmount = purchaseRate * line.quantity;
        const saleAmount = Number(line.amount) || 0;
        return {
          purchaseAmount: sum.purchaseAmount + purchaseAmount,
          saleAmount: sum.saleAmount + saleAmount,
        };
      }, { purchaseAmount: 0, saleAmount: 0 });
      const profit = totals.saleAmount - totals.purchaseAmount;
      return {
        Date: challan.date,
        "Ref #": challan.number,
        "Purchase amount": totals.purchaseAmount,
        "Sale amount": totals.saleAmount,
        Profit: profit,
        "Profit %": totals.purchaseAmount ? profit * 100 / totals.purchaseAmount : 0,
      };
    })
    .sort((a, b) => String(a.Date).localeCompare(String(b.Date)) || String(a["Ref #"]).localeCompare(String(b["Ref #"]), undefined, { numeric: true }));
}
