import { expect, test } from "vitest";
import { isDueOutside, listFlags } from "../src/flags.ts";
import { taskStatuses } from "../src/model.ts";
import type { TaskDates } from "../src/schedule.ts";

const flags = ({ status = "On Going", blockedBy = null, lastDay = "2026-03-10", quietDays = 3, today = "2026-03-10", isLinked = true, needsReviewer = false, duration = 1, deadline = null, dates }: {
  status?: (typeof taskStatuses)[number];
  blockedBy?: string | null;
  lastDay?: string;
  quietDays?: number;
  today?: string;
  isLinked?: boolean;
  needsReviewer?: boolean;
  duration?: number;
  deadline?: string | null;
  dates?: TaskDates;
}) => listFlags({ status, blockedBy, lastDay, needsReviewer, isLinked, duration, deadline, dates }, quietDays, today).map(({ label }) => label);

test("a running task is quiet once its last entry is as old as the limit", () => {
  expect(flags({ lastDay: "2026-03-08" })).toEqual([]);
  expect(flags({ lastDay: "2026-03-07" })).toEqual(["Quiet for 3 days"]);
  expect(flags({ lastDay: "2026-02-28" })).toEqual(["Quiet for 10 days"]);
  expect(flags({ lastDay: "2026-03-09", quietDays: 1 })).toEqual(["Quiet for 1 day"]);
  expect(flags({ lastDay: "2026-03-07", quietDays: 4 })).toEqual([]);
});

test("a task needs a reviewer until it is over, and only a question is more pressing", () => {
  const flagged = taskStatuses.filter((status) => flags({ status, needsReviewer: true }).length > 0);
  expect(flagged).toEqual(["Not Started", "On Going", "In Review", "Paused"]);
  expect(flags({ needsReviewer: true, blockedBy: "Which hall?", lastDay: "2026-03-07" })).toEqual(["Blocked", "Needs reviewer", "Quiet for 3 days"]);
});

test("only a running task can be quiet", () => {
  const quiet = taskStatuses.filter((status) => flags({ status, lastDay: "2026-01-01" }).length > 0);
  expect(quiet).toEqual(["On Going", "In Review", "Paused"]);
});

test("Blocked comes before Quiet", () => {
  expect(flags({ blockedBy: "No key.", lastDay: "2026-03-07" })).toEqual(["Blocked", "Quiet for 3 days"]);
  expect(flags({ blockedBy: "No key.", status: "Not Started" })).toEqual(["Blocked"]);
});

test("a task without a link is unplaced unless it is Cancelled, and anything else comes first", () => {
  const unplaced = taskStatuses.filter((status) => flags({ status, isLinked: false }).includes("Unplaced"));
  expect(unplaced).toEqual(taskStatuses.filter((status) => status !== "Cancelled"));
  expect(flags({ isLinked: false, blockedBy: "No key.", lastDay: "2026-03-07" })).toEqual(["Blocked", "Quiet for 3 days", "Unplaced"]);
});

test("a milestone without a link isn't unplaced", () => {
  expect(flags({ status: "Not Started", isLinked: false, duration: 0 })).toEqual([]);
});

test("open work that is planned to finish after its deadline is late, and says for which day", () => {
  const dates = { start: "2026-03-10", finish: "2026-03-12" };
  expect(flags({ deadline: "2026-03-11", dates })).toEqual(["Late, deadline 11/03/26"]);
  expect(flags({ deadline: "2026-03-12", dates })).toEqual([]);
  expect(flags({ dates })).toEqual([]);
  expect(flags({ deadline: "2026-03-11", dates, status: "Completed" })).toEqual([]);
  // A Cancelled task has no dates.
  expect(flags({ deadline: "2026-03-01", status: "Cancelled" })).toEqual([]);
  const all = { blockedBy: "No key.", lastDay: "2026-03-07", isLinked: false, deadline: "2026-03-11", dates };
  expect(flags(all)).toEqual(["Blocked", "Quiet for 3 days", "Late, deadline 11/03/26", "Unplaced"]);
});

test("a subtask is due outside its task's dates before the first day or after the last", () => {
  const dates = { start: "2026-03-10", finish: "2026-03-12" };
  const outside = ["2026-03-09", "2026-03-10", "2026-03-12", "2026-03-13", null].filter((dueDate) => isDueOutside({ dueDate }, dates));
  expect(outside).toEqual(["2026-03-09", "2026-03-13"]);
  expect(isDueOutside({ dueDate: "2026-03-09" }, undefined)).toBe(false);
});
