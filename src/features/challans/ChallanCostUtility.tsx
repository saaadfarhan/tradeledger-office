import { useMemo, useState } from "react";
import type { Item } from "@/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Field,
  FormSelect,
  PakistaniNumberInput,
  SearchableItemSelect,
} from "@/components/forms/Fields";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field as UiField, FieldLabel } from "@/components/ui/field";
import { formatMoney as money } from "@/lib/formatters";

type ChallanType = "PURCHASE" | "SALE";
type UtilityLine = {
  itemCode: string;
  brand: string;
  category: string;
  quantity: string;
  rate: number;
  discountPercent: string;
  discountAmount: number;
  netRate: number | "";
};

const emptyLine = (): UtilityLine => ({
  itemCode: "",
  brand: "",
  category: "",
  quantity: "",
  rate: 0,
  discountPercent: "",
  discountAmount: 0,
  netRate: "",
});

export function ChallanCostUtility({
  open,
  onOpenChange,
  items,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: Item[];
}) {
  const [type, setType] = useState<ChallanType>("PURCHASE");
  const [lines, setLines] = useState<UtilityLine[]>([emptyLine()]);
  const [addOn, setAddOn] = useState("");
  const [reduction, setReduction] = useState("");
  const brandOptions = [...new Set(items.flatMap((item) => item.brands))]
    .sort((left, right) => left.localeCompare(right))
    .map((brand) => ({ value: brand, label: brand }));

  const updateLine = (index: number, updates: Partial<UtilityLine>) => {
    setLines((current) => current.map((line, lineIndex) => {
      if (lineIndex !== index) return line;
      const next = { ...line, ...updates };
      const baseRate = Math.round(next.rate);
      const quantity = Number(next.quantity) || 0;
      const netRate = next.netRate === ""
        ? baseRate
        : baseRate === 0
          ? Math.max(0, next.netRate)
          : Math.min(baseRate, Math.max(0, next.netRate));
      if (Object.hasOwn(updates, "itemCode")) {
        const item = items.find((candidate) => candidate.code === next.itemCode);
        next.rate = item
          ? Math.round(type === "SALE"
            ? (item.saleRate ?? item.itemRate ?? item.purchaseRate)
            : item.purchaseRate)
          : 0;
        next.discountPercent = item ? "0" : "";
        next.discountAmount = 0;
        next.netRate = item ? next.rate : "";
      } else if (Object.hasOwn(updates, "netRate")) {
        next.netRate = updates.netRate === "" ? "" : netRate;
        if (baseRate > 0) {
          next.discountAmount = Math.max(0, Math.round(baseRate - netRate));
          next.discountPercent = String((next.discountAmount / baseRate) * 100);
        }
      } else if (Object.hasOwn(updates, "discountPercent")) {
        const percent = Math.min(100, Math.max(0, Number(next.discountPercent) || 0));
        next.discountPercent = String(percent);
        next.discountAmount = Math.round((baseRate * percent) / 100);
        if (baseRate > 0) next.netRate = quantity > 0 ? Math.max(0, baseRate - next.discountAmount) : baseRate;
      } else if (Object.hasOwn(updates, "quantity")) {
        if (baseRate > 0) {
          const percent = Math.min(100, Math.max(0, Number(next.discountPercent) || 0));
          const calculatedRate = next.netRate === ""
            ? Math.max(0, baseRate - Math.round((baseRate * percent) / 100))
            : netRate;
          next.netRate = calculatedRate;
          next.discountAmount = Math.max(0, Math.round(baseRate - calculatedRate));
          next.discountPercent = String((next.discountAmount / baseRate) * 100);
        }
      }
      return next;
    }));
  };

  const lineAmounts = useMemo(() => lines.map((line) => {
    const quantity = Number(line.quantity) || 0;
    const baseRate = Math.round(line.rate);
    const netRate = line.netRate === ""
      ? baseRate
      : baseRate === 0
        ? Math.max(0, line.netRate)
        : Math.min(baseRate, Math.max(0, line.netRate));
    return Math.max(0, Math.round((quantity * netRate + Number.EPSILON) * 100) / 100);
  }), [lines]);
  const subtotal = lineAmounts.reduce((sum, amount) => sum + amount, 0);
  const finalTotal = subtotal + (Number(addOn) || 0) - (Number(reduction) || 0);
  const invalidAdjustment = Number(addOn) < 0 || Number(reduction) < 0 || finalTotal < 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] w-[min(98vw,90rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
        <DialogHeader className="shrink-0 border-b px-6 py-5">
          <DialogTitle>Final cost checker</DialogTitle>
          <DialogDescription>
            Estimate challan line totals and adjustments. This utility does not save or change office data.
          </DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto px-6 py-5">
          <div className="flex gap-2">
            {(["PURCHASE", "SALE"] as const).map((value) => (
              <Button key={value} type="button" variant={type === value ? "default" : "outline"} onClick={() => {
                setType(value);
                setLines((current) => current.map((line) => {
                  const item = items.find((candidate) => candidate.code === line.itemCode);
                  if (!item) return line;
                  const rate = Math.round(value === "SALE" ? (item.saleRate ?? item.itemRate ?? item.purchaseRate) : item.purchaseRate);
                  return { ...line, rate, discountAmount: 0, discountPercent: "0", netRate: rate };
                }));
              }}>
                {value === "PURCHASE" ? "Purchase rates" : "Sale rates"}
              </Button>
            ))}
          </div>
          <div className="grid gap-4">
            {lines.map((line, index) => (
              <section key={index} className="grid gap-3 rounded-[2px] border border-border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-sm">Line {index + 1}</strong>
                  <div className="flex gap-2">
                    {lines.length > 1 && <Button type="button" variant="ghost" size="sm" onClick={() => setLines((current) => current.filter((_, rowIndex) => rowIndex !== index))}>Remove</Button>}
                  </div>
                </div>
                <div className="overflow-x-auto pb-1">
                <div className="grid min-w-[74rem] grid-cols-[minmax(7rem,1fr)_minmax(7rem,1fr)_minmax(10rem,1.5fr)_5rem_6rem_6rem_5rem_6rem_6.5rem] gap-1.5 **:data-[slot=field-label]:whitespace-nowrap">
                      <Field label="Brand" id={`cost-brand-${index}`}>
                        <FormSelect
                          id={`cost-brand-${index}`}
                          value={line.brand}
                          onChange={(brand) => updateLine(index, { brand, category: "", itemCode: "" })}
                          options={brandOptions}
                          placeholder="Select brand"
                        />
                      </Field>
                      <Field label="Category" id={`cost-category-${index}`}>
                        <FormSelect
                          id={`cost-category-${index}`}
                          value={line.category}
                          onChange={(category) => updateLine(index, { category, itemCode: "" })}
                          options={[...new Set(items
                            .filter((item) => !line.brand || item.brands.includes(line.brand))
                            .flatMap((item) => item.categories))]
                            .sort((left, right) => left.localeCompare(right))
                            .map((category) => ({ value: category, label: category }))}
                          placeholder="Select category"
                        />
                      </Field>
                      <Field label="Catalog item" id={`cost-item-${index}`}>
                        <SearchableItemSelect
                          id={`cost-item-${index}`}
                          value={line.itemCode}
                          onChange={(itemCode) => updateLine(index, { itemCode })}
                          items={items.filter((item) =>
                            (!line.brand || item.brands.includes(line.brand)) &&
                            (!line.category || item.categories.includes(line.category)))}
                          placeholder="Select an item"
                          clearable
                        />
                      </Field>
                  <Field label="Quantity" id={`cost-quantity-${index}`}>
                    <Input id={`cost-quantity-${index}`} type="number" min="0" step="any" value={line.quantity} onChange={(event) => updateLine(index, { quantity: event.target.value })} />
                  </Field>
                  <UiField>
                    <FieldLabel>Rate list</FieldLabel>
                    <div className="flex h-10 items-center rounded-[2px] border border-input bg-muted/40 px-3 text-base font-medium tabular-nums">{money(line.rate)}</div>
                  </UiField>
                  <UiField>
                    <FieldLabel>Discount</FieldLabel>
                    <div className="flex h-10 items-center rounded-[2px] border border-input bg-muted/40 px-3 text-base font-medium tabular-nums">{money(line.discountAmount)}</div>
                  </UiField>
                  <Field label="Discount %" id={`cost-discount-${index}`}>
                    <Input id={`cost-discount-${index}`} type="number" min="0" max="100" step="any" value={line.discountPercent} onChange={(event) => updateLine(index, { discountPercent: event.target.value })} />
                  </Field>
                  <Field label="Net rate" id={`cost-net-rate-${index}`}>
                    <PakistaniNumberInput id={`cost-net-rate-${index}`} value={line.netRate === "" ? "" : String(line.netRate)} onChange={(value) => updateLine(index, { netRate: value === "" ? "" : Number(value) })} />
                  </Field>
                  <UiField>
                    <FieldLabel>Total</FieldLabel>
                    <div className="flex h-10 items-center rounded-[2px] border border-input bg-muted/40 px-3 text-base font-medium tabular-nums">{money(lineAmounts[index])}</div>
                  </UiField>
                </div>
                </div>
              </section>
            ))}
            <Button type="button" variant="outline" className="justify-self-start" onClick={() => setLines((current) => [...current, emptyLine()])}>Add line</Button>
          </div>
          <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-3">
            <div className="grid gap-1 text-sm"><span className="text-muted-foreground">Lines subtotal</span><strong className="tabular-nums">{money(subtotal)}</strong></div>
            <Field label="Add on" id="cost-add-on"><PakistaniNumberInput id="cost-add-on" value={addOn} onChange={setAddOn} /></Field>
            <Field label="Reduction" id="cost-reduction"><PakistaniNumberInput id="cost-reduction" value={reduction} onChange={setReduction} /></Field>
          </div>
          <div className="flex items-center justify-between border-t border-border pt-4 text-lg font-semibold">
            <span>Final total</span>
            <span className="tabular-nums">{money(finalTotal)}</span>
          </div>
          {invalidAdjustment && <p role="alert" className="text-sm text-destructive">Add on and reduction must be non-negative, and the reduction cannot exceed the total.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
