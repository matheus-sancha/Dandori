import { expect, test } from "vitest";
import type { Dependency } from "../src/model.ts";
import { copyPlan, countDrift, findCriticalPath, findFirstStart, findMissedDay, fitDuration, scheduleTasks, waitsOn, type ScheduledTask } from "../src/schedule.ts";

type Link = [predecessor: string, successor: string, type?: Dependency["type"], delay?: number];

/** Every task's dates, written as "06-01 to 06-03". Tasks are Not Started and take a day unless they say otherwise. */
function schedule(
  tasks: Record<string, Partial<ScheduledTask>>,
  links: Link[] = [],
  { startDate = "2026-06-01", today = "2026-06-01" } = {},
) {
  const dates = scheduleTasks({ startDate }, complete(tasks), dependencies(links), today);
  return Object.fromEntries([...dates].map(([id, { start, finish }]) => [id, `${start.slice(5)} to ${finish.slice(5)}`]));
}

/** Every open task's slack in days, and the links on the critical path, written as "A-B". */
function findPath(tasks: Record<string, Partial<ScheduledTask>>, links: Link[] = [], today = "2026-06-01") {
  const all = complete(tasks);
  const between = dependencies(links);
  const { slack, links: critical } = findCriticalPath(all, between, scheduleTasks({ startDate: "2026-06-01" }, all, between, today));
  const names = between.filter(({ id }) => critical.has(id)).map(({ predecessor, successor }) => `${predecessor}-${successor}`);
  return { slack: Object.fromEntries(slack), critical: names };
}

const complete = (tasks: Record<string, Partial<ScheduledTask>>) =>
  Object.entries(tasks).map(([id, task]): ScheduledTask => ({ ...unstarted, id, ...task }));

const unstarted = {
  status: "Not Started",
  duration: 1,
  earliestStart: null,
  deadline: null,
  sprint: null,
  actualStart: null,
  actualFinish: null,
  pauses: [],
  repeat: null,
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

const juneSprint = (start: string, end: string) => ({ id: start, name: "Sprint", start: `2026-06-${start}`, end: `2026-06-${end}` });

test("a task isn't planned to start before its sprint, and what follows it moves along", () => {
  const sprint = juneSprint("08", "14");
  const links: Link[] = [["A", "B"]];
  expect(schedule({ A: { duration: 3, earliestStart: "2026-06-02", sprint }, B: {} }, links)).toEqual({ A: "06-08 to 06-10", B: "06-11 to 06-11" });
  // The sprint only holds it back, so a later earliest start, link or today still counts.
  expect(schedule({ A: { earliestStart: "2026-06-10", sprint }, B: { sprint } }, links)).toEqual({ A: "06-10 to 06-10", B: "06-11 to 06-11" });
  expect(schedule({ A: { sprint } }, [], { today: "2026-06-12" })).toEqual({ A: "06-12 to 06-12" });
});

test("a sprint doesn't move a task that has started or finished", () => {
  const sprint = juneSprint("08", "14");
  const running = { status: "On Going", actualStart: "2026-06-02", duration: 3, sprint } as const;
  const completed = { status: "Completed", actualStart: "2026-06-01", actualFinish: "2026-06-02", sprint } as const;
  expect(schedule({ A: running, B: completed }, [], { today: "2026-06-03" })).toEqual({ A: "06-02 to 06-04", B: "06-01 to 06-02" });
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

test("a pause that nobody ended counts only while the task is Paused", () => {
  const task = { duration: 5, actualStart: "2026-06-01", pauses: [{ from: "2026-06-02", to: "2026-06-04" }, { from: "2026-06-04", to: null }] };
  expect(schedule({ A: { ...task, status: "Paused" } }, [], { today: "2026-06-06" })).toEqual({ A: "06-01 to 06-09" });
  for (const status of ["On Going", "In Review"] as const) {
    expect(schedule({ A: { ...task, status } }, [], { today: "2026-06-06" })).toEqual({ A: "06-01 to 06-07" });
  }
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

const milestone = { duration: 0 };

test.each<[Dependency["type"], number, string]>([
  ["Finish to Start", 0, "06-03"],
  ["Finish to Start", 2, "06-05"],
  ["Finish to Start", -1, "06-02"],
  // The commands refuse this one, and it changes nothing about what a milestone is.
  ["Start to Start", 0, "06-03"],
])("a milestone after a task from June 1 to 3, %s with a delay of %i falls on %s", (type, delay, day) => {
  expect(schedule({ M: milestone, A: { duration: 3 } }, [["A", "M", type, delay]])).toMatchObject({ M: `${day} to ${day}` });
});

test("a milestone falls on the last day that leads to it, and what waits on it starts the day after", () => {
  const tasks = { A: { duration: 3 }, B: { duration: 5 }, M: milestone, N: milestone, C: {} };
  const links: Link[] = [["A", "M"], ["B", "M"], ["M", "N"], ["M", "C"]];
  expect(schedule(tasks, links)).toMatchObject({ M: "06-05 to 06-05", N: "06-05 to 06-05", C: "06-06 to 06-06" });
});

test("an open milestone is never planned before today, and a reached one keeps its day", () => {
  const done = { status: "Completed", actualStart: "2026-06-01", actualFinish: "2026-06-02" } as const;
  const today = { today: "2026-06-10" };
  expect(schedule({ A: done, M: milestone, N: milestone }, [["A", "M", "Finish to Start", 3]], today)).toMatchObject({
    M: "06-10 to 06-10",
    N: "06-10 to 06-10",
  });
  const reached = { ...milestone, status: "Completed", actualFinish: "2026-06-04" } as const;
  expect(schedule({ M: reached, B: {} }, [["M", "B"]], { today: "2026-06-04" })).toEqual({ M: "06-04 to 06-04", B: "06-05 to 06-05" });
});

test("a milestone that nothing leads to yet falls on its deadline, which moves nothing once something does", () => {
  const M = { ...milestone, deadline: "2026-06-20" };
  expect(schedule({ M, B: {}, C: { deadline: "2026-06-20" } }, [["M", "B"]])).toEqual({ M: "06-20 to 06-20", B: "06-21 to 06-21", C: "06-01 to 06-01" });
  expect(schedule({ A: { duration: 3 }, M }, [["A", "M"]])).toMatchObject({ M: "06-03 to 06-03" });
  expect(schedule({ M }, [], { today: "2026-06-25" })).toEqual({ M: "06-25 to 06-25" });
});

test("work is missed when it finishes after the earliest day it has to be finished by", () => {
  const dates = { start: "2026-06-01", finish: "2026-06-05" };
  expect(findMissedDay(dates, ["2026-06-04", "2026-06-03", null])).toBe("2026-06-03");
  expect(findMissedDay(dates, ["2026-06-09", "2026-06-04"])).toBe("2026-06-04");
  expect(findMissedDay(dates, ["2026-06-05", null])).toBeNull();
  expect(findMissedDay(dates, [null])).toBeNull();
});

test("a task waits on another directly and through others, and never on what comes after it", () => {
  const links = dependencies([["A", "B"], ["B", "C"], ["A", "D"]]);
  const waits = ["B", "C", "D"].map((other) => [waitsOn(other, "A", links), waitsOn("A", other, links)]);
  expect(waits).toEqual([[true, false], [true, false], [true, false]]);
  expect(waitsOn("D", "B", links)).toBe(false);
});

test("every task of a single chain is critical, and one beside it can slip until the chain ends", () => {
  // A is June 1 to 3, B June 4 to 5 and C June 6. D is June 1.
  const tasks = { C: {}, A: { duration: 3 }, B: { duration: 2 }, D: {} };
  // A link that skips B leaves C two days to spare, so it carries nothing.
  expect(findPath(tasks, [["A", "B"], ["B", "C"], ["A", "C"]])).toEqual({ slack: { A: 0, B: 0, C: 0, D: 5 }, critical: ["A-B", "B-C"] });
});

test("of two chains that meet, the longer one is critical and the shorter one can slip by the difference", () => {
  // A is June 1 to 3 and B June 4 to 5. C is June 1 and D June 2 to 3. E waits for both, and is June 6.
  const tasks = { A: { duration: 3 }, B: { duration: 2 }, C: {}, D: { duration: 2 }, E: {} };
  const links: Link[] = [["A", "B"], ["B", "E"], ["C", "D"], ["D", "E"]];
  expect(findPath(tasks, links)).toEqual({ slack: { A: 0, B: 0, C: 2, D: 2, E: 0 }, critical: ["A-B", "B-E"] });
});

test("slack counts delays, and a Start to Start link carries a slip of the start", () => {
  // A is June 1 to 5, B June 2 to 3, C June 6 to 8, and D June 5 to 6.
  const tasks = { A: { duration: 5 }, B: { duration: 2 }, C: { duration: 3 }, D: { duration: 2 } };
  const links: Link[] = [["A", "B", "Start to Start", 1], ["B", "C", "Finish to Start", 2], ["A", "D", "Finish to Start", -1]];
  expect(findPath(tasks, links)).toEqual({ slack: { A: 0, B: 0, C: 0, D: 2 }, critical: ["A-B", "B-C"] });
  // Once A has started, only a later finish can move something, and that is D.
  const running = { ...tasks, A: { duration: 5, status: "On Going", actualStart: "2026-06-01" } } as const;
  expect(findPath(running, links)).toEqual({ slack: { A: 2, B: 0, C: 0, D: 2 }, critical: ["B-C"] });
});

test("a milestone can be on the critical path, and carries a slip to what waits on it", () => {
  // A is June 1 to 3, M June 3 and B June 4. C is June 1, two days before M.
  const tasks = { A: { duration: 3 }, C: {}, M: milestone, B: {} };
  const links: Link[] = [["A", "M"], ["C", "M"], ["M", "B"]];
  expect(findPath(tasks, links)).toEqual({ slack: { A: 0, C: 2, M: 0, B: 0 }, critical: ["A-M", "M-B"] });
});

test("a task can also slip until the earliest start of the one after it", () => {
  expect(findPath({ A: {}, B: { earliestStart: "2026-06-05" } }, [["A", "B"]])).toEqual({ slack: { A: 3, B: 0 }, critical: [] });
});

test("a Completed or Cancelled task is never critical, and one that started no longer waits", () => {
  const done = { status: "Completed", duration: 2, actualStart: "2026-06-01", actualFinish: "2026-06-02" } as const;
  const running = { status: "On Going", duration: 4, actualStart: "2026-06-02" } as const;
  // B is June 2 to 5, C June 6 and D June 3 to 5.
  const tasks = { A: done, B: running, C: {}, D: { duration: 3 }, X: { status: "Cancelled", duration: 9 } } as const;
  const links: Link[] = [["A", "B"], ["A", "D"], ["B", "C"], ["D", "B"], ["X", "C"]];
  expect(findPath(tasks, links, "2026-06-03")).toEqual({ slack: { B: 0, C: 0, D: 1 }, critical: ["B-C"] });
  expect(findPath({ A: done }, [], "2026-06-03")).toEqual({ slack: {}, critical: [] });
});

/** A plan as a baseline keeps it, from when each task finishes. */
const plan = (finishes: Record<string, string>, duration = 1) =>
  Object.fromEntries(Object.entries(finishes).map(([id, finish]) => [id, { start: finish, finish, duration }]));

test("a plan is copied without its Cancelled tasks", () => {
  const tasks = complete({ A: { duration: 3 }, B: { status: "Cancelled" }, M: milestone });
  const dates = scheduleTasks({ startDate: "2026-06-01" }, tasks, dependencies([["A", "M"]]), "2026-06-01");
  expect(copyPlan(tasks, dates)).toEqual({
    A: { start: "2026-06-01", finish: "2026-06-03", duration: 3 },
    M: { start: "2026-06-03", finish: "2026-06-03", duration: 0 },
  });
});

test("how far a plan moved is counted at its last milestone, or at its last finish without any", () => {
  const before = plan({ A: "2026-06-04", B: "2026-06-10" });
  expect(countDrift(before, plan({ A: "2026-06-12", B: "2026-06-10" }))).toBe(2);
  expect(countDrift(before, plan({ A: "2026-06-04", B: "2026-06-09" }))).toBe(-1);
  expect(countDrift(before, plan({ A: "2026-06-10", C: "2026-06-01" }))).toBe(0);

  // Tasks after the last milestone don't count, on either side.
  const reached = { ...before, ...plan({ M: "2026-06-05", N: "2026-06-03" }, 0) };
  expect(countDrift(reached, { ...plan({ A: "2026-07-30" }), ...plan({ M: "2026-06-05", N: "2026-06-08" }, 0) })).toBe(3);
  // A plan that got its first milestone later, or lost its only one, hasn't moved because of that.
  const withMilestone = { ...before, ...plan({ M: "2026-06-07" }, 0) };
  expect(countDrift(before, withMilestone)).toBe(0);
  expect(countDrift(withMilestone, plan({ A: "2026-06-04", B: "2026-06-11" }))).toBe(1);
  // Neither has it when that milestone is after every task.
  const withLateMilestone = { ...before, ...plan({ M: "2026-06-13" }, 0) };
  expect(countDrift(before, withLateMilestone)).toBe(0);
  expect(countDrift(withLateMilestone, plan({ A: "2026-06-04", B: "2026-06-12" }))).toBe(2);
});

test("a plan without tasks has no finish to count from", () => {
  expect(countDrift(plan({ M: "2026-06-04" }, 0), plan({ A: "2026-06-04" }))).toBeNull();
  expect(countDrift({}, plan({ A: "2026-06-04" }))).toBeNull();
  expect(countDrift(plan({ A: "2026-06-04" }), {})).toBeNull();
});

/** The first day B could start without an earliest start of its own, and the task that keeps it from starting earlier. */
function findFirst(tasks: Record<string, Partial<ScheduledTask>>, links: Link[], { startDate = "2026-06-01", today = "2026-06-01" } = {}) {
  const all = complete(tasks);
  const between = dependencies(links);
  const dates = scheduleTasks({ startDate }, all, between, today);
  const linksInto = between.filter(({ successor }) => successor === "B");
  const { day, link } = findFirstStart({ startDate }, all.find(({ id }) => id === "B")!, linksInto, (id) => dates.get(id), today);
  return [day.slice(5), link?.predecessor ?? null];
}

test("a task's first possible start is what its links, its sprint, the project's start and today allow, whatever its own earliest start is", () => {
  const tasks = { A: { duration: 3 }, B: { earliestStart: "2026-06-20" }, C: { duration: 5 } };
  expect(findFirst(tasks, [["A", "B"], ["C", "B"]])).toEqual(["06-06", "C"]);
  expect(findFirst(tasks, [["A", "B", "Start to Start", 1]])).toEqual(["06-02", "A"]);
  expect(findFirst(tasks, [])).toEqual(["06-01", null]);
  expect(findFirst(tasks, [], { today: "2026-06-09" })).toEqual(["06-09", null]);
  // A link that allows an earlier day than the project's start isn't what holds it back, and neither is a Cancelled task.
  expect(findFirst(tasks, [["A", "B", "Finish to Start", -5]])).toEqual(["06-01", null]);
  expect(findFirst({ ...tasks, C: { duration: 5, status: "Cancelled" } }, [["C", "B"]])).toEqual(["06-01", null]);
  // Its sprint holds it back too, unless a link does so for longer.
  const sprint = juneSprint("04", "14");
  expect(findFirst({ ...tasks, B: { sprint } }, [])).toEqual(["06-04", null]);
  expect(findFirst({ ...tasks, B: { sprint } }, [["C", "B"]])).toEqual(["06-06", "C"]);
});

test.each<[string, Partial<ScheduledTask>, string, { duration: number; finish: string }]>([
  ["one that hasn't started", {}, "2026-06-04", { duration: 4, finish: "2026-06-04" }],
  ["one that would take no time", {}, "2026-05-20", { duration: 1, finish: "2026-06-01" }],
  ["a running one", { status: "On Going", actualStart: "2026-06-01" }, "2026-06-12", { duration: 12, finish: "2026-06-12" }],
  ["a running one, back to before today", { status: "On Going", actualStart: "2026-06-01" }, "2026-06-03", { duration: 10, finish: "2026-06-10" }],
  [
    "one that was paused for two days",
    { status: "On Going", actualStart: "2026-06-01", pauses: [{ from: "2026-06-03", to: "2026-06-05" }] },
    "2026-06-12",
    { duration: 10, finish: "2026-06-12" },
  ],
  [
    "one that started today and was only paused before",
    { status: "On Going", actualStart: "2026-06-10", pauses: [{ from: "2026-06-03", to: "2026-06-05" }] },
    "2026-06-12",
    { duration: 3, finish: "2026-06-12" },
  ],
])("a duration is fitted to the day a task has to finish: %s", (_, fields, finish, fitted) => {
  const [task] = complete({ A: fields });
  const start = task!.actualStart ?? "2026-06-01";
  const today = "2026-06-10";
  expect(fitDuration(task!, start, finish, today)).toEqual(fitted);
  // The Scheduler agrees, for a task that starts on that day.
  if (task!.actualStart) {
    const dates = scheduleTasks({ startDate: "2026-06-01" }, [{ ...task!, duration: fitted.duration }], [], today);
    expect(dates.get("A")).toEqual({ start, finish: fitted.finish });
  }
});

/** A repeat of a task that comes every Monday. */
const repeatOf = (date: string): ScheduledTask["repeat"] => ({
  series: "chore",
  date,
  recurrence: { every: 1, unit: "week", weekdays: ["Monday"], start: "2026-06-01", end: null },
  createdBy: "ada",
  next: null,
});

test("a repeat keeps its own dates, whatever day it is, and what really happened replaces them once it is done", () => {
  const chore = { duration: 3, repeat: repeatOf("2026-05-25") };
  const plan = (task: Partial<ScheduledTask>) => schedule({ A: { ...chore, ...task } }, [], { today: "2026-06-10" }).A;
  expect(plan({})).toBe("05-25 to 05-27");
  expect(plan({ status: "On Going", actualStart: "2026-06-08" })).toBe("05-25 to 05-27");
  expect(plan({ status: "Completed", actualStart: "2026-06-08", actualFinish: "2026-06-09" })).toBe("06-08 to 06-09");
  const [task] = complete({ A: { ...chore, status: "On Going", actualStart: "2026-06-08" } });
  expect(fitDuration(task!, "2026-05-25", "2026-05-28", "2026-06-10")).toEqual({ duration: 4, finish: "2026-05-28" });
  expect(fitDuration(task!, "2026-05-25", "2026-05-20", "2026-06-10")).toEqual({ duration: 1, finish: "2026-05-25" });
});

test("a repeat is left out of the critical path, baselines and the finish", () => {
  const tasks = { A: { duration: 3 }, B: {}, C: { duration: 9, repeat: repeatOf("2026-08-03") } };
  expect(findPath(tasks, [["A", "B"]])).toEqual({ slack: { A: 0, B: 0 }, critical: ["A-B"] });
  const all = complete(tasks);
  expect(Object.keys(copyPlan(all, scheduleTasks({ startDate: "2026-06-01" }, all, [], "2026-06-01")))).toEqual(["A", "B"]);
});
