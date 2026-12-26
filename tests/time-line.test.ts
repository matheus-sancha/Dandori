import { expect, test } from "vitest";
import { drawLink, findBarAt } from "../src/app/(app)/projects/[projectId]/gantt/link-path.ts";
import { layOutTimeLine, type Zoom } from "../src/app/(app)/projects/[projectId]/gantt/time-line.ts";

const layOut = (start: string, finish: string, zoom: Zoom, today = start) => layOutTimeLine([{ start, finish }], zoom, today);

test.each<[Zoom, string[], number]>([
  ["day", ["30/12", "31/12", "01/01"], 0],
  // December 30, 2026 is a Wednesday, and the week starts on Monday.
  ["week", ["28/12/26", "04/01/27", "11/01/27"], 2],
  ["month", ["December 2026", "January 2027", "February 2027"], 29],
  ["quarter", ["Oct to Dec 2026", "Jan to Mar 2027", "Apr to Jun 2027"], 90],
])("a time line in columns of a %s starts with the whole one that the first day is in", (zoom, labels, daysBefore) => {
  const { columns, dayWidth, place } = layOut("2026-12-30", "2027-01-02", zoom);
  expect(columns.slice(0, 3).map(({ label }) => label)).toEqual(labels);
  expect(columns[0]).toMatchObject({ left: 12, isCurrent: true });
  expect(place("2026-12-30")).toBe(12 + daysBefore * dayWidth);
  expect(place("2027-01-01") - place("2026-12-30")).toBe(2 * dayWidth);
});

test("a time line ends after the last day, and the columns fill it without a gap", () => {
  const { columns, width, dayWidth, place } = layOut("2026-02-10", "2028-03-05", "month");
  expect(columns.at(-1)).toMatchObject({ day: "2028-03-01", left: place("2028-03-01") });
  expect(width).toBe(place("2028-04-01"));
  expect(columns.map(({ left }, index) => (columns[index + 1]?.left ?? width) - left).slice(0, 3)).toEqual([28, 31, 30].map((days) => days * dayWidth));
  // 2028 is a leap year.
  const quarters = layOut("2027-11-30", "2030-03-31", "quarter");
  expect(quarters.columns.slice(0, 6).map(({ day }) => day)).toEqual(["2027-10-01", "2028-01-01", "2028-04-01", "2028-07-01", "2028-10-01", "2029-01-01"]);
  expect(quarters.columns.slice(1, 4).map(({ left }, index) => (left - quarters.columns[index]!.left) / quarters.dayWidth)).toEqual([92, 91, 91]);
});

test("today is on the time line of a project that is close to it, and not of one that is far away", () => {
  expect(layOut("2026-06-20", "2026-06-25", "day", "2026-06-10")).toMatchObject({ hasToday: true });
  expect(layOut("2026-06-20", "2026-06-25", "day", "2026-06-10").columns[0]).toMatchObject({ day: "2026-06-10", isCurrent: true });
  expect(layOut("2026-01-01", "2026-06-01", "day", "2026-06-20").hasToday).toBe(true);
  const far = layOut("2027-06-20", "2027-06-25", "day", "2026-06-10");
  expect(far.hasToday).toBe(false);
  expect(far.columns[0]).toMatchObject({ day: "2027-06-20", isCurrent: false });
});

test("a date that is years away doesn't make a column for every day until then", () => {
  const { columns, width } = layOut("2026-06-01", "9999-12-31", "day");
  expect(columns).toHaveLength(3653);
  expect(columns.at(-1)!.day).toBe("2036-05-31");
  expect(width).toBe(12 + 3653 * 40);
});

test.each<Zoom>(["day", "week", "month", "quarter"])("a finish after the last day that can be written ends the time line too, in columns of a %s", (zoom) => {
  // What the Scheduler gives for two days from 9999-12-31.
  expect(layOut("9999-12-31", "+010000-01", zoom, "2026-06-01").columns.length).toBeLessThanOrEqual(3653);
});

/* The first bar is in the second row, so its middle is at 60, and bars are 18 high. */
const from = { left: 100, right: 200, row: 1 };

test.each([
  ["down into the top of a later bar", { left: 260, right: 300, row: 3 }, "M200 60H266V131"],
  ["up into the bottom of a bar above it", { left: 260, right: 300, row: 0 }, "M200 60H266V29"],
  ["down into the middle of a bar that is only a few pixels wide", { left: 200, right: 206, row: 2 }, "M200 60H203V91"],
  ["back between the rows to a bar that starts before it ends", { left: 160, right: 300, row: 3 }, "M200 60h6v20H166V131"],
])("a Finish to Start link leads from the end of a bar %s", (_, to, path) => {
  expect(drawLink({ type: "Finish to Start" }, from, to)).toBe(path);
});

test("a Start to Start link leads around the earlier start into the start of the other bar", () => {
  expect(drawLink({ type: "Start to Start" }, from, { left: 140, right: 180, row: 2 })).toBe("M100 60H94V100H140");
  expect(drawLink({ type: "Start to Start" }, from, { left: 40, right: 80, row: 0 })).toBe("M100 60H34V20H40");
});

test("a place on the time line belongs to the bar in its row, also a little beside it", () => {
  const bars = new Map([["A", { left: 100, right: 106, row: 0 }], ["B", { left: 100, right: 200, row: 1 }]]);
  expect([88, 103, 118].map((x) => findBarAt(bars, { x, y: 39 }))).toEqual(["A", "A", "A"]);
  expect([87, 119].map((x) => findBarAt(bars, { x, y: 39 }))).toEqual([null, null]);
  expect(findBarAt(bars, { x: 119, y: 40 })).toBe("B");
  expect(findBarAt(bars, { x: 119, y: 80 })).toBeNull();
});
