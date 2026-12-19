import type { Challan, ChallanLine, Item } from "../types.ts";

type SalePurchaseRateInput = {
  line?: Pick<ChallanLine, "rate" | "purchaseRate"> & { itemCode?: string };
  item?: Item;
  purchaseChallans?: Challan[];
  saleDate?: string;
};

function latestPurchaseRate(
  itemCode: string,
  purchaseChallans: Challan[],
  saleDate?: string,
) {
  if (!itemCode) return 0;
  let bestDate = "";
  let bestNumber = "";
  let bestLine = -1;
  let bestRate = 0;

  for (const challan of purchaseChallans) {
    if (challan.type !== "PURCHASE") continue;
    if (saleDate && challan.date > saleDate) continue;
    challan.lines.forEach((line, index) => {
      if (line.itemCode !== itemCode) return;
      const rate = Number(line.purchaseRate) || 0;
      if (rate <= 0) return;
      const lineNumber = Number(line.lineNumber ?? index + 1);
      const isLater =
        challan.date > bestDate ||
        (challan.date === bestDate &&
          (challan.number > bestNumber ||
            (challan.number === bestNumber && lineNumber >= bestLine)));
      if (!isLater) return;
      bestDate = challan.date;
      bestNumber = challan.number;
      bestLine = lineNumber;
      bestRate = rate;
    });
  }

  return bestRate;
}

export function resolveSalePurchaseRate({
  line,
  item,
  purchaseChallans = [],
  saleDate,
}: SalePurchaseRateInput) {
  const stored = Number(line?.purchaseRate) || 0;
  const lineRate = Number(line?.rate) || 0;
  const rateList = Number(item?.purchaseRate) || 0;

  // A stored value equal to the list/sale rate was copied from the pricing
  // columns by older sale posting code, so it is not a real purchase cost.
  if (stored > 0 && stored !== rateList && stored !== lineRate) return stored;

  const itemPurchaseRate = Number(item?.itemRate) || 0;
  if (itemPurchaseRate > 0) return itemPurchaseRate;

  const historicalRate = latestPurchaseRate(
    item?.code || line?.itemCode || "",
    purchaseChallans,
    saleDate,
  );
  if (historicalRate > 0) return historicalRate;

  if (stored > 0 && stored !== lineRate) return stored;
  return rateList > 0 ? rateList : 0;
}
