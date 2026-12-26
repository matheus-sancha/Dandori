import { expect, test } from "vitest";
import type { Recurrence } from "../src/model.ts";
import { findFirstDate, findNextDate, listDates } from "../src/recurrence.ts";
import { describeRecurrence, nameDates } from "../src/ui/recurrence-words.ts";

/* The dates that recurring tasks come back on, worked out by hand. June 1, 2026 is a Monday. */

const every = (count: number, unit: Recurrence["unit"], fields: Partial<Recurrence> = {}): Recurrence => ({
  every: count,
  unit,
  weekdays: [],
  start: "2026-06-01",
  end: null,
  ...fields,
});

/** The first dates it comes on, up to a day. */
const listUntil = (recurrence: Recurrence, last: string) => listDates(recurrence, "2020-01-01", last);

test("every day, and every few days", () => {
  expect(listUntil(every(1, "day"), "2026-06-03")).toEqual(["2026-06-01", "2026-06-02", "2026-06-03"]);
  expect(listUntil(every(10, "day"), "2026-07-01")).toEqual(["2026-06-01", "2026-06-11", "2026-06-21", "2026-07-01"]);
  expect(findNextDate(every(10, "day"), "2026-06-11")).toBe("2026-06-21");
  expect(findNextDate(every(10, "day"), "2026-06-12")).toBe("2026-06-21");
});

test("every Monday", () => {
  const mondays = every(1, "week", { weekdays: ["Monday"] });
  expect(listUntil(mondays, "2026-06-22")).toEqual(["2026-06-01", "2026-06-08", "2026-06-15", "2026-06-22"]);
  expect(findNextDate(mondays, "2026-06-17")).toBe("2026-06-22");
});

test("every 2 weeks on two weekdays, counted from the week it starts in", () => {
  const recurrence = every(2, "week", { weekdays: ["Monday", "Thursday"], start: "2026-06-03" });
  // The Monday of that first week is over by then.
  expect(findFirstDate(recurrence)).toBe("2026-06-04");
  expect(listUntil(recurrence, "2026-07-02")).toEqual(["2026-06-04", "2026-06-15", "2026-06-18", "2026-06-29", "2026-07-02"]);
  expect(findFirstDate(every(1, "week", { weekdays: ["Sunday"] }))).toBe("2026-06-07");
  expect(findFirstDate(every(2, "week", { weekdays: ["Monday"], start: "2026-06-07" }))).toBe("2026-06-15");
});

test("every month on day 31, which is the last day of a shorter month", () => {
  const recurrence = every(1, "month", { start: "2027-12-31" });
  expect(listUntil(recurrence, "2028-05-31")).toEqual(["2027-12-31", "2028-01-31", "2028-02-29", "2028-03-31", "2028-04-30", "2028-05-31"]);
  expect(findNextDate(recurrence, "2028-02-28")).toBe("2028-02-29");
  expect(listUntil(every(3, "month", { start: "2026-11-15" }), "2027-08-15")).toEqual(["2026-11-15", "2027-02-15", "2027-05-15", "2027-08-15"]);
});

test("nothing comes after the end, which can be a date itself", () => {
  expect(listUntil(every(1, "day", { end: "2026-06-02" }), "2026-06-30")).toEqual(["2026-06-01", "2026-06-02"]);
  expect(findNextDate(every(1, "month", { end: "2026-06-30" }), "2026-06-01")).toBeNull();
  expect(findFirstDate(every(1, "week", { weekdays: ["Friday"], end: "2026-06-04" }))).toBeNull();
});

test("how often it comes is said in words", () => {
  const say = (...given: Parameters<typeof every>) => describeRecurrence(every(...given));
  expect(say(1, "day")).toBe("every day");
  expect(say(3, "day", { end: "2026-12-31" })).toBe("every 3 days until 31/12/26");
  expect(say(1, "week", { weekdays: ["Monday"] })).toBe("every week on Monday");
  expect(say(2, "week", { weekdays: ["Monday", "Thursday"] })).toBe("every 2 weeks on Monday and Thursday");
  expect(say(1, "month", { start: "2026-05-31" })).toBe("every month on day 31");

  expect(nameDates(["2026-06-08"])).toBe("08/06/26");
  expect(nameDates(["2026-06-08", "2026-06-15"])).toBe("08/06/26 and 15/06/26");
  expect(nameDates(listUntil(every(1, "day"), "2026-06-20"))).toBe("20 dates from 01/06/26 to 20/06/26");
});
