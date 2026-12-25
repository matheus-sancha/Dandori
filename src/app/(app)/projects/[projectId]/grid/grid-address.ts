import { readHeldBy, type HeldBy } from "../held-by";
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
  "sprint",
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
  /** Whose tasks it is limited to. */
  held?: HeldBy;
};

export const readShown = ({ sort, order, columns, held }: Record<string, unknown>): Shown => ({
  sort: columnKeys.find((key) => key === sort) ?? "start",
  isReversed: order === "reversed",
  hasAllColumns: columns === "all",
  held: readHeldBy(held),
});

/** Where the Grid is, with what it shows and the task that is open. */
export const writeGridAddress = (path: string, { sort, isReversed, hasAllColumns, ...others }: Shown & OpenTaskAddress) =>
  writeViewAddress(path, {
    sort: sort === "start" ? undefined : sort,
    order: isReversed ? "reversed" : undefined,
    columns: hasAllColumns ? "all" : undefined,
    ...others,
  });
