import { writeViewAddress, type OpenTaskAddress } from "../task-address";

/** What the Grid can be sorted by, in the order of its columns. */
export const columnKeys = [
  "title",
  "status",
  "assignees",
  "start",
  "finish",
  "progress",
  "bucket",
  "priority",
  "duration",
  "earliest-start",
  "deadline",
  "reviewer",
  "tags",
  "actual-start",
  "actual-finish",
] as const;
export type ColumnKey = (typeof columnKeys)[number];

/** What the Grid shows. It starts with the main columns, and the task that starts first on top. */
export type Shown = {
  sort: ColumnKey;
  isReversed: boolean;
  hasAllColumns: boolean;
};

export const readShown = ({ sort, order, columns }: Record<string, unknown>): Shown => ({
  sort: columnKeys.find((key) => key === sort) ?? "start",
  isReversed: order === "reversed",
  hasAllColumns: columns === "all",
});

/** Where the Grid is, with what it shows and the task that is open. */
export const writeGridAddress = (path: string, { sort, isReversed, hasAllColumns, ...open }: Shown & OpenTaskAddress) =>
  writeViewAddress(path, {
    sort: sort === "start" ? undefined : sort,
    order: isReversed ? "reversed" : undefined,
    columns: hasAllColumns ? "all" : undefined,
    ...open,
  });
