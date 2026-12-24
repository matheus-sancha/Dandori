import { afterAll, beforeAll, beforeEach, expect, onTestFinished, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { taskStatuses, type Outcome, type Project, type Task } from "../src/model.ts";
import { createProject, createTask, setTaskStatus, updateProject, updateTask } from "../src/server/commands.ts";
import { database } from "../src/server/database.ts";
import { getProject, listProjects, listTasks } from "../src/server/projects.ts";
import { createDatabase } from "./support/database.ts";

const ada = { id: "0b0e7a52-6a0f-4f0e-9a55-3f1f5e3c9a01", githubLogin: "ada-l", name: "Ada Lovelace" };
const grace = { id: "7c1d2f43-2b9e-4c58-8d17-9e2a4b6c8d02", githubLogin: "grace-h", name: "Grace Hopper" };
const nobodysId = "3f2a1b4c-5d6e-4f70-8a91-b2c3d4e5f607";
const noSuchProject = "There is no such project, or you aren't a member of it.";
const noSuchTask = "There is no such task, or you aren't a member of its project.";

let testDatabase: Awaited<ReturnType<typeof createDatabase>>;
let project: Project;
let task: Task;

beforeAll(async () => {
  testDatabase = await createDatabase();
  await migrate(testDatabase.url);
  process.env.DATABASE_URL = testDatabase.url;
  for (const { id, githubLogin, name } of [ada, grace]) {
    await database().query("insert into dandori.people (id, github_login, name) values ($1, $2, $3)", [id, githubLogin, name]);
  }
});

afterAll(async () => {
  await database().end();
  await testDatabase.drop();
});

beforeEach(async () => {
  project = done(await createProject(ada, { name: "Spring fair", startDate: "2026-03-01" }));
  task = done(await createTask(ada, { projectId: project.id, title: "Book the hall" }));
});

function done<T>(outcome: Outcome<T>): T {
  if (!outcome.ok) throw new Error(`Refused: ${outcome.reason}`);
  return outcome.value;
}

const readTask = async () => (await listTasks(ada, project.id)).find(({ id }) => id === task.id);

async function listEntries() {
  const { rows } = await database().query(
    `select task_id as "taskId", author_id as "authorId", now() - at < '1 minute' as "isRecent", action, changes
     from dandori.activity_entries where project_id = $1 order by id`,
    [project.id],
  );
  return rows;
}

test("whoever creates a project leads it, and can change its name and start date", async () => {
  expect(project).toEqual({ id: expect.any(String), name: "Spring fair", startDate: "2026-03-01" });
  const { rows } = await database().query("select person_id, role from dandori.memberships where project_id = $1", [project.id]);
  expect(rows).toEqual([{ person_id: ada.id, role: "Lead" }]);

  done(await updateProject(ada, { projectId: project.id, name: "Summer fair" }));
  done(await updateProject(ada, { projectId: project.id, startDate: "2026-06-01" }));
  expect(await getProject(ada, project.id)).toEqual({ ...project, name: "Summer fair", startDate: "2026-06-01" });
});

test("a task needs only a title", async () => {
  expect(await readTask()).toEqual({
    id: task.id,
    projectId: project.id,
    title: "Book the hall",
    notes: "",
    duration: 1,
    status: "Not Started",
    progress: 0,
    actualStart: null,
    actualFinish: null,
  });
});

test("a task keeps the title, notes, duration and progress it is given", async () => {
  const fields = { title: "Book the town hall", notes: "Ask for the big room.", duration: 3, progress: 40 };
  expect(done(await updateTask(ada, { taskId: task.id, ...fields }))).toEqual({ ...task, ...fields });
  done(await updateTask(ada, { taskId: task.id, notes: "" }));
  expect(await readTask()).toEqual({ ...task, ...fields, notes: "" });
});

test.each([
  [{ duration: 0 }, "The duration has to be a whole number of days, 1 or more."],
  [{ duration: -2 }, "The duration has to be a whole number of days, 1 or more."],
  [{ duration: 1.5 }, "The duration has to be a whole number of days, 1 or more."],
  [{ duration: NaN }, "The duration has to be a whole number of days, 1 or more."],
  [{ duration: 10_001 }, "The duration can't be more than 10,000 days."],
  [{ progress: 101 }, "The progress has to be a whole number from 0 to 100."],
  [{ title: "  " }, "Give the task a title."],
])("%o is refused with the reason", async (fields, reason) => {
  expect(await updateTask(ada, { taskId: task.id, ...fields })).toEqual({ ok: false, reason });
  expect(await readTask()).toEqual(task);
});

test("a project needs a name and a real day to start", async () => {
  expect(await createProject(ada, { name: " ", startDate: "2026-03-01" })).toEqual({ ok: false, reason: "Give the project a name." });
  expect(await createProject(ada, { name: "Fair", startDate: "2026-02-30" })).toEqual({
    ok: false,
    reason: "Give the start date as a day, such as 2026-01-31.",
  });
});

test("a task can move to every status", async () => {
  for (const status of [...taskStatuses].reverse()) {
    done(await setTaskStatus(ada, { taskId: task.id, status }));
    expect(await readTask()).toMatchObject({ status });
  }
});

test("the first day On Going and the day it is Completed are recorded", async () => {
  // These two zones are 26 hours apart, so it is never the same day in both.
  const inZone = (timeZone: string) => {
    process.env.TIME_ZONE = timeZone;
    return new Intl.DateTimeFormat("fr-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  };
  onTestFinished(() => void delete process.env.TIME_ZONE);
  const move = async (status: Task["status"]) => {
    const { actualStart, actualFinish } = done(await setTaskStatus(ada, { taskId: task.id, status }));
    return [actualStart, actualFinish];
  };

  const firstDay = inZone("Etc/GMT+12");
  expect(await move("Paused")).toEqual([null, null]);
  expect(await move("On Going")).toEqual([firstDay, null]);

  const laterDay = inZone("Pacific/Kiritimati");
  expect(laterDay).not.toBe(firstDay);
  await move("Paused");
  expect(await move("On Going")).toEqual([firstDay, null]);
  expect(await move("Completed")).toEqual([firstDay, laterDay]);

  inZone("Etc/GMT+12");
  expect(await move("Completed")).toEqual([firstDay, laterDay]);
  expect(await move("On Going")).toEqual([firstDay, null]);
});

test("a Completed task counts as 100%, and gets its own progress back when it is reopened", async () => {
  done(await updateTask(ada, { taskId: task.id, progress: 40 }));
  expect(done(await setTaskStatus(ada, { taskId: task.id, status: "Completed" })).progress).toBe(100);
  expect((await updateTask(ada, { taskId: task.id, progress: 60 })).ok).toBe(false);
  done(await updateTask(ada, { taskId: task.id, title: "Book a hall" }));
  expect(done(await setTaskStatus(ada, { taskId: task.id, status: "On Going" })).progress).toBe(40);
});

test("every change writes one entry, with who made it, when and what changed", async () => {
  done(await updateProject(ada, { projectId: project.id, name: "Summer fair" }));
  done(await updateTask(ada, { taskId: task.id, title: "Book a hall", duration: 2 }));
  done(await setTaskStatus(ada, { taskId: task.id, status: "Paused" }));

  const byAda = { authorId: ada.id, isRecent: true };
  expect(await listEntries()).toEqual([
    {
      ...byAda,
      taskId: null,
      action: "created the project",
      changes: { name: { from: null, to: "Spring fair" }, startDate: { from: null, to: "2026-03-01" } },
    },
    { ...byAda, taskId: task.id, action: "added the task", changes: { title: { from: null, to: "Book the hall" } } },
    { ...byAda, taskId: null, action: "changed the project", changes: { name: { from: "Spring fair", to: "Summer fair" } } },
    {
      ...byAda,
      taskId: task.id,
      action: "changed the task",
      changes: { title: { from: "Book the hall", to: "Book a hall" }, duration: { from: 1, to: 2 } },
    },
    { ...byAda, taskId: task.id, action: "moved the task", changes: { status: { from: "Not Started", to: "Paused" } } },
  ]);
});

test("a refused change and one that changes nothing write no entry", async () => {
  const before = await listEntries();
  await updateTask(ada, { taskId: task.id, duration: 0 });
  await setTaskStatus(grace, { taskId: task.id, status: "Paused" });
  await updateTask(ada, { taskId: task.id, title: task.title });
  await setTaskStatus(ada, { taskId: task.id, status: task.status });
  await updateProject(ada, { projectId: project.id, name: project.name });
  expect(await listEntries()).toEqual(before);
});

test("a change whose entry can't be written is undone", async () => {
  await database().query("alter table dandori.activity_entries rename to entries_away");
  onTestFinished(async () => void (await database().query("alter table dandori.entries_away rename to activity_entries")));
  await expect(updateTask(ada, { taskId: task.id, title: "Lost" })).rejects.toThrow("activity_entries");
  expect(await readTask()).toEqual(task);
});

test("someone who isn't a member can't read or change a project", async () => {
  expect(await listProjects(grace)).toEqual([]);
  expect(await getProject(grace, project.id)).toBeNull();
  expect(await listTasks(grace, project.id)).toEqual([]);

  const refusals = [
    [await updateProject(grace, { projectId: project.id, name: "Mine" }), noSuchProject],
    [await createTask(grace, { projectId: project.id, title: "Mine" }), noSuchProject],
    [await updateTask(grace, { taskId: task.id, title: "Mine" }), noSuchTask],
    [await setTaskStatus(grace, { taskId: task.id, status: "Cancelled" }), noSuchTask],
  ] as const;
  for (const [outcome, reason] of refusals) expect(outcome).toEqual({ ok: false, reason });
  expect(await getProject(ada, project.id)).toEqual(project);
  expect(await listTasks(ada, project.id)).toEqual([task]);
});

test("a project or task that doesn't exist answers the same as one that isn't yours", async () => {
  for (const id of [nobodysId, "not-an-id"]) {
    expect(await getProject(ada, id)).toBeNull();
    expect(await updateProject(ada, { projectId: id, name: "New" })).toEqual({ ok: false, reason: noSuchProject });
    expect(await setTaskStatus(ada, { taskId: id, status: "Paused" })).toEqual({ ok: false, reason: noSuchTask });
  }
});

test("two changes to one task at the same moment both hold", async () => {
  // With one open connection, the second change would only start when the first is done.
  await Promise.all([1, 2].map(() => database().query("select pg_sleep(0.1)")));
  const [notes, duration] = await Promise.all([
    updateTask(ada, { taskId: task.id, notes: "Ask for the big room." }),
    updateTask(ada, { taskId: task.id, duration: 5 }),
  ]);
  done(notes);
  done(duration);
  expect(await readTask()).toMatchObject({ notes: "Ask for the big room.", duration: 5 });
  // Each entry holds only what its own change did.
  const changed = (await listEntries()).slice(2).map(({ changes }) => Object.keys(changes));
  expect(changed).toHaveLength(2);
  expect(changed).toEqual(expect.arrayContaining([["notes"], ["duration"]]));
});
