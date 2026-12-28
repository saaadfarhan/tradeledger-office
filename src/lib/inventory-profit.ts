import type { Challan, Item, StockMovement } from "../types.ts";

type Lot = { qty: number; cost: number };

/**
 * FIFO cost of SALE stock movements dated inside the period. Matches the lot
 * costing used by Stock Valuation and the Yearly Report stock-by-brand totals.
 */
export function buildFifoCostOfSales(
  movements: StockMovement[],
  challans: Challan[],
  items: Item[],
  from: string,
  to: string,
): number {
  if (!from || !to) return 0;
  const sorted = movements
    .filter((movement) => movement.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const queues = new Map<string, Lot[]>();
  const transferCosts = new Map<string, number>();
  let costOfSales = 0;

  for (const movement of sorted) {
    const key = `${movement.itemCode}\u0000${movement.location}`;
    const queue = queues.get(key) ?? [];
    queues.set(key, queue);
    if (movement.quantity > 0) {
      const sourceChallan = challans.find(
        (challan) => challan.number === movement.document,
      );
      const sourceLine = sourceChallan?.lines.find(
        (line) => line.itemCode === movement.itemCode,
      );
      const item = items.find((record) => record.code === movement.itemCode);
      const transferKey = `${movement.document}\u0000${movement.itemCode}`;
      const cost =
        movement.rate > 0
          ? movement.rate
          : movement.type === "TRANSFER IN"
            ? (transferCosts.get(transferKey) ?? item?.purchaseRate ?? 0)
            : (sourceLine?.purchaseRate ??
              sourceLine?.rate ??
              item?.purchaseRate ??
              0);
      queue.push({ qty: movement.quantity, cost });
    } else if (
      movement.quantity < 0 &&
      (movement.type === "SALE" || movement.type === "TRANSFER OUT")
    ) {
      let remaining = Math.abs(movement.quantity);
      let total = 0;
      const usedTotal = { qty: 0, amount: 0 };
      for (const lot of queue) {
        const take = Math.min(lot.qty, remaining);
        if (take <= 1e-8) break;
        lot.qty -= take;
        remaining -= take;
        usedTotal.qty += take;
        usedTotal.amount += take * lot.cost;
        total += take * lot.cost;
        if (remaining <= 1e-8) break;
      }
      if (movement.type === "TRANSFER OUT" && usedTotal.qty > 1e-8) {
        transferCosts.set(
          `${movement.document}\u0000${movement.itemCode}`,
          usedTotal.amount / usedTotal.qty,
        );
      } else if (
        movement.type === "SALE" &&
        movement.date >= from &&
        movement.date <= to
      ) {
        costOfSales += total;
      }
    }
  }

  return costOfSales;
}
