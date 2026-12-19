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
    .flatMap((challan) => challan.lines.map((line) => {
      const item = items.find((record) => record.code === line.itemCode);
      const purchaseRate = resolveSalePurchaseRate({
        line,
        item,
        purchaseChallans: challans,
        saleDate: challan.date,
      });
      const saleRate = Number(line.saleRate) || Number(line.rate) || 0;
      const purchaseAmount = purchaseRate * line.quantity;
      const profit = Number(line.amount) - purchaseAmount;
      return {
        Date: challan.date,
        "Ref #": challan.number,
        Item: item?.description ?? line.itemLabel ?? line.itemCode,
        Quantity: line.quantity,
        "Purchase rate": purchaseRate,
        "Sale rate": saleRate,
        "Purchase amount": purchaseAmount,
        Profit: profit,
        "Profit %": purchaseAmount ? profit * 100 / purchaseAmount : 0,
      };
    }))
    .sort((a, b) => String(a.Date).localeCompare(String(b.Date)) || String(a["Ref #"]).localeCompare(String(b["Ref #"]), undefined, { numeric: true }));
}
