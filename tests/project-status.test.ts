import { expect, test } from "vitest";
import type { Baseline, Dependency, Task } from "../src/model.ts";
import { compareProjects, countCompleted, describeFinish, listMilestones, measureMilestones, summarizeProject, type ProjectSummary } from "../src/project-status.ts";
import { copyPlan, scheduleTasks } from "../src/schedule.ts";

/* How a project is doing, from plans that start on June 1, 2026 and dates worked out by hand. */

type Plan = Record<string, Partial<Task>>;
type Links = [predecessor: string, successor: string][];

const milestone = { duration: 0 };
const running = { status: "On Going", actualStart: "2026-06-01" } as const;
const completed = { status: "Completed", progress: 100, actualStart: "2026-06-01", actualFinish: "2026-06-01" } as const;
const cancelled = { status: "Cancelled" } as const;

const project = { id: "fair", name: "Spring fair", startDate: "2026-06-01", quietDays: 3, repos: [] };

/** Tasks that take a day and are Not Started unless they say otherwise. Their titles are their ids. */
const listTasks = (plan: Plan) =>
  Object.entries(plan).map(
    ([id, task]): Task => ({
      id,
      projectId: project.id,
      title: id,
      notes: "",
      duration: 1,
      earliestStart: null,
      deadline: null,
      status: "Not Started",
      progress: 0,
      priority: "Medium",
      assignees: [],
      reviewer: null,
      bucket: null,
      sprint: null,
      tags: [],
      attachments: [],
      githubLinks: [],
      subtasks: [],
      actualStart: null,
      actualFinish: null,
      pauses: [],
      repeat: null,
      ...task,
    }),
  );

const linkTasks = (links: Links) =>
  links.map(([predecessor, successor], place): Dependency => ({ id: String(place), predecessor, successor, type: "Finish to Start", delay: 0 }));

const schedule = (plan: Plan, links: Links, today = "2026-06-01") => scheduleTasks(project, listTasks(plan), linkTasks(links), today);

function takeBaseline(plan: Plan, links: Links = [], name = "First plan"): Baseline {
  const tasks = copyPlan(listTasks(plan), schedule(plan, links));
  return { id: name, projectId: project.id, name, takenOn: "2026-06-01", isPicked: true, tasks };
}

const summarize = (plan: Plan, links: Links = [], baseline: Baseline | null = null, today = "2026-06-01") =>
  summarizeProject({ project, tasks: listTasks(plan), dependencies: linkTasks(links), baseline }, today);
const readStatus = (...plan: Parameters<typeof summarize>) => summarize(...plan).status;

test("a project is Completed once its last milestone is reached, whatever else is open", () => {
  const plan = { hall: completed, doors: { ...milestone, ...completed, actualFinish: "2026-06-04" }, tidy: {} };
  expect(readStatus(plan)).toEqual({ name: "Completed", reason: "Finished on 04/06/26" });
  expect(readStatus({ ...plan, party: milestone }).name).not.toBe("Completed");
  expect(readStatus({ ...plan, party: { ...milestone, ...cancelled } }).name).toBe("Completed");
});

test("without milestones a project is Completed once every task is Completed or Cancelled", () => {
  const hall = { ...completed, actualFinish: "2026-06-03" };
  expect(readStatus({ hall, food: completed, clown: cancelled })).toEqual({ name: "Completed", reason: "Finished on 03/06/26" });
  expect(readStatus({ hall, food: {} }).name).toBe("On track");
  expect(readStatus({ clown: cancelled })).toEqual({ name: "Completed", reason: "Every task is cancelled" });
});

test("a project is Not started until a task has started, also when it is already late", () => {
  const plan = { hall: { earliestStart: "2026-06-05" }, food: { earliestStart: "2026-06-03" }, doors: { ...milestone, deadline: "2026-06-02" } };
  const links: Links = [["hall", "doors"]];
  expect(readStatus(plan, links)).toEqual({ name: "Not started", reason: "Starts on 03/06/26" });
  expect(readStatus({ ...plan, hall: { ...plan.hall, ...running } }, links).name).toBe("On track");
  // Nobody moved these to On Going first, so the day they started isn't known.
  expect(readStatus({ ...plan, clown: { ...completed, actualStart: null } }, links).name).toBe("Off track");
  expect(readStatus({ ...plan, clown: { status: "In Review" } }, links).name).toBe("Off track");
  // Moved back, so its work is ahead again.
  expect(readStatus({ ...plan, hall: { ...plan.hall, actualStart: "2026-06-01" } }, links).name).toBe("Not started");
  expect(readStatus({})).toEqual({ name: "Not started", reason: "No tasks yet" });
  expect(readStatus({ doors: milestone })).toEqual({ name: "Not started", reason: "No tasks yet" });
});

test("a project is Off track when an open milestone is planned after its deadline", () => {
  // The hall is June 1 to 3, and so the doors open on June 3.
  const hall = { ...running, duration: 3 };
  const links: Links = [["hall", "doors"], ["hall", "party"]];
  expect(readStatus({ hall, doors: { ...milestone, deadline: "2026-06-03" } }, links).name).toBe("On track");
  const doors = { ...milestone, deadline: "2026-06-02" };
  expect(readStatus({ hall, doors }, links)).toEqual({ name: "Off track", reason: "doors misses its deadline, 02/06/26" });
  expect(readStatus({ hall, doors, party: doors }, links)).toEqual({ name: "Off track", reason: "doors and 1 more miss their deadlines" });
  // A task's own deadline, and a milestone that was reached too late or was cancelled, don't count.
  expect(readStatus({ hall: { ...hall, deadline: "2026-06-02" } }).name).toBe("On track");
  expect(readStatus({ hall, doors: { ...doors, ...completed, actualFinish: "2026-06-04" }, party: milestone }, links).name).toBe("On track");
  expect(readStatus({ hall, doors: { ...doors, ...cancelled } }, links).name).toBe("On track");
});

test("a project is At risk when it finishes later than in its baseline, until a new baseline holds the current plan", () => {
  const links: Links = [["hall", "doors"]];
  const before = { hall: { ...running, duration: 3 }, doors: milestone };
  const after = { ...before, hall: { ...running, duration: 5 } };
  const baseline = takeBaseline(before, links);
  expect(readStatus(before, links, baseline)).toEqual({ name: "On track", reason: "Finishes on the same day as in First plan" });
  expect(readStatus(after, links, baseline)).toEqual({ name: "At risk", reason: "Finishes 2 days later than in First plan" });
  expect(readStatus(before, links, takeBaseline(after, links))).toEqual({ name: "On track", reason: "Finishes 2 days earlier than in First plan" });
  expect(readStatus(after, links, takeBaseline(after, links, "New plan"))).toEqual({
    name: "On track",
    reason: "Finishes on the same day as in New plan",
  });
  // Without a baseline there is nothing to be later than.
  expect(readStatus(after, links)).toEqual({ name: "On track", reason: "No milestone is late" });
  expect(readStatus(after, links, takeBaseline({})).name).toBe("On track");
});

test("a project that misses a deadline and is later than its baseline is Off track", () => {
  const links: Links = [["hall", "doors"]];
  const baseline = takeBaseline({ hall: { duration: 3 }, doors: milestone }, links);
  const plan = { hall: { ...running, duration: 5 }, doors: { ...milestone, deadline: "2026-06-04" } };
  expect(readStatus(plan, links, baseline).name).toBe("Off track");
  expect(readStatus({ ...plan, doors: milestone }, links, baseline).name).toBe("At risk");
});

test("progress is weighted by duration, and leaves out milestones and Cancelled tasks", () => {
  const plan = { hall: { ...completed, duration: 3 }, food: {} };
  expect(summarize(plan).progress).toBe(75);
  expect(summarize({ ...plan, doors: milestone, clown: { ...cancelled, duration: 9 } }).progress).toBe(75);
  // 200 of 3 days, rounded down.
  expect(summarize({ hall: { ...completed, duration: 2 }, food: {} }).progress).toBe(66);
  expect(summarize({ doors: milestone, clown: cancelled }).progress).toBeNull();
});

test("the next milestone is the first open one, and the finish is the last one", () => {
  // The hall is June 1 to 3 and the food June 4 to 5.
  const plan = { hall: { duration: 3 }, food: { duration: 2 }, party: milestone, doors: { ...milestone, deadline: "2026-06-02" }, tidy: { duration: 30 } };
  const links: Links = [["hall", "doors"], ["hall", "food"], ["food", "party"]];
  expect(summarize(plan, links)).toMatchObject({ nextMilestone: { title: "doors", day: "2026-06-03", isLate: true }, finish: "2026-06-05" });
  const reached = { ...plan, hall: completed, doors: { ...plan.doors, ...completed } };
  // The food starts on June 2 now.
  expect(summarize(reached, links)).toMatchObject({ nextMilestone: { title: "party", day: "2026-06-03", isLate: false }, finish: "2026-06-03" });
  expect(summarize({ hall: { duration: 3 } })).toMatchObject({ nextMilestone: null, finish: "2026-06-03" });
  expect(summarize({})).toMatchObject({ nextMilestone: null, finish: null });
});

test("a task counts toward the first milestone that its links lead to", () => {
  const plan = {
    hall: { ...completed, duration: 3 },
    posters: {},
    food: { status: "On Going", actualStart: "2026-06-01", progress: 40, duration: 2 },
    unplaced: { ...completed, duration: 9 },
    clown: { ...cancelled, duration: 9 },
    doors: milestone,
    party: milestone,
    permit: milestone,
  } as const;
  // The posters lead to both, and the doors open before the party. What comes after a milestone isn't work toward it.
  const links: Links = [["hall", "posters"], ["posters", "doors"], ["posters", "party"], ["doors", "food"], ["food", "party"], ["clown", "party"]];
  const progress = measureMilestones(listTasks(plan), linkTasks(links), schedule(plan, links));
  expect(Object.fromEntries(progress)).toEqual({ doors: 75, party: 40, permit: null });
});

test("projects in trouble come first, and then those that finish first", () => {
  const place = (name: ProjectSummary["status"]["name"], finish: string | null): ProjectSummary => ({
    status: { name, reason: "" },
    progress: null,
    nextMilestone: null,
    finish,
  });
  const sorted = [
    place("Off track", "2026-09-01"),
    place("At risk", "2026-07-01"),
    place("At risk", "2026-08-01"),
    place("On track", "2026-06-01"),
    place("Not started", "2026-06-01"),
    place("Not started", null),
    place("Completed", "2026-05-01"),
  ];
  expect([5, 3, 1, 6, 0, 2, 4].map((from) => sorted[from]!).sort(compareProjects)).toEqual(sorted);
});

test("one sentence says when a project finishes, and whether that is early, late or on plan", () => {
  const say = (plan: Plan, baseline: Baseline | null = null, links: Links = []) =>
    describeFinish({ project, tasks: listTasks(plan), dependencies: linkTasks(links), baseline }, "2026-06-01");
  const links: Links = [["hall", "doors"]];
  const plan = (days: number) => ({ hall: { duration: days }, doors: milestone });
  expect(say(plan(3), null, links)).toBe("doors is planned for 03/06/26");
  expect(say(plan(3), takeBaseline(plan(3), links), links)).toBe("doors is planned for 03/06/26, on plan against First plan");
  expect(say(plan(3), takeBaseline(plan(2), links), links)).toBe("doors is planned for 03/06/26, 1 day late against First plan");
  expect(say(plan(3), takeBaseline(plan(5), links), links)).toBe("doors is planned for 03/06/26, 2 days early against First plan");
  expect(say({ doors: { ...milestone, ...completed } })).toBe("doors was reached on 01/06/26");

  // Without milestones, the last task tells.
  expect(say({ hall: { duration: 4 } })).toBe("The project finishes on 04/06/26");
  expect(say({ hall: { duration: 4 } }, takeBaseline({ hall: { duration: 2 } }))).toBe("The project finishes on 04/06/26, 2 days late against First plan");
  expect(say({ hall: completed, clown: cancelled })).toBe("The project finished on 01/06/26");
  expect(say({ clown: cancelled })).toBe("Every task is cancelled");
  // The baseline was taken before there was anything to plan.
  expect(say({ hall: {} }, takeBaseline({}))).toBe("The project finishes on 01/06/26");
});

test("the completed tasks are counted out of all but the Cancelled ones and the milestones", () => {
  const plan = { hall: completed, food: {}, posters: running, clown: cancelled, doors: { ...milestone, ...completed } };
  expect(countCompleted(listTasks(plan))).toEqual({ completed: 1, all: 3 });
  expect(countCompleted([])).toEqual({ completed: 0, all: 0 });
});

test("a project with only recurring tasks has nothing planned", () => {
  const recurrence = { every: 1, unit: "day" as const, weekdays: [], start: "2026-06-01", end: null };
  const plan = { chore: { ...completed, repeat: { series: "chore", date: "2026-06-01", recurrence, createdBy: "ada", next: null } } };
  expect(summarize(plan)).toEqual({ status: { name: "Not started", reason: "No tasks yet" }, progress: null, nextMilestone: null, finish: null });
  expect(describeFinish({ project, tasks: listTasks(plan), dependencies: [], baseline: null }, "2026-06-01")).toBe(
    "Nothing is planned yet, apart from recurring tasks",
  );
});

test("milestones are listed by the day they are planned for or were reached, and only an open one can be late", () => {
  const plan = {
    doors: { ...milestone, deadline: "2026-06-04" },
    hall: { duration: 5 },
    gate: { ...milestone, ...completed, actualFinish: "2026-06-03", deadline: "2026-06-02" },
    party: { ...milestone, ...cancelled },
  };
  expect(listMilestones({ project, tasks: listTasks(plan), dependencies: linkTasks([["hall", "doors"]]) }, "2026-06-01")).toEqual([
    { id: "gate", title: "gate", day: "2026-06-03", deadline: "2026-06-02", isReached: true, isLate: false },
    { id: "doors", title: "doors", day: "2026-06-05", deadline: "2026-06-04", isReached: false, isLate: true },
  ]);
});
