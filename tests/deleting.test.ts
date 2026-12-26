import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import type { Outcome, Project } from "../src/model.ts";
import { addDays } from "../src/schedule.ts";
import { listActivity } from "../src/server/activity.ts";
import { createAgent, deleteAgent, getAgent, listAgents, replaceToken } from "../src/server/agents.ts";
import {
  addBucket,
  addDependency,
  addMember,
  addSubtask,
  createMilestone,
  createProject,
  createSprint,
  createTask,
  deleteProject,
  deleteTask,
  makeRecurring,
  postNote,
  removeDependency,
  removeMember,
  setReviewer,
  setTaskStatus,
  takeBaseline,
  undoChange,
} from "../src/server/commands.ts";
import { today } from "../src/server/config.ts";
import { database } from "../src/server/database.ts";
import { listBaselines, listDependencies, listGoals, listPeopleToAdd, listProjects, listTasks } from "../src/server/projects.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase } from "./support/database.ts";
import { findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* What is deleted for good: tasks, milestones, projects and agents. */

const ada = { id: "0b0e7a52-6a0f-4f0e-9a55-3f1f5e3c9a01", kind: "person" as const, githubLogin: "ada-l", name: "Ada Lovelace" };
const grace = { id: "7c1d2f43-2b9e-4c58-8d17-9e2a4b6c8d02", kind: "person" as const, githubLogin: "grace-h", name: "Grace Hopper" };

let testDatabase: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let sessions: Awaited<ReturnType<typeof signIn>>[];
/** Ada leads it, and Grace is a Member. */
let project: Project;

beforeAll(async () => {
  testDatabase = await createDatabase();
  await migrate(testDatabase.url);
  process.env.DATABASE_URL = testDatabase.url;
  process.env.ALLOWED_GITHUB_ACCOUNTS = "ada-l,grace-h";
  for (const { id, githubLogin, name } of [ada, grace]) {
    await database().query("insert into dandori.people (id, github_login, name) values ($1, $2, $3)", [id, githubLogin, name]);
  }
  app = await startApp({ ...inject("appSettings"), DATABASE_URL: testDatabase.url, ALLOWED_GITHUB_ACCOUNTS: "ada-l,grace-h" });
  chrome = await launchChrome();
  sessions = [await signIn(chrome, app.url, "ada-l"), await signIn(chrome, app.url, "grace-h")];
}, 30_000);

afterAll(async () => {
  await chrome.close();
  app.stop();
  await database().end();
  await testDatabase.drop();
});

beforeEach(async () => {
  project = done(await createProject(ada, { name: "Spring fair", startDate: "2090-03-01" }));
  done(await addMember(ada, { projectId: project.id, memberId: grace.id, role: "Member" }));
});

function done<T>(outcome: Outcome<T>): T {
  if (!outcome.ok) throw new Error(`Refused: ${outcome.reason}`);
  return outcome.value;
}

const refused = (reason: string) => ({ ok: false, reason });
const addTask = async (title: string, fields = {}) => done(await createTask(ada, { projectId: project.id, title, ...fields }));
const link = async (predecessor: string, successor: string) => done(await addDependency(ada, { predecessor, successor }));
const listTitles = async () => (await listTasks(ada, project.id)).map(({ title }) => title);
const openAgent = async (name: string) => {
  const { id, token } = done(await createAgent(ada, { name, icon: "Engineer" }));
  return { id, token, agent: (await getAgent(token))! };
};

/** A project where everything that can hang on a task or a project does. */
async function fillProject() {
  const projectId = project.id;
  const { agent } = await openAgent("Engineer");
  done(await addMember(ada, { projectId, memberId: agent.id, role: "Member" }));
  const [bucket] = done(await addBucket(ada, { projectId, name: "Venue" }));
  const sprint = done(await createSprint(ada, { projectId, name: "Sprint 1", start: "2090-03-01", end: "2090-03-14" }));
  const visit = await addTask("Visit the halls", { duration: 3 });
  const book = await addTask("Book the hall", {
    bucket: bucket!.id,
    sprint: sprint.id,
    assignees: [agent.id],
    tags: ["venue"],
    attachments: [{ name: "Offer", url: "https://example.com/offer" }],
    githubLinks: ["ada-l/fair#12"],
  });
  const milestone = done(await createMilestone(ada, { projectId, title: "Hall booked", goals: ["A fair for the street"] }));
  await link(visit.id, book.id);
  await link(book.id, milestone.id);
  done(await setReviewer(ada, { taskId: book.id, reviewer: grace.id }));
  done(await addSubtask(ada, { taskId: book.id, title: "Sign", assignees: [grace.id] }));
  done(await postNote(agent, { taskId: book.id, text: "Nobody answers.", isBlocked: true }));
  done(await setTaskStatus(ada, { taskId: book.id, status: "On Going" }));
  done(await setTaskStatus(ada, { taskId: book.id, status: "Paused" }));
  const water = await addTask("Water the plants");
  done(await makeRecurring(ada, { taskId: water.id, every: 1, unit: "week", weekdays: ["Monday"], start: "2090-03-06" }));
  done(await takeBaseline(ada, { projectId, name: "First plan" }));
  return { visit, book, milestone };
}

test("a deleted task is gone with everything that hangs on it, and what waited on it doesn't any more", async () => {
  const { visit, book, milestone } = await fillProject();
  done(await deleteTask(ada, { taskId: book.id }));
  expect(await listTitles()).toEqual(["Visit the halls", "Hall booked", "Water the plants"]);
  expect(await listDependencies(ada, project.id)).toEqual([]);
  expect(await listGoals(ada, project.id)).toMatchObject([{ milestone: milestone.id }]);
  expect(Object.keys((await listBaselines(ada, project.id))[0]!.tasks).toSorted()).toEqual([visit.id, milestone.id].toSorted());

  const { entries } = await listActivity(ada, { projectId: project.id });
  expect(entries[0]).toMatchObject({ text: 'removed the link to "Book the hall"', task: { title: "Hall booked" } });
  expect(entries.map(({ task }) => task.title)).not.toContain("Book the hall");
  const { rows } = await database().query("select author_id, changes from dandori.activity_entries where project_id = $1 and action = 'deleted the task'", [project.id]);
  expect(rows).toEqual([{ author_id: ada.id, changes: { task: { from: "Book the hall", to: null } } }]);
});

test("a milestone is deleted with its goals, and one is reached when the last open task before it is deleted", async () => {
  const [hall, band] = [await addTask("Book the hall"), await addTask("Find a band")];
  const booked = done(await createMilestone(ada, { projectId: project.id, title: "All booked", goals: ["A fair for the street"] }));
  for (const { id } of [hall, band]) await link(id, booked.id);
  done(await setTaskStatus(ada, { taskId: hall.id, status: "Completed" }));
  const readMilestone = async () => (await listTasks(ada, project.id)).find(({ id }) => id === booked.id);
  expect(await readMilestone()).toMatchObject({ status: "Not Started" });
  done(await deleteTask(ada, { taskId: band.id }));
  expect(await readMilestone()).toMatchObject({ status: "Completed" });

  // Without anything before it, nothing says that it is reached.
  done(await deleteTask(ada, { taskId: hall.id }));
  expect(await readMilestone()).toMatchObject({ status: "Not Started" });
  done(await deleteTask(ada, { taskId: booked.id }));
  expect(await listTitles()).toEqual([]);
  expect(await listGoals(ada, project.id)).toEqual([]);
});

test("a recurring task stops coming back when its latest repeat is deleted, and not with an earlier one", async () => {
  const { id: taskId } = await addTask("Water the plants");
  done(await makeRecurring(ada, { taskId, every: 1, unit: "day", start: addDays(today(), -5) }));
  done(await setTaskStatus(ada, { taskId, status: "Completed" }));
  /** As if a day has passed, so that the next one comes. */
  const comeBack = () => database().query("update dandori.recurrences set next_on = $2 where project_id = $1", [project.id, today()]);
  await comeBack();
  const [first, second] = (await listTasks(ada, project.id)).sort((a, b) => (a.repeat!.date < b.repeat!.date ? -1 : 1));
  expect(second).toMatchObject({ status: "Not Started", repeat: { date: today() } });

  done(await deleteTask(ada, { taskId: first!.id }));
  expect(await listTasks(ada, project.id)).toMatchObject([{ id: second!.id, repeat: { next: addDays(today(), 1) } }]);
  done(await setTaskStatus(ada, { taskId: second!.id, status: "Completed" }));
  await database().query("update dandori.tasks set repeats_on = $2 where id = $1", [second!.id, addDays(today(), -1)]);
  await comeBack();
  const latest = (await listTasks(ada, project.id)).find(({ status }) => status === "Not Started")!;
  done(await deleteTask(ada, { taskId: latest.id }));
  expect(await listTasks(ada, project.id)).toMatchObject([{ id: second!.id, repeat: { next: null } }]);

  done(await deleteTask(ada, { taskId: second!.id }));
  expect(await listTitles()).toEqual([]);
  expect((await database().query("select from dandori.recurrences where project_id = $1", [project.id])).rowCount).toBe(0);
});

test("a link to a deleted task can't be brought back", async () => {
  const [visit, book] = [await addTask("Visit the halls"), await addTask("Book the hall")];
  const { id: dependencyId } = await link(visit.id, book.id);
  const removed = await removeDependency(ada, { dependencyId });
  done(removed);
  done(await deleteTask(ada, { taskId: visit.id }));
  expect(await undoChange(ada, { entryId: (removed as { entry: string }).entry })).toEqual(
    refused("The task that it was linked to is deleted, so that can't be undone any more."),
  );
});

test("a deleted project leaves nothing behind, and the others stay as they are", async () => {
  const other = project;
  await addTask("Stay here");
  project = done(await createProject(ada, { name: "Summer camp", startDate: "2090-03-01" }));
  done(await addMember(ada, { projectId: project.id, memberId: grace.id, role: "Member" }));
  const { book } = await fillProject();
  done(await deleteProject(ada, { projectId: project.id }));
  for (const person of [ada, grace]) expect((await listProjects(person)).map(({ id }) => id)).not.toContain(project.id);

  const { rows: tables } = await database().query<{ name: string; field: string }>(
    `select table_name as name, column_name as field from information_schema.columns
     where table_schema = 'dandori' and (column_name in ('project_id', 'task_id') or (table_name = 'projects' and column_name = 'id'))`,
  );
  expect(tables.length).toBeGreaterThan(15);
  for (const { name, field } of tables) {
    const { rowCount } = await database().query(`select from dandori.${name} where ${field} = $1`, [field === "task_id" ? book.id : project.id]);
    expect([name, rowCount]).toEqual([name, 0]);
  }
  expect((await listTasks(ada, other.id)).map(({ title }) => title)).toEqual(["Stay here"]);
});

test("only the Lead deletes tasks and the project", async () => {
  const { book } = await fillProject();
  const theirs = done(await createTask(grace, { projectId: project.id, title: "Bake a cake", assignees: [grace.id] }));
  const engineer = (await listAgents(ada)).find(({ id }) => book.assignees.includes(id))!;
  for (const taskId of [book.id, theirs.id]) {
    for (const member of [grace, engineer]) expect(await deleteTask(member, { taskId })).toEqual(refused("Only the project's Lead can delete a task."));
  }
  expect((await deleteProject(grace, { projectId: project.id })).ok).toBe(false);
  done(await removeMember(ada, { projectId: project.id, memberId: grace.id }));
  expect(await deleteTask(grace, { taskId: book.id })).toEqual(refused("There is no such task, or you aren't a member of its project."));
  expect(await deleteProject(grace, { projectId: project.id })).toEqual(refused("There is no such project, or you aren't a member of it."));
  expect(await listTitles()).toContain("Bake a cake");
});

test("an agent is deleted once it is in no project, and its name stays on what it did", async () => {
  const { id, token, agent } = await openAgent("Scout");
  const task = await addTask("Book the hall");
  done(await addMember(ada, { projectId: project.id, memberId: id, role: "Member" }));
  done(await postNote(agent, { taskId: task.id, text: "Called the hall." }));
  expect(await deleteAgent(ada, id)).toEqual(refused("Scout is still in Spring fair. Remove it there under Members first."));
  expect(await getAgent(token)).toEqual(agent);

  done(await removeMember(ada, { projectId: project.id, memberId: id }));
  const notTheirs = refused("There is no such agent, or it isn't yours.");
  expect(await deleteAgent(grace, id)).toEqual(notTheirs);
  done(await deleteAgent(ada, id));
  expect(await getAgent(token)).toBeNull();
  expect((await listAgents(ada)).map((agent) => agent.id)).not.toContain(id);
  expect((await listPeopleToAdd(ada, project.id)).map((person) => person.id)).not.toContain(id);
  expect(await replaceToken(ada, id)).toEqual(notTheirs);
  expect(await deleteAgent(ada, id)).toEqual(notTheirs);
  expect((await listActivity(ada, { taskId: task.id })).entries[0]).toMatchObject({ author: { name: "Scout" }, text: "Called the hall." });
});

/** Opens a page as Ada (0) or as Grace (1), and closes it after the test. */
async function openPage(who: 0 | 1, path: string, screen = {}) {
  const page = await chrome.newPage({ baseURL: app.url, storageState: sessions[who], ...screen });
  await page.goto(path);
  return Object.assign(page, { [Symbol.asyncDispose]: () => page.context().close() });
}
const card = (page: Page, title: string) => page.getByRole("link", { name: title });

test("the Lead deletes a task from its details, after a warning that Cancel takes back", async () => {
  const task = await addTask("Book the hall");
  await addTask("Find a band");
  const address = `/projects/${project.id}/board?task=${task.id}`;
  await using hers = await openPage(1, address);
  await hers.getByRole("dialog", { name: "Book the hall" }).waitFor();
  expect(await hers.getByRole("button", { name: "Delete" }).count()).toBe(0);

  await using page = await openPage(0, address);
  const question = page.getByRole("dialog", { name: "Delete “Book the hall”" });
  await page.getByRole("button", { name: "Delete “Book the hall”" }).click();
  await question.getByText("This can’t be undone.").waitFor();
  expect(await question.innerText()).not.toContain("stops repeating");
  await question.getByRole("button", { name: "Cancel" }).click();
  expect(await listTitles()).toContain("Book the hall");
  await page.getByRole("button", { name: "Delete “Book the hall”" }).click();
  await question.getByRole("button", { name: "Delete" }).click();
  await card(page, "Book the hall").waitFor({ state: "detached" });
  await page.waitForURL(`/projects/${project.id}/board`);
  await card(page, "Find a band").waitFor();
  expect(await listTitles()).toEqual(["Find a band"]);
});

test("the Lead deletes a project in its settings, once its name is typed", async () => {
  await addTask("Book the hall");
  await using page = await openPage(0, `/projects/${project.id}/settings`, phone);
  await page.getByRole("button", { name: "Delete Spring fair" }).click();
  const question = page.getByRole("dialog", { name: "Delete Spring fair" });
  await question.getByText("This deletes 1 task for 2 members. It can’t be undone.").waitFor();
  const confirm = question.getByRole("button", { name: "Delete" });
  expect(await confirm.isDisabled()).toBe(true);
  await question.getByLabel("Type “Spring fair” to go on").fill("Spring");
  expect(await confirm.isDisabled()).toBe(true);
  expect(await findSidewaysScrolling(page)).toEqual([]);
  await question.getByLabel("Type “Spring fair” to go on").fill("Spring fair");
  await confirm.click();
  await page.waitForURL("/projects");
  expect((await listProjects(ada)).map(({ id }) => id)).not.toContain(project.id);
  expect((await page.goto(`/projects/${project.id}/settings`))!.status()).toBe(404);
});

test("someone deletes an agent in Settings, and is told when it is still in a project", async () => {
  const { id } = await openAgent("Ranger");
  done(await addMember(ada, { projectId: project.id, memberId: id, role: "Member" }));
  await using page = await openPage(0, "/settings");
  const agents = page.getByRole("list", { name: "Your agents" });
  await page.getByRole("button", { name: "Change Ranger" }).click();
  const deleteIt = async () => {
    await page.getByRole("button", { name: "Delete Ranger" }).click();
    await page.getByRole("dialog", { name: "Delete Ranger" }).getByRole("button", { name: "Delete" }).click();
  };
  await deleteIt();
  await agents.getByText("Ranger is still in Spring fair. Remove it there under Members first.").waitFor();
  done(await removeMember(ada, { projectId: project.id, memberId: id }));
  await deleteIt();
  await agents.getByText("Ranger").first().waitFor({ state: "detached" });
});
