import { expect, test } from "vitest";
import { measureStrip, placeLabels } from "../src/app/(app)/projects/[projectId]/overview/strip.ts";

/* Where the milestones and their names go on the Overview's strip. */

test("a day's place on the strip is how far it is between the first and the last one", () => {
  const placeOf = measureStrip(["2026-06-05", "2026-06-01", "2026-06-11"]);
  expect(["2026-06-01", "2026-06-05", "2026-06-06", "2026-06-11"].map(placeOf)).toEqual([0, 0.4, 0.5, 1]);
  expect(measureStrip(["2026-06-01", "2026-06-01"])("2026-06-01")).toBe(0.5);
});

test("a label goes to the first lane where it covers no other one", () => {
  // These need 56 pixels each and 12 between them. In the second half a label ends at its mark.
  const marks = (...places: number[]) => places.map((place) => ({ title: "Doors", place }));
  expect(placeLabels(marks(0, 0.2, 1), 600)).toEqual([0, 0, 0]);
  expect(placeLabels(marks(0, 0.1, 0.2), 600)).toEqual([0, 1, 0]);
  expect(placeLabels(marks(0, 0.05, 0.1, 0.12), 600)).toEqual([0, 1, 2, 0]);
  expect(placeLabels(marks(0.5, 0.51), 600)).toEqual([0, 1]);
  expect(placeLabels(marks(0.4, 0.8), 300)).toEqual([0, 1]);
  // A long title is cut off, so it takes no more than 140 pixels.
  const long = { title: "The mayor opens the renovated playground", place: 0 };
  expect(placeLabels([long, { title: "Doors", place: 0.26 }], 600)).toEqual([0, 0]);
  expect(placeLabels([long, { title: "Doors", place: 0.25 }], 600)).toEqual([0, 1]);
});
