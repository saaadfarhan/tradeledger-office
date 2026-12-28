import type { Item } from "../types.ts";

export type RateListCategory = {
  key: string;
  name: string;
  items: Item[];
};

export type RateListBrand = {
  key: string;
  name: string;
  categories: RateListCategory[];
};

export type RateListFilters = {
  brand: string;
  category: string;
  item: string;
};

const compareNames = (left: string, right: string) =>
  left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" });

export function buildRateListHierarchy(items: Item[]): RateListBrand[] {
  const brands = new Map<
    string,
    { name: string; categories: Map<string, RateListCategory> }
  >();
  for (const item of items) {
    const itemBrands = [
      ...new Set((item.brands ?? []).map((name) => name.trim()).filter(Boolean)),
    ];
    const itemCategories = [
      ...new Set(
        (item.categories ?? []).map((name) => name.trim()).filter(Boolean),
      ),
    ];
    const brandNames = itemBrands.length ? itemBrands : [""];
    const categoryNames = itemCategories.length ? itemCategories : [""];
    for (const brandName of brandNames) {
      const brandKey = brandName.toLocaleLowerCase();
      let brand = brands.get(brandKey);
      if (!brand) {
        brand = { name: brandName || "No brand", categories: new Map() };
        brands.set(brandKey, brand);
      }
      for (const categoryName of categoryNames) {
        const categoryKey = categoryName.toLocaleLowerCase();
        let category = brand.categories.get(categoryKey);
        if (!category) {
          category = {
            key: `category:${encodeURIComponent(brandKey || "∅")}:${encodeURIComponent(categoryKey || "∅")}`,
            name: categoryName || "No category",
            items: [],
          };
          brand.categories.set(categoryKey, category);
        }
        if (
          !category.items.some((candidate) => candidate.code === item.code)
        ) {
          category.items.push(item);
        }
      }
    }
  }
  return [...brands.entries()]
    .map(([brandKey, brand]) => ({
      key: `brand:${encodeURIComponent(brandKey || "∅")}`,
      name: brand.name,
      categories: [...brand.categories.values()]
        .map((category) => ({
          ...category,
          items: [...category.items].sort(
            (left, right) =>
              compareNames(left.description, right.description) ||
              compareNames(left.code, right.code),
          ),
        }))
        .sort((left, right) => compareNames(left.name, right.name)),
    }))
    .sort((left, right) => compareNames(left.name, right.name));
}

export function filterRateListHierarchy(
  hierarchy: RateListBrand[],
  filters: RateListFilters,
): RateListBrand[] {
  const brandNeedle = filters.brand.trim().toLocaleLowerCase();
  const categoryNeedle = filters.category.trim().toLocaleLowerCase();
  const itemNeedle = filters.item.trim().toLocaleLowerCase();
  if (!brandNeedle && !categoryNeedle && !itemNeedle) return hierarchy;
  return hierarchy.flatMap((brand) => {
    if (
      brandNeedle &&
      !brand.name.toLocaleLowerCase().includes(brandNeedle)
    ) {
      return [];
    }
    const categories = brand.categories.flatMap((category) => {
      if (
        categoryNeedle &&
        !category.name.toLocaleLowerCase().includes(categoryNeedle)
      ) {
        return [];
      }
      if (!itemNeedle) return [category];
      const items = category.items.filter((item) =>
        `${item.description} ${item.code}`
          .toLocaleLowerCase()
          .includes(itemNeedle),
      );
      return items.length ? [{ ...category, items }] : [];
    });
    return categories.length ? [{ ...brand, categories }] : [];
  });
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

export function netRateFromDiscount(
  baseRate: number,
  discountPercent: number,
): number {
  const base = Math.round(Number.isFinite(baseRate) ? baseRate : 0);
  const percent = clamp(
    Number.isFinite(discountPercent) ? discountPercent : 0,
    0,
    100,
  );
  return Math.max(0, base - Math.round((base * percent) / 100));
}

export function discountPercentFromNetRate(
  baseRate: number,
  netRate: number,
): number {
  const base = Math.round(Number.isFinite(baseRate) ? baseRate : 0);
  if (base <= 0) return 0;
  const net = clamp(
    Math.round(Number.isFinite(netRate) ? netRate : 0),
    0,
    base,
  );
  return ((base - net) / base) * 100;
}
