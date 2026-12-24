import { expect, test } from "vitest";
import type { Dependency } from "../src/model.ts";
import { scheduleTasks, waitsOn, type ScheduledTask } from "../src/schedule.ts";

type Link = [predecessor: string, successor: string, type?: Dependency["type"], delay?: number];

/** Every task's dates, written as "06-01 to 06-03". Tasks are Not Started and take a day unless they say otherwise. */
function schedule(
  tasks: Record<string, Partial<ScheduledTask>>,
  links: Link[] = [],
  { startDate = "2026-06-01", today = "2026-06-01" } = {},
) {
  const all = Object.entries(tasks).map(([id, task]): ScheduledTask => ({ ...unstarted, id, ...task }));
  const dates = scheduleTasks({ startDate }, all, dependencies(links), today);
  return Object.fromEntries([...dates].map(([id, { start, finish }]) => [id, `${start.slice(5)} to ${finish.slice(5)}`]));
}

const unstarted = {
  status: "Not Started",
  duration: 1,
  earliestStart: null,
  actualStart: null,
  actualFinish: null,
  pauses: [],
} satisfies Omit<ScheduledTask, "id">;

const dependencies = (links: Link[]): Dependency[] =>
  links.map(([predecessor, successor, type = "Finish to Start", delay = 0], place) => ({
    id: String(place),
    predecessor,
    successor,
    type,
    delay,
  }));

test.each<[Dependency["type"], number, string]>([
  ["Finish to Start", 0, "06-04 to 06-05"],
  ["Finish to Start", 2, "06-06 to 06-07"],
  ["Finish to Start", -1, "06-03 to 06-04"],
  ["Start to Start", 0, "06-01 to 06-02"],
  ["Start to Start", 1, "06-02 to 06-03"],
  // It would start before the project does.
  ["Start to Start", -1, "06-01 to 06-02"],
])("after a task from June 1 to 3, %s with a delay of %i gives %s", (type, delay, dates) => {
  expect(schedule({ B: { duration: 2 }, A: { duration: 3 } }, [["A", "B", type, delay]])).toEqual({ A: "06-01 to 06-03", B: dates });
});

test("a delay below 0 counts back from when the first task starts, too", () => {
  const tasks = { A: { duration: 3, earliestStart: "2026-06-10" }, B: {} };
  expect(schedule(tasks, [["A", "B", "Start to Start", -4]])).toMatchObject({ B: "06-06 to 06-06" });
});

test("a task with several links starts when the last one lets it", () => {
  const tasks = { A: { duration: 3 }, B: { duration: 5 }, C: { duration: 2 }, D: {} };
  const links: Link[] = [["A", "C"], ["A", "D", "Finish to Start", 1], ["B", "D"], ["C", "D", "Start to Start"]];
  expect(schedule(tasks, links)).toEqual({ A: "06-01 to 06-03", B: "06-01 to 06-05", C: "06-04 to 06-05", D: "06-06 to 06-06" });
});

test("an earliest start pushes a task and what follows it, and never pulls one forward", () => {
  const links: Link[] = [["A", "B"]];
  expect(schedule({ A: { duration: 3, earliestStart: "2026-06-05" }, B: {} }, links)).toEqual({ A: "06-05 to 06-07", B: "06-08 to 06-08" });
  expect(schedule({ A: { duration: 3 }, B: { earliestStart: "2026-06-02" } }, links)).toMatchObject({ B: "06-04 to 06-04" });
  expect(schedule({ A: { duration: 3 }, B: { earliestStart: "2026-06-09" } }, links)).toMatchObject({ B: "06-09 to 06-09" });
});

test("a project that starts in the future is planned from its start, also over the end of a year", () => {
  const future = { startDate: "2026-12-30", today: "2026-06-10" };
  expect(schedule({ A: { duration: 3 }, B: {} }, [["A", "B"]], future)).toEqual({ A: "12-30 to 01-01", B: "01-02 to 01-02" });
});

test("a task that hasn't started is never planned before today", () => {
  const today = { today: "2026-06-10" };
  const done = { status: "Completed", actualStart: "2026-06-01", actualFinish: "2026-06-02" } as const;
  expect(schedule({ A: { duration: 3 }, B: done, C: { earliestStart: "2026-06-04" } }, [["B", "C"]], today)).toEqual({
    A: "06-10 to 06-12",
    B: "06-01 to 06-02",
    C: "06-10 to 06-10",
  });
  // It was started once, and moved back.
  expect(schedule({ A: { duration: 3, actualStart: "2026-06-02" } }, [], today)).toEqual({ A: "06-10 to 06-12" });
});

test("a running task counts from the day it started, whatever was planned, and is never due before today", () => {
  const today = { today: "2026-06-10" };
  const running = { status: "On Going", duration: 5, actualStart: "2026-06-08" } as const;
  expect(schedule({ A: running, B: {} }, [["A", "B"]], today)).toEqual({ A: "06-08 to 06-12", B: "06-13 to 06-13" });
  expect(schedule({ A: { ...running, earliestStart: "2026-06-20" } }, [], { ...today, startDate: "2026-07-01" })).toEqual({ A: "06-08 to 06-12" });
  // It took longer than planned, and moves what waits on it.
  const late = { ...running, status: "In Review", duration: 2 } as const;
  expect(schedule({ A: late, B: {}, C: {} }, [["A", "B"], ["A", "C", "Start to Start", 4]], today)).toEqual({
    A: "06-08 to 06-10",
    B: "06-11 to 06-11",
    C: "06-12 to 06-12",
  });
});

test("a Completed task keeps the days it really took", () => {
  const finished = { status: "Completed", duration: 9, actualStart: "2026-06-04", actualFinish: "2026-06-12" } as const;
  const links: Link[] = [["A", "B"], ["A", "C", "Start to Start", 1]];
  expect(schedule({ A: finished, B: {}, C: {} }, links, { today: "2026-06-02" })).toEqual({
    A: "06-04 to 06-12",
    B: "06-13 to 06-13",
    C: "06-05 to 06-05",
  });
  // Nobody ever said that it was On Going.
  expect(schedule({ A: { ...finished, actualStart: null } })).toEqual({ A: "06-12 to 06-12" });
});

test("a Paused task holds what waits on it, and finishes a day later for each day it is paused", () => {
  const paused = { status: "Paused", duration: 5, actualStart: "2026-06-01", pauses: [{ from: "2026-06-03", to: null }] } satisfies Partial<ScheduledTask>;
  const plan = (task: Partial<ScheduledTask>, today: string) => schedule({ A: task, B: {} }, [["A", "B"]], { today });
  expect(plan(paused, "2026-06-03")).toEqual({ A: "06-01 to 06-05", B: "06-06 to 06-06" });
  expect(plan(paused, "2026-06-04")).toEqual({ A: "06-01 to 06-06", B: "06-07 to 06-07" });
  expect(plan(paused, "2026-06-10")).toEqual({ A: "06-01 to 06-12", B: "06-13 to 06-13" });
  // It was paused twice, and then goes on.
  const pauses = [{ from: "2026-06-02", to: "2026-06-04" }, { from: "2026-06-06", to: null }];
  expect(plan({ ...paused, pauses }, "2026-06-07")).toMatchObject({ A: "06-01 to 06-08" });
  pauses[1]!.to = "2026-06-07";
  expect(plan({ ...paused, status: "On Going", pauses }, "2026-06-08")).toMatchObject({ A: "06-01 to 06-08" });
  // One that never started is as long as ever when it does.
  expect(plan({ ...paused, actualStart: null }, "2026-06-10")).toEqual({ A: "06-10 to 06-14", B: "06-15 to 06-15" });
});

test("only the paused days after a task started count, also when its start is corrected later", () => {
  const finish = (actualStart: string, to: string | null) => {
    const status = to ? "On Going" : "Paused";
    const task: Partial<ScheduledTask> = { status, duration: 3, actualStart, pauses: [{ from: "2026-06-01", to }] };
    return schedule({ A: task }, [], { today: "2026-06-04" }).A;
  };
  for (const to of ["2026-06-04", null]) {
    expect(finish("2026-06-01", to)).toBe("06-01 to 06-06");
    expect(finish("2026-06-03", to)).toBe("06-03 to 06-06");
    expect(finish("2026-06-04", to)).toBe("06-04 to 06-06");
  }
  expect(finish("2026-05-30", "2026-06-04")).toBe("05-30 to 06-04");
});

test("a Cancelled task has no dates, and nothing waits for it", () => {
  const tasks = { A: { duration: 3 }, B: { status: "Cancelled", duration: 4, actualStart: "2026-06-01" }, C: {} } as const;
  expect(schedule(tasks, [["A", "B"], ["B", "C"]])).toEqual({ A: "06-01 to 06-03", C: "06-01 to 06-01" });
});

test("a task waits on another directly and through others, and never on what comes after it", () => {
  const links = dependencies([["A", "B"], ["B", "C"], ["A", "D"]]);
  const waits = ["B", "C", "D"].map((other) => [waitsOn(other, "A", links), waitsOn("A", other, links)]);
  expect(waits).toEqual([[true, false], [true, false], [true, false]]);
  expect(waitsOn("D", "B", links)).toBe(false);
});
