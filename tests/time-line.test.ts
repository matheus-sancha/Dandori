import { expect, test } from "vitest";
import { layOutTimeLine, type Zoom } from "../src/app/(app)/projects/[projectId]/gantt/time-line.ts";

const layOut = (start: string, finish: string, zoom: Zoom, today = start) => layOutTimeLine([{ start, finish }], zoom, today);

test.each<[Zoom, string[], number]>([
  ["day", ["30/12", "31/12", "01/01"], 0],
  // December 30, 2026 is a Wednesday, and the week starts on Monday.
  ["week", ["28/12/26", "04/01/27", "11/01/27"], 2],
  ["month", ["December 2026", "January 2027", "February 2027"], 29],
])("a time line in columns of a %s starts with the whole one that the first day is in", (zoom, labels, daysBefore) => {
  const { columns, dayWidth, place } = layOut("2026-12-30", "2027-01-02", zoom);
  expect(columns.slice(0, 3).map(({ label }) => label)).toEqual(labels);
  expect(columns[0]).toMatchObject({ left: 0, isCurrent: true });
  expect(place("2026-12-30")).toBe(daysBefore * dayWidth);
  expect(place("2027-01-01") - place("2026-12-30")).toBe(2 * dayWidth);
});

test("a time line ends after the last day, and the columns fill it without a gap", () => {
  const { columns, width, dayWidth, place } = layOut("2026-02-10", "2028-03-05", "month");
  expect(columns.at(-1)).toMatchObject({ day: "2028-03-01", left: place("2028-03-01") });
  expect(width).toBe(place("2028-04-01"));
  expect(columns.map(({ left }, index) => (columns[index + 1]?.left ?? width) - left).slice(0, 3)).toEqual([28, 31, 30].map((days) => days * dayWidth));
});

test("today is on the time line of a project that is close to it, and not of one that is far away", () => {
  expect(layOut("2026-06-20", "2026-06-25", "day", "2026-06-10")).toMatchObject({ hasToday: true });
  expect(layOut("2026-06-20", "2026-06-25", "day", "2026-06-10").columns[0]).toMatchObject({ day: "2026-06-10", isCurrent: true });
  expect(layOut("2026-01-01", "2026-06-01", "day", "2026-06-20").hasToday).toBe(true);
  const far = layOut("2027-06-20", "2027-06-25", "day", "2026-06-10");
  expect(far.hasToday).toBe(false);
  expect(far.columns[0]).toMatchObject({ day: "2027-06-20", isCurrent: false });
});
