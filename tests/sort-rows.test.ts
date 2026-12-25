import { expect, test } from "vitest";
import { sortRows, type SortValue } from "../src/app/(app)/projects/[projectId]/grid/sort-rows.ts";

const sort = (values: SortValue[], isReversed = false) => sortRows(values, (value) => value, isReversed);

test("what has no value comes last both ways", () => {
  expect(sort([3, null, 1, 2])).toEqual([1, 2, 3, null]);
  expect(sort([3, null, 1, 2], true)).toEqual([3, 2, 1, null]);
});

test("words are sorted as people do, and numbers in them count", () => {
  expect(sort(["stall 10", "Älteste", "Stall 2", "bank"])).toEqual(["Älteste", "bank", "Stall 2", "stall 10"]);
  expect(sort([10, 9, 100])).toEqual([9, 10, 100]);
});

test("equal rows keep their order both ways", () => {
  const rows = [["a", 1], ["b", 2], ["c", 1]] as const;
  const titles = (isReversed: boolean) => sortRows([...rows], ([, value]) => value, isReversed).map(([title]) => title);
  expect(titles(false)).toEqual(["a", "c", "b"]);
  expect(titles(true)).toEqual(["b", "a", "c"]);
});
