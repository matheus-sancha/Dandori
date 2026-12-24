import { expect, test } from "vitest";
import { listFlags } from "../src/flags.ts";
import { taskStatuses } from "../src/model.ts";

const flags = ({ status = "On Going", blockedBy = null, lastDay = "2026-03-10", quietDays = 3, today = "2026-03-10" }: {
  status?: (typeof taskStatuses)[number];
  blockedBy?: string | null;
  lastDay?: string;
  quietDays?: number;
  today?: string;
}) => listFlags({ status }, { blockedBy, lastDay }, quietDays, today).map(({ label }) => label);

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
