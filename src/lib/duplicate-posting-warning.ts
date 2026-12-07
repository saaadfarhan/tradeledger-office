import type { Challan, Cheque, Voucher } from "@/types";

const amountsMatch = (left: number, right: number) =>
  Number.isFinite(left) && Number.isFinite(right) && Math.abs(left - right) <= 1e-8;

/** Returns advisory-only matches; callers must continue saving the voucher. */
export function duplicatePostingWarnings(
  voucher: Voucher,
  challans: Challan[],
  cheques: Cheque[],
): string[] {
  if (!["VOUCHER", "JOURNAL VOUCHER"].includes(voucher.type)) return [];
  const warnings = new Set<string>();
  for (const line of voucher.lines) {
    const lineAmount = line.debit || line.credit;
    if (!(lineAmount > 0)) continue;
    for (const challan of challans) {
      if (
        challan.date === voucher.date &&
        challan.party === line.accountCode &&
        (amountsMatch(line.debit, challan.total) || amountsMatch(line.credit, challan.total))
      ) {
        warnings.add(`This voucher may duplicate challan ${challan.number} for the same party, date, and amount.`);
      }
    }
    for (const cheque of cheques) {
      if (
        cheque.status === "CLEARED" &&
        cheque.party === line.accountCode &&
        cheque.clearedDate === voucher.date &&
        (amountsMatch(line.debit, cheque.amount) || amountsMatch(line.credit, cheque.amount))
      ) {
        warnings.add(`This voucher may duplicate cleared cheque ${cheque.number} for the same party, date, and amount.`);
      }
    }
  }
  return [...warnings];
}
