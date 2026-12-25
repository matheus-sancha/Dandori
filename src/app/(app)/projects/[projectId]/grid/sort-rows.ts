/** What a row is sorted by, or null when it has nothing there. */
export type SortValue = string | number | null;

const words = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Sorts rows by one of their values. Those without one come last both ways, and equal ones keep their order. */
export function sortRows<Row>(rows: Row[], valueOf: (row: Row) => SortValue, isReversed: boolean): Row[] {
  const direction = isReversed ? -1 : 1;
  return rows
    .map((row) => ({ row, value: valueOf(row) }))
    .sort(({ value: a }, { value: b }) => {
      if (a === null || b === null) return Number(a === null) - Number(b === null);
      return direction * (typeof a === "number" && typeof b === "number" ? a - b : words.compare(String(a), String(b)));
    })
    .map(({ row }) => row);
}
