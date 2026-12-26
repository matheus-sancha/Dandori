import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { migrate } from "../db/migrate.ts";
import type { Outcome, Participant, Project, Recurrence, Task } from "../src/model.ts";
import { describeFinish, summarizeProject } from "../src/project-status.ts";
import { workOutTasks } from "../src/project-tasks.ts";
import { createAgent, getAgent } from "../src/server/agents.ts";
import { listActivity, summarizeActivity } from "../src/server/activity.ts";
import {
  addBucket,
  addDependency,
  addMember,
  addSubtask,
  changeRecurrence,
  createMilestone,
  createProject,
  createSprint,
  createTask,
  makeRecurring,
  setReviewer,
  setTaskStatus,
  stopRecurrence,
  takeBaseline,
  undoChange,
  updateSubtask,
  updateTask,
} from "../src/server/commands.ts";
import { today } from "../src/server/config.ts";
import { database } from "../src/server/database.ts";
import { listMembers, listPlans, listTasks } from "../src/server/projects.ts";
import { createDatabase } from "./support/database.ts";

/* Recurring tasks against a real Postgres, on days that the tests choose. June 1, 2026 is a Monday. */

const ada = { id: "0b0e7a52-6a0f-4f0e-9a55-3f1f5e3c9a01", kind: "person" as const, githubLogin: "ada-l", name: "Ada Lovelace" };
const grace = { id: "7c1d2f43-2b9e-4c58-8d17-9e2a4b6c8d02", kind: "person" as const, githubLogin: "grace-h", name: "Grace Hopper" };
const alan = { id: "9d3e5f64-7a1b-4c2d-8e3f-4a5b6c7d8e03", kind: "person" as const, githubLogin: "alan-t", name: "Alan Turing" };
const mary = { id: "5b6c7d8e-9f01-4a2b-8c3d-4e5f6a7b8c04", kind: "person" as const, githubLogin: "mary-s", name: "Mary Somerville" };

let testDatabase: Awaited<ReturnType<typeof createDatabase>>;
/** Ada leads it, Grace and Alan are Members, and Mary is the Sponsor. */
let project: Project;
let review: Task;

beforeAll(async () => {
  testDatabase = await createDatabase();
  await migrate(testDatabase.url);
  process.env.DATABASE_URL = testDatabase.url;
  process.env.ALLOWED_GITHUB_ACCOUNTS = "ada-l,grace-h,alan-t,mary-s";
  for (const { id, githubLogin, name } of [ada, grace, alan, mary]) {
    await database().query("insert into dandori.people (id, github_login, name) values ($1, $2, $3)", [id, githubLogin, name]);
  }
});

afterAll(async () => {
  vi.useRealTimers();
  await database().end();
  await testDatabase.drop();
});

beforeEach(async () => {
  goTo("2026-06-01");
  project = done(await createProject(ada, { name: "Spring fair", startDate: "2026-06-01" }));
  for (const [person, role] of [[grace, "Member"], [alan, "Member"], [mary, "Sponsor"]] as const) {
    done(await addMember(ada, { projectId: project.id, memberId: person.id, role }));
  }
  review = await add("Review the budget");
});

/** Makes it noon of a day, in the time zone that everyone shares. */
const goTo = (day: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${day}T12:00:00-03:00`) });

function done<T>(outcome: Outcome<T>): T {
  if (!outcome.ok) throw new Error(`Refused: ${outcome.reason}`);
  return outcome.value;
}

const add = async (title: string, fields: Partial<Parameters<typeof createTask>[1]> = {}) =>
  done(await createTask(ada, { projectId: project.id, title, ...fields }));

const mondays: Recurrence = { every: 1, unit: "week", weekdays: ["Monday"], start: "2026-06-01", end: null };
const repeat = (task: Task, recurrence: Partial<Recurrence> = {}, author: Participant = ada) =>
  makeRecurring(author, { taskId: task.id, ...mondays, ...recurrence });
const move = (task: Task, status: Task["status"], author: Participant = ada) => setTaskStatus(author, { taskId: task.id, status });

const listAll = () => listTasks(ada, project.id);
/** Every repeat as "06-01 Completed", oldest first. */
const listRepeats = async () => (await listAll()).flatMap(({ repeat, status }) => (repeat ? [`${repeat.date.slice(5)} ${status}`] : []));
const findRepeat = async (date: string) => (await listAll()).find(({ repeat }) => repeat?.date === date)!;
/** What happened to a task, oldest first. */
const readWords = async (task: Task) =>
  (await listActivity(ada, { taskId: task.id })).entries.map(({ text }) => text).reverse();

test("a task that repeats every Monday and is closed on a Wednesday skips the Mondays until then", async () => {
  done(await repeat(review));
  expect(await listRepeats()).toEqual(["06-01 Not Started"]);
  goTo("2026-06-17");
  // It is late, and there is still only one.
  expect(await listRepeats()).toEqual(["06-01 Not Started"]);
  done(await move(review, "Completed"));
  expect(await readWords(review)).toEqual([
    "added the task",
    "made it repeat every week on Monday",
    "changed the status from Not Started to Completed",
    "skipped the repeats of 08/06/26 and 15/06/26",
  ]);

  goTo("2026-06-21");
  expect(await listRepeats()).toEqual(["06-01 Completed"]);
  goTo("2026-06-22");
  expect(await listRepeats()).toEqual(["06-01 Completed", "06-22 Not Started"]);
  expect(await readWords(await findRepeat("2026-06-22"))).toEqual(["made it come back on 22/06/26"]);
});

test.each<[string, Partial<Recurrence>, string, string]>([
  ["a daily one that is closed on its day comes back the next day", { unit: "day" }, "2026-06-01", "2026-06-02"],
  ["one every 3 days skips a date", { unit: "day", every: 3 }, "2026-06-05", "2026-06-07"],
  ["one every 2 weeks on two weekdays comes on the second one", { every: 2, weekdays: ["Thursday", "Monday"] }, "2026-06-02", "2026-06-04"],
  ["and then after the week in between", { every: 2, weekdays: ["Monday", "Thursday"] }, "2026-06-04", "2026-06-15"],
  ["a monthly one comes on the same day", { unit: "month" }, "2026-06-10", "2026-07-01"],
  ["a monthly one on day 31 comes on the last day of June", { unit: "month", start: "2026-05-31" }, "2026-06-01", "2026-06-30"],
  // The first one is planned for the day it starts, and can be done before that.
  ["one that is closed before its own date comes back after that date", { start: "2026-06-08" }, "2026-06-02", "2026-06-15"],
])("%s", async (_, recurrence, closedOn, nextOn) => {
  done(await repeat(review, recurrence));
  goTo(closedOn);
  done(await move(review, "Completed"));
  const dayBefore = new Date(Date.parse(nextOn) - 86_400_000).toISOString().slice(0, 10);
  goTo(dayBefore);
  expect(await listRepeats()).toHaveLength(1);
  goTo(nextOn);
  expect((await listRepeats()).at(-1)).toBe(`${nextOn.slice(5)} Not Started`);
});

test("a repeat that nobody looked at is there from its own date on, and what came after it is skipped", async () => {
  done(await repeat(review));
  done(await move(review, "Cancelled"));
  goTo("2026-06-24");
  expect(await listRepeats()).toEqual(["06-01 Cancelled", "06-08 Not Started"]);
  done(await move(await findRepeat("2026-06-08"), "Completed"));
  expect((await readWords(await findRepeat("2026-06-08"))).at(-1)).toBe("skipped the repeats of 15/06/26 and 22/06/26");
  expect(await listRepeats()).toHaveLength(2);
  goTo("2026-06-29");
  expect((await listRepeats()).at(-1)).toBe("06-29 Not Started");
});

test("readers who open the project at the same moment on that date find one repeat", async () => {
  done(await repeat(review));
  done(await move(review, "Completed"));
  goTo("2026-06-08");
  const readings = await Promise.all([ada, grace, alan, ada, grace].map((reader) => listTasks(reader, project.id)));
  for (const tasks of readings) expect(tasks.filter(({ repeat }) => repeat?.date === "2026-06-08")).toHaveLength(1);
  expect(await listRepeats()).toEqual(["06-01 Completed", "06-08 Not Started"]);
});

test("a new repeat is a copy of the last one, with its subtasks open again and without a sprint", async () => {
  const [bucket] = done(await addBucket(ada, { projectId: project.id, name: "Money" }));
  const fields = {
    notes: "Compare it with the bills.",
    duration: 3,
    priority: "Important" as const,
    assignees: [grace.id, alan.id],
    bucket: bucket!.id,
    tags: ["money", "weekly"],
    attachments: [{ name: "Budget", url: "https://example.com/budget" }],
    githubLinks: ["ada-l/budget#7"],
  };
  const sprint = done(await createSprint(ada, { projectId: project.id, name: "Sprint 1", start: "2026-06-01", end: "2026-06-14" }));
  const task = await add("Check the budget", { ...fields, sprint: sprint.id, deadline: "2026-06-05", earliestStart: "2026-06-02" });
  done(await setReviewer(ada, { taskId: task.id, reviewer: ada.id }));
  done(await addSubtask(ada, { taskId: task.id, title: "Add up the bills", assignees: [alan.id, grace.id], dueDate: "2026-06-02" }));
  const { subtasks } = done(await addSubtask(ada, { taskId: task.id, title: "Ask the bank" }));

  // What only fits the plan goes when it leaves the plan.
  expect(done(await repeat(task))).toMatchObject({ sprint: null, deadline: null, earliestStart: null, reviewer: ada.id });
  expect((await readWords(task)).at(-1)).toBe(
    'made it repeat every week on Monday, took it out of the sprint "Sprint 1", removed the deadline, and removed the earliest start',
  );
  done(await updateSubtask(ada, { subtaskId: subtasks[0]!.id, status: "Completed" }));
  done(await updateSubtask(ada, { subtaskId: subtasks[1]!.id, status: "Cancelled" }));
  done(await move(task, "In Review", grace));
  done(await move(task, "Completed"));

  goTo("2026-06-08");
  const copy = await findRepeat("2026-06-08");
  const first = (await listAll()).find(({ id }) => id === task.id)!;
  const subtask = { id: expect.any(String), status: "Not Started", progress: 0, actualFinish: null };
  expect(copy).toEqual({
    ...first,
    id: expect.any(String),
    status: "Not Started",
    progress: 0,
    actualStart: null,
    actualFinish: null,
    attachments: [{ ...fields.attachments[0], id: expect.any(String) }],
    githubLinks: [{ ...first.githubLinks[0], id: expect.any(String) }],
    subtasks: [
      // It is due as long after the start as the last one was.
      { ...subtask, title: "Add up the bills", assignees: [alan.id, grace.id], dueDate: "2026-06-09" },
      { ...subtask, title: "Ask the bank", assignees: [], dueDate: null },
    ],
    repeat: { ...first.repeat, date: "2026-06-08" },
  });
  expect(copy).toMatchObject({ ...fields, attachments: [{}], githubLinks: [{ repo: "ada-l/budget", number: 7 }], bucket, tags: [{ name: "money" }, { name: "weekly" }], reviewer: ada.id, sprint: null });
  expect([copy.id, copy.subtasks[0]!.id, copy.attachments[0]!.id, copy.githubLinks[0]!.id]).not.toEqual([
    first.id,
    first.subtasks[0]!.id,
    first.attachments[0]!.id,
    first.githubLinks[0]!.id,
  ]);
});

test("a recurring task can't be linked, and a linked task or a milestone can't be made recurring", async () => {
  const hall = await add("Book the hall");
  const milestone = done(await createMilestone(ada, { projectId: project.id, title: "Doors open" }));
  done(await repeat(review));
  const reason = '"Review the budget" repeats on fixed dates, so it can\'t be linked to other tasks.';
  expect(await addDependency(ada, { predecessor: review.id, successor: hall.id })).toEqual({ ok: false, reason });
  expect(await addDependency(ada, { predecessor: hall.id, successor: review.id })).toEqual({ ok: false, reason });
  expect(await addDependency(ada, { predecessor: review.id, successor: milestone.id })).toEqual({ ok: false, reason });

  done(await addDependency(ada, { predecessor: hall.id, successor: milestone.id }));
  expect(await repeat(hall)).toEqual({
    ok: false,
    reason: "A linked task moves with the plan, so it can't repeat on fixed dates. Remove its links first.",
  });
  expect(await repeat(milestone)).toEqual({ ok: false, reason: "A milestone is a moment in the plan, so it can't repeat." });
  expect(await repeat(review)).toEqual({ ok: false, reason: "This task already repeats." });
});

test("a recurring task keeps its fixed dates", async () => {
  const sprint = done(await createSprint(ada, { projectId: project.id, name: "Sprint 1", start: "2026-06-01", end: "2026-06-14" }));
  const { entry } = (await updateTask(ada, { taskId: review.id, earliestStart: "2026-06-03" })) as { entry: string };
  done(await repeat(review));
  const reason = "A recurring task starts and is due on fixed dates, so it has no earliest start, deadline or sprint.";
  for (const fields of [{ earliestStart: "2026-06-03" }, { deadline: "2026-06-03" }, { sprint: sprint.id }]) {
    expect(await updateTask(ada, { taskId: review.id, ...fields })).toEqual({ ok: false, reason });
  }
  expect((await undoChange(ada, { entryId: entry })).ok).toBe(false);
  // Longer work is due later, and starts on the same day.
  done(await updateTask(ada, { taskId: review.id, duration: 4, earliestStart: null }));
  done(await move(review, "On Going"));
  goTo("2026-06-10");
  expect((await workOut()).dates.get(review.id)).toEqual({ start: "2026-06-01", finish: "2026-06-04" });
});

/** The project's dates and flags, as the screens have them. */
async function workOut() {
  const [plan] = await listPlans(ada, project.id);
  const [members, activity] = [await listMembers(ada, project.id), await summarizeActivity(ada, project.id)];
  return { plan: plan!, ...workOutTasks({ ...plan!, members, activity }, today()) };
}

test.each([
  ["that starts later than everything else", { start: "2026-08-03" }],
  ["that is late", { start: "2026-04-06" }],
])("adding a recurring task %s changes nothing about the plan", async (_, fields) => {
  const hall = await add("Book the hall", { duration: 5 });
  const posters = await add("Print the posters", { duration: 2 });
  done(await addDependency(ada, { predecessor: hall.id, successor: posters.id }));
  done(await updateTask(ada, { taskId: hall.id, status: "On Going", progress: 40 }));
  done(await takeBaseline(ada, { projectId: project.id, name: "First plan" }));
  const read = async () => {
    const { plan, dates } = await workOut();
    const others = Object.fromEntries([...dates].filter(([id]) => id === hall.id || id === posters.id || id === review.id));
    return { dates: others, summary: summarizeProject(plan, today()), sentence: describeFinish(plan, today()) };
  };
  const before = await read();
  expect(before.summary).toMatchObject({ status: { name: "On track" }, finish: "2026-06-07" });

  const chore = await add("Water the plants", { duration: 30 });
  done(await repeat(chore, fields));
  expect(await read()).toEqual(before);
  done(await move(chore, "On Going"));
  expect(await read()).toEqual(before);
  done(await move(chore, "Completed"));
  expect(await read()).toEqual(before);
  expect(done(await takeBaseline(ada, { projectId: project.id, name: "Second plan" })).tasks).not.toHaveProperty(chore.id);
});

test("a repeat is Late from the day after it was due, and never Unplaced", async () => {
  done(await updateTask(ada, { taskId: review.id, duration: 2 }));
  done(await repeat(review));
  const readFlags = async () => {
    const { plan, flagsOf } = await workOut();
    return flagsOf(plan.tasks.find(({ id }) => id === review.id)!).map(({ label }) => label);
  };
  goTo("2026-06-02");
  expect(await readFlags()).toEqual([]);
  goTo("2026-06-03");
  expect(await readFlags()).toEqual(["Late, due 02/06/26"]);
  done(await move(review, "Completed"));
  expect(await readFlags()).toEqual([]);
});

test("no repeat comes after the last day", async () => {
  expect(await repeat(review, { start: "2026-06-02", end: "2026-06-07" })).toEqual({
    ok: false,
    reason: "It would end before the first date it repeats on. Pick a later last day.",
  });
  done(await repeat(review, { end: "2026-06-14" }));
  done(await move(review, "Completed"));
  goTo("2026-06-08");
  expect((await listRepeats()).at(-1)).toBe("06-08 Not Started");
  done(await move(await findRepeat("2026-06-08"), "Completed"));
  goTo("2026-07-06");
  expect(await listRepeats()).toHaveLength(2);
  expect((await findRepeat("2026-06-08")).repeat!.next).toBeNull();
});

test("whoever may add tasks can make one recurring, and only the Lead or whoever did can change or stop it", async () => {
  expect(await repeat(review, {}, mary)).toEqual({ ok: false, reason: "The Sponsor can see a project but not add tasks to it." });
  // It isn't assigned to Grace, who may add tasks.
  done(await repeat(review, {}, grace));
  const change = (author: Participant, every: number) => changeRecurrence(author, { taskId: review.id, every });
  const reason = "Only the project's Lead and whoever made this task repeat can change or stop that.";
  for (const author of [alan, mary]) {
    expect(await change(author, 2)).toEqual({ ok: false, reason });
    expect(await stopRecurrence(author, { taskId: review.id })).toEqual({ ok: false, reason });
  }
  // Being assigned to it doesn't help.
  done(await updateTask(ada, { taskId: review.id, assign: [alan.id] }));
  expect(await change(alan, 2)).toEqual({ ok: false, reason });
  done(await change(grace, 2));
  done(await change(ada, 3));
  done(await stopRecurrence(grace, { taskId: review.id }));
  done(await change(ada, 1));
  done(await stopRecurrence(ada, { taskId: review.id }));

  const hall = await add("Book the hall");
  expect(await stopRecurrence(ada, { taskId: hall.id })).toEqual({ ok: false, reason: "This task doesn't repeat." });
});

test("a recurring task that is stopped doesn't come back, until someone lets it", async () => {
  done(await repeat(review));
  goTo("2026-06-09");
  done(await stopRecurrence(ada, { taskId: review.id }));
  expect((await readWords(review)).slice(-2)).toEqual(["stopped it from repeating", "skipped the repeat of 08/06/26"]);
  done(await move(review, "Completed"));
  goTo("2026-06-30");
  // What is there stays beside the plan.
  expect(await listRepeats()).toEqual(["06-01 Completed"]);

  done(await changeRecurrence(ada, { taskId: review.id }));
  expect((await readWords(review)).at(-1)).toBe("made it repeat again, every week on Monday");
  expect(await listRepeats()).toHaveLength(1);
  goTo("2026-07-06");
  expect((await listRepeats()).at(-1)).toBe("07-06 Not Started");
});

test("a change counts from tomorrow on, and moves a repeat that is still to come", async () => {
  done(await repeat(review, { start: "2026-06-08" }));
  expect(done(await changeRecurrence(ada, { taskId: review.id, weekdays: ["Friday"], start: "2026-06-01" })).repeat).toMatchObject({
    date: "2026-06-05",
    next: "2026-06-12",
  });
  expect((await readWords(review)).at(-1)).toBe("changed how it repeats from every week on Monday to every week on Friday");
  expect(await changeRecurrence(ada, { taskId: review.id, end: "2026-06-04" })).toMatchObject({ ok: false });

  // The one that is open keeps its date, and what it skipped until now is noted.
  goTo("2026-06-15");
  expect(done(await changeRecurrence(ada, { taskId: review.id, unit: "day", every: 2 })).repeat).toMatchObject({ date: "2026-06-05", next: "2026-06-17" });
  expect((await readWords(review)).at(-1)).toBe("skipped the repeat of 12/06/26");
  done(await move(review, "Completed"));
  expect((await readWords(review)).at(-1)).toBe("changed the status from Not Started to Completed");
  goTo("2026-06-17");
  expect(await listRepeats()).toEqual(["06-05 Completed", "06-17 Not Started"]);
});

test("only one repeat is open at a time", async () => {
  done(await repeat(review));
  done(await move(review, "Completed"));
  done(await move(review, "On Going"));
  goTo("2026-06-09");
  expect(await listRepeats()).toEqual(["06-01 On Going"]);
  done(await move(review, "Completed"));
  // Nobody read the project since, and the next one is there all the same.
  goTo("2026-06-15");
  const reason = "The next repeat of this task is already there, and only one is open at a time.";
  expect(await move(review, "On Going")).toEqual({ ok: false, reason });
  expect(await listRepeats()).toEqual(["06-01 Completed", "06-15 Not Started"]);
  done(await move(review, "Cancelled"));
  expect(await move(review, "Not Started")).toEqual({ ok: false, reason });
});

test("a recurring task of an agent needs a reviewer, each time it comes", async () => {
  const { token } = done(await createAgent(ada, { name: "Engineer", icon: "Engineer" }));
  const agent = (await getAgent(token))!;
  done(await addMember(ada, { projectId: project.id, memberId: agent.id, role: "Member" }));
  done(await updateTask(ada, { taskId: review.id, assign: [agent.id] }));
  done(await repeat(review, { unit: "day" }));
  const readFlags = async (task: Task) => (await workOut()).flagsOf(task).map(({ label }) => label);
  expect(await readFlags(await findRepeat("2026-06-01"))).toEqual(["Needs reviewer"]);
  expect((await move(review, "Completed", agent)).ok).toBe(false);

  done(await setReviewer(ada, { taskId: review.id, reviewer: ada.id }));
  done(await move(review, "In Review", agent));
  done(await move(review, "Completed"));
  goTo("2026-06-02");
  const next = await findRepeat("2026-06-02");
  expect(next).toMatchObject({ assignees: [agent.id], reviewer: ada.id });
  expect(await move(next, "Completed", agent)).toMatchObject({ ok: false, reason: "Ada Lovelace has to approve this task first. Move it to In Review to hand it over." });
});

test.each<[Partial<Recurrence>, string]>([
  [{ every: 0 }, "How often it repeats has to be a whole number, 1 or more."],
  [{ every: 1.5 }, "How often it repeats has to be a whole number, 1 or more."],
  [{ every: NaN }, "How often it repeats has to be a whole number, 1 or more."],
  [{ every: 366 }, "A task can't repeat less often than every 365 days, weeks or months."],
  [{ weekdays: [] }, "Pick at least one weekday to repeat on."],
  [{ start: "" }, "Give the day it repeats from, such as 2026-01-31."],
  [{ unit: "year" as "day" }, "A task can repeat every day, week, month."],
])("%o is refused with the reason", async (recurrence, reason) => {
  expect(await repeat(review, recurrence)).toEqual({ ok: false, reason });
  done(await move(review, "Completed"));
  expect(await repeat(review)).toEqual({ ok: false, reason: "This task is Completed. Move it to another status first." });
});
