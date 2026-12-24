import { expect, test } from "vitest";
import { isDueOutside, listFlags } from "../src/flags.ts";
import { taskStatuses } from "../src/model.ts";

const flags = ({ status = "On Going", blockedBy = null, lastDay = "2026-03-10", quietDays = 3, today = "2026-03-10", isLinked = true }: {
  status?: (typeof taskStatuses)[number];
  blockedBy?: string | null;
  lastDay?: string;
  quietDays?: number;
  today?: string;
  isLinked?: boolean;
}) => listFlags({ status, blockedBy, lastDay, isLinked }, quietDays, today).map(({ label }) => label);

test("a running task is quiet once its last entry is as old as the limit", () => {
  expect(flags({ lastDay: "2026-03-08" })).toEqual([]);
  expect(flags({ lastDay: "2026-03-07" })).toEqual(["Quiet for 3 days"]);
  expect(flags({ lastDay: "2026-02-28" })).toEqual(["Quiet for 10 days"]);
  expect(flags({ lastDay: "2026-03-09", quietDays: 1 })).toEqual(["Quiet for 1 day"]);
  expect(flags({ lastDay: "2026-03-07", quietDays: 4 })).toEqual([]);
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

test("a subtask is due outside its task's dates before the first day or after the last", () => {
  const dates = { start: "2026-03-10", finish: "2026-03-12" };
  const outside = ["2026-03-09", "2026-03-10", "2026-03-12", "2026-03-13", null].filter((dueDate) => isDueOutside({ dueDate }, dates));
  expect(outside).toEqual(["2026-03-09", "2026-03-13"]);
  expect(isDueOutside({ dueDate: "2026-03-09" }, undefined)).toBe(false);
});
