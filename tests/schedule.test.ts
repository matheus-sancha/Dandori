import { expect, test } from "vitest";
import type { Task } from "../src/model.ts";
import { findDueDate } from "../src/schedule.ts";

const dueDate = (task: Partial<Task>, projectStart = "2026-06-01", today = "2026-06-10") =>
  findDueDate({ status: "Not Started", duration: 1, actualStart: null, actualFinish: null, ...task }, projectStart, today);

test("a task that hasn't started counts from the project's start, or from today when that has passed", () => {
  expect(dueDate({ duration: 3 }, "2026-06-20")).toBe("2026-06-22");
  expect(dueDate({ duration: 3 })).toBe("2026-06-12");
  expect(dueDate({ duration: 1 })).toBe("2026-06-10");
  expect(dueDate({ duration: 3 }, "2026-12-30")).toBe("2027-01-01");
  // It was started once, and moved back.
  expect(dueDate({ duration: 3, actualStart: "2026-06-02" })).toBe("2026-06-12");
});

test("a running task counts from the day it started, and is never due before today", () => {
  expect(dueDate({ status: "On Going", duration: 5, actualStart: "2026-06-08" })).toBe("2026-06-12");
  expect(dueDate({ status: "In Review", duration: 2, actualStart: "2026-06-08" })).toBe("2026-06-10");
  // It started before the project was meant to.
  expect(dueDate({ status: "On Going", duration: 5, actualStart: "2026-06-08" }, "2026-07-01")).toBe("2026-06-12");
});

test("a Completed task keeps the day it finished, and a Cancelled task has no date", () => {
  expect(dueDate({ status: "Completed", duration: 5, actualStart: "2026-06-01", actualFinish: "2026-06-03" })).toBe("2026-06-03");
  expect(dueDate({ status: "Cancelled", duration: 5, actualStart: "2026-06-08" })).toBeNull();
});
