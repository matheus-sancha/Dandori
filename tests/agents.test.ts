import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { agentIcons, type Agent, type Outcome, type Project, type Task } from "../src/model.ts";
import { listActivity } from "../src/server/activity.ts";
import { createAgent, deleteAgent, getAgent, listAgents, replaceToken, revokeToken, updateAgent } from "../src/server/agents.ts";
import {
  addBucket,
  addDependency,
  addMember,
  addSubtask,
  changeRole,
  createGoal,
  createMilestone,
  createProject,
  createSprint,
  createTask,
  createTaskInput,
  postNote,
  setReviewer,
  submitForReview,
  updateTaskInput,
} from "../src/server/commands.ts";
import { database } from "../src/server/database.ts";
import { listMembers, listPeopleToAdd, listProjects, listTasks } from "../src/server/projects.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase } from "./support/database.ts";
import { askTool, connect, initialize } from "./support/mcp-client.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

const ada = { id: "0b0e7a52-6a0f-4f0e-9a55-3f1f5e3c9a01", kind: "person" as const, githubLogin: "ada-l", name: "Ada Lovelace" };
const grace = { id: "7c1d2f43-2b9e-4c58-8d17-9e2a4b6c8d02", kind: "person" as const, githubLogin: "grace-h", name: "Grace Hopper" };
/** She signed in once, and has been taken off the list since. */
const mary = { id: "5b6c7d8e-9f01-4a2b-8c3d-4e5f6a7b8c04", kind: "person" as const, githubLogin: "mary-s", name: "Mary Somerville" };
const notTheirs = { ok: false, reason: "There is no such agent, or it isn't yours." };

let testDatabase: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let session: Awaited<ReturnType<typeof signIn>>;
let project: Project;
/** Ada's, in her project. */
let engineer: Agent;
let token: string;

beforeAll(async () => {
  testDatabase = await createDatabase();
  await migrate(testDatabase.url);
  process.env.DATABASE_URL = testDatabase.url;
  process.env.ALLOWED_GITHUB_ACCOUNTS = "ada-l,grace-h";
  for (const { id, githubLogin, name } of [ada, grace, mary]) {
    await database().query("insert into dandori.people (id, github_login, name) values ($1, $2, $3)", [id, githubLogin, name]);
  }
  app = await startApp({ ...inject("appSettings"), DATABASE_URL: testDatabase.url, ALLOWED_GITHUB_ACCOUNTS: "ada-l,grace-h" });
  chrome = await launchChrome();
  session = await signIn(chrome, app.url, "ada-l");
}, 30_000);

afterAll(async () => {
  await chrome.close();
  app.stop();
  await database().end();
  await testDatabase.drop();
});

beforeEach(async () => {
  project = done(await createProject(ada, { name: "Spring fair", startDate: "2026-03-01" }));
  ({ token } = done(await createAgent(ada, { name: "Engineer", icon: "Engineer" })));
  engineer = (await getAgent(token))!;
  done(await addMember(ada, { projectId: project.id, memberId: engineer.id, role: "Member" }));
});

function done<T>(outcome: Outcome<T>): T {
  if (!outcome.ok) throw new Error(`Refused: ${outcome.reason}`);
  return outcome.value;
}

const addTask = async (title: string, fields: Partial<Parameters<typeof createTask>[1]> = {}): Promise<Task> =>
  done(await createTask(ada, { projectId: project.id, title, ...fields }));

/** Calls a tool as the engineer, or with another agent's token. */
const ask = (name: string, input: Record<string, unknown> = {}, as = token) => askTool(app.url, as, name, input);

const openPage = async () => {
  const page = await chrome.newPage({ baseURL: app.url, storageState: session });
  return { page, [Symbol.asyncDispose]: () => page.context().close() };
};

test("a token is kept only as a hash", async () => {
  expect(token).toMatch(/^dandori_[\w-]{43}$/);
  const { rows } = await database().query("select people::text as all from dandori.people where id = $1", [engineer.id]);
  expect(rows[0].all).toContain("Engineer");
  expect(rows[0].all).not.toContain(token.slice("dandori_".length));
  expect(JSON.stringify(await listAgents(ada))).not.toMatch(/token|hash/i);
});

test("a call with an agent's token acts as that agent, and one without a token is told where to sign in", async () => {
  expect((await initialize(app.url, token)).status).toBe(200);
  expect((await ask("get_project", { projectId: project.id })).you).toEqual({ id: engineer.id, role: "Member" });

  const missing = await initialize(app.url);
  expect(missing.status).toBe(401);
  expect(missing.headers.get("www-authenticate")).toMatch(/^Bearer resource_metadata=/);
});

test("a replaced or revoked token is refused from the next call on, and a new one works", async () => {
  const expectRefusal = async (token: string) => {
    const response = await initialize(app.url, token);
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toMatch(/^Bearer error="invalid_token", resource_metadata=/);
  };
  await expectRefusal("dandori_made-up");

  const second = done(await replaceToken(ada, engineer.id)).token;
  await expectRefusal(token);
  expect((await initialize(app.url, second)).status).toBe(200);

  done(await revokeToken(ada, engineer.id));
  await expectRefusal(second);

  const third = done(await replaceToken(ada, engineer.id)).token;
  await expectRefusal(second);
  expect((await initialize(app.url, third)).status).toBe(200);
});

test("an agent of someone who may no longer use Dandori is refused, and can't be added to a project", async () => {
  const { id, token } = done(await createAgent(mary, { name: "Mary's agent", icon: "Writer" }));
  expect((await initialize(app.url, token)).status).toBe(401);
  expect((await listPeopleToAdd(ada, project.id)).map(({ id }) => id)).not.toContain(id);
  expect((await addMember(ada, { projectId: project.id, memberId: id, role: "Member" })).ok).toBe(false);
});

test("only its owner can change an agent, or replace or revoke its token", async () => {
  expect(await updateAgent(grace, { agentId: engineer.id, name: "Mine", icon: "Writer" })).toEqual(notTheirs);
  expect(await replaceToken(grace, engineer.id)).toEqual(notTheirs);
  expect(await revokeToken(grace, engineer.id)).toEqual(notTheirs);
  expect(await revokeToken(grace, "made-up")).toEqual(notTheirs);
  expect(await revokeToken(ada, grace.id)).toEqual(notTheirs);
  expect((await listAgents(grace)).map(({ id }) => id)).not.toContain(engineer.id);
  expect(await getAgent(token)).toEqual(engineer);

  done(await updateAgent(ada, { agentId: engineer.id, name: " Builder ", icon: "Planner" }));
  expect(await getAgent(token)).toEqual({ ...engineer, name: "Builder", icon: "Planner" });
  expect(await updateAgent(ada, { agentId: engineer.id, name: " ", icon: "Planner" })).toEqual({ ok: false, reason: "Give the agent a name." });
  expect(await createAgent(ada, { name: "", icon: "Planner" })).toEqual({ ok: false, reason: "Give the agent a name." });
});

test("an agent reports to another one of its owner, or to nobody, and never in a circle", async () => {
  const add = async (name: string, reportsTo?: string | null) => done(await createAgent(ada, { name, icon: "Planner", reportsTo })).id;
  const bossOf = async (id: string) => (await listAgents(ada)).find((agent) => agent.id === id)?.reportsTo;
  const lead = await add("Lead");
  const builder = await add("Builder", lead);
  const reviewer = await add("Reviewer", builder);
  const change = (agentId: string, name: string, reportsTo?: string | null, owner = ada) =>
    updateAgent(owner, { agentId, name, icon: "Planner", reportsTo });
  expect([await bossOf(lead), await bossOf(builder), await bossOf(reviewer)]).toEqual([null, lead, builder]);

  const refused = (reason: string) => ({ ok: false, reason });
  expect(await change(lead, "Lead", reviewer)).toEqual(
    refused("Lead can't report to Reviewer, because Reviewer reports to Builder, who reports to Lead."),
  );
  expect(await change(lead, "Lead", builder)).toEqual(refused("Lead can't report to Builder, because Builder reports to Lead."));
  expect(await change(lead, "Lead", lead)).toEqual(refused("An agent can't report to itself."));
  const mole = done(await createAgent(grace, { name: "Mole", icon: "Writer" })).id;
  expect(await change(lead, "Lead", mole)).toEqual(notTheirs);
  expect(await change(lead, "Lead", ada.id)).toEqual(notTheirs);
  expect(await change(reviewer, "Reviewer", null, grace)).toEqual(notTheirs);
  expect(await createAgent(ada, { name: "Scout", icon: "Writer", reportsTo: mole })).toEqual(notTheirs);
  expect(await bossOf(lead)).toBeNull();

  // Whoever doesn't say it leaves it as it is.
  done(await change(reviewer, "Checker"));
  expect(await bossOf(reviewer)).toBe(builder);
  done(await change(reviewer, "Checker", null));
  expect(await bossOf(reviewer)).toBeNull();
  done(await change(reviewer, "Checker", builder));
  done(await deleteAgent(ada, builder));
  expect(await bossOf(reviewer)).toBeNull();
});

test("two changes at the same moment can't make a circle", async () => {
  const add = async (name: string) => done(await createAgent(ada, { name, icon: "Planner" })).id;
  const [one, two] = [await add("One"), await add("Two")];
  const outcomes = await Promise.all([
    updateAgent(ada, { agentId: one, name: "One", icon: "Planner", reportsTo: two }),
    updateAgent(ada, { agentId: two, name: "Two", icon: "Planner", reportsTo: one }),
  ]);
  expect(outcomes.filter(({ ok }) => ok)).toHaveLength(1);
});

test("a revoked agent keeps its tasks and its name, and can't be added to another project", async () => {
  const task = await addTask("Book the hall", { assignees: [engineer.id] });
  done(await postNote(engineer, { taskId: task.id, text: "Called the hall." }));
  const other = done(await createProject(ada, { name: "Autumn fair", startDate: "2026-09-01" }));
  const isOffered = async () => (await listPeopleToAdd(ada, other.id)).some(({ id }) => id === engineer.id);
  expect(await isOffered()).toBe(true);

  done(await revokeToken(ada, engineer.id));
  expect((await listTasks(ada, project.id))[0]!.assignees).toEqual([engineer.id]);
  expect(await listMembers(ada, project.id)).toContainEqual({ ...engineer, role: "Member" });
  expect((await listActivity(ada, { taskId: task.id })).entries[0]).toMatchObject({ author: engineer, text: "Called the hall." });

  expect(await isOffered()).toBe(false);
  expect((await addMember(ada, { projectId: other.id, memberId: engineer.id, role: "Member" })).ok).toBe(false);
});

test("an agent sees the projects it has been added to, and no others", async () => {
  const autumn = done(await createProject(ada, { name: "Autumn fair", startDate: "2026-09-01" }));
  done(await addMember(ada, { projectId: autumn.id, memberId: engineer.id, role: "Member" }));
  const secret = done(await createProject(ada, { name: "Surprise party", startDate: "2026-05-01" }));
  const hidden = done(await createTask(ada, { projectId: secret.id, title: "Hide" }));
  await addTask("Book the hall");

  const { projects } = await ask("list_projects");
  expect(projects.map(({ name }: Project) => name)).toEqual(["Autumn fair", "Spring fair"]);
  expect((await ask("list_tasks")).tasks.map(({ title }: Task) => title)).toEqual(["Book the hall"]);

  const noSuchProject = { refused: "There is no such project, or you aren't a member of it." };
  expect(await ask("get_project", { projectId: secret.id })).toEqual(noSuchProject);
  expect(await ask("list_tasks", { projectId: secret.id })).toEqual(noSuchProject);
  expect(await ask("get_task", { taskId: hidden.id })).toEqual({
    refused: "There is no such task, or you aren't a member of its project.",
  });
});

test("the list of tasks can be limited to a project, to the caller's own tasks and to those that nobody holds", async () => {
  const autumn = done(await createProject(ada, { name: "Autumn fair", startDate: "2026-09-01" }));
  done(await addMember(ada, { projectId: autumn.id, memberId: engineer.id, role: "Member" }));
  done(await createTask(ada, { projectId: autumn.id, title: "Pick apples", assignees: [engineer.id] }));
  await addTask("Book the hall", { assignees: [engineer.id, ada.id] });
  await addTask("Print the posters", { assignees: [ada.id] });
  await addTask("Find a band");
  done(await createMilestone(ada, { projectId: project.id, title: "Doors open" }));

  const titles = async (input: Record<string, unknown>) => (await ask("list_tasks", input)).tasks.map(({ title }: Task) => title);
  const inSpring = { projectId: project.id };
  expect(await titles(inSpring)).toEqual(["Book the hall", "Print the posters", "Find a band", "Doors open"]);
  expect(await titles({ ...inSpring, assignedTo: "me" })).toEqual(["Book the hall"]);
  expect(await titles({ ...inSpring, assignedTo: "nobody" })).toEqual(["Find a band"]);
  expect(await titles({ assignedTo: "me" })).toEqual(["Pick apples", "Book the hall"]);
});

test("an agent reads a project and a task in full, with the dates and flags that the screens show", async () => {
  // Far enough ahead that nothing has started or is late.
  project = done(await createProject(ada, { name: "Spring fair", startDate: "2090-03-01" }));
  done(await addMember(ada, { projectId: project.id, memberId: engineer.id, role: "Member" }));
  const [bucket] = done(await addBucket(ada, { projectId: project.id, name: "Venue" }));
  const sprint = done(await createSprint(ada, { projectId: project.id, name: "Sprint 1", start: "2090-03-01", end: "2090-03-14" }));
  const visit = await addTask("Visit the halls", { duration: 3 });
  const book = await addTask("Book the hall", {
    duration: 2,
    notes: "The big one.",
    deadline: "2090-03-04",
    assignees: [engineer.id],
    bucket: bucket!.id,
    sprint: sprint.id,
    tags: ["urgent-call"],
    attachments: [{ name: "Offer", url: "https://example.com/offer" }],
  });
  const milestone = done(await createMilestone(ada, { projectId: project.id, title: "Hall booked" }));
  const goal = done(await createGoal(ada, { projectId: project.id, statement: "A fair for the whole street", milestone: milestone.id }));
  const waitsOn = done(await addDependency(ada, { predecessor: visit.id, successor: book.id }));
  const leadsTo = done(await addDependency(ada, { predecessor: book.id, successor: milestone.id }));
  done(await addSubtask(ada, { taskId: book.id, title: "Sign", assignees: [engineer.id] }));
  done(await postNote(engineer, { taskId: book.id, text: "Nobody answers.", isBlocked: true }));

  const you = { id: engineer.id, name: "Engineer" };
  expect(await ask("get_project", { projectId: project.id })).toEqual({
    id: project.id,
    name: "Spring fair",
    lead: "Ada Lovelace",
    startDate: "2090-03-01",
    status: { name: "Not started", reason: "Starts on 01/03/90" },
    progress: 0,
    nextMilestone: { title: "Hall booked", day: "2090-03-05", isLate: false },
    finish: "2090-03-05",
    quietDays: 3,
    repos: [],
    you: { id: engineer.id, role: "Member" },
    members: [
      { id: ada.id, name: "Ada Lovelace", kind: "person", role: "Lead" },
      { ...you, kind: "agent", role: "Member", owner: { id: ada.id, name: "Ada Lovelace" } },
    ],
    buckets: [{ id: bucket!.id, name: "Venue" }],
    sprints: [sprint],
    goals: [{ id: goal.id, statement: goal.statement, milestone: { id: milestone.id, title: "Hall booked", status: "Not Started" } }],
    baselines: [],
  });

  const task = await ask("get_task", { taskId: book.id });
  const listed = {
    id: book.id,
    title: "Book the hall",
    project: { id: project.id, name: "Spring fair" },
    isMilestone: false,
    status: "Not Started",
    progress: 0,
    priority: "Medium",
    duration: 2,
    start: "2090-03-04",
    finish: "2090-03-05",
    deadline: "2090-03-04",
    assignees: [you],
    reviewer: null,
    bucket: "Venue",
    sprint: "Sprint 1",
    tags: ["urgent-call"],
    repeats: null,
    flags: ["Blocked", "Needs reviewer", "Late, deadline 04/03/90"],
  };
  expect(task).toEqual({
    ...listed,
    notes: "The big one.",
    earliestStart: null,
    actualStart: null,
    actualFinish: null,
    attachments: [{ id: expect.any(String), name: "Offer", url: "https://example.com/offer" }],
    githubLinks: [],
    subtasks: [
      { id: expect.any(String), title: "Sign", status: "Not Started", progress: 0, assignees: [you], dueDate: null, actualFinish: null },
    ],
    waitsOn: [{ id: visit.id, linkId: waitsOn.id, title: "Visit the halls", status: "Not Started", type: "Finish to Start", delay: 0 }],
    leadsTo: [{ id: milestone.id, linkId: leadsTo.id, title: "Hall booked", status: "Not Started", type: "Finish to Start", delay: 0 }],
    activity: { newestFirst: expect.any(Array), hasOlder: false },
  });
  expect(task.activity.newestFirst[0]).toEqual({
    at: expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d$/),
    by: "Engineer",
    note: "Nobody answers.",
    isBlocked: true,
  });
  expect(task.activity.newestFirst.at(-1)).toMatchObject({ by: "Ada Lovelace", change: expect.stringContaining("added the task") });
  expect((await ask("list_tasks", { projectId: project.id })).tasks[1]).toEqual(listed);
});

/** Everything written about a task, oldest first, as an agent reads it. */
const readActivity = async (taskId: string) => (await ask("get_task", { taskId })).activity.newestFirst.toReversed();

test("an agent takes a free task, does it and hands it over, and each step is in the task's activity under its name", async () => {
  const { id: taskId } = await addTask("Book the hall");
  done(await setReviewer(ada, { taskId, reviewer: ada.id }));
  expect(await ask("claim_task", { taskId })).toMatchObject({ assignees: [{ id: engineer.id, name: "Engineer" }], flags: ["Unplaced"] });
  await ask("update_task", { taskId, status: "On Going", notes: "The big one." });
  const { subtasks } = await ask("add_subtask", { taskId, title: "Call them" });
  await ask("update_subtask", { subtaskId: subtasks[0].id, status: "Completed" });
  await ask("post_note", { taskId, text: "They hold it until Friday.", isBlocked: true });
  await ask("post_note", { taskId, text: "It is ours." });
  expect(await ask("submit_for_review", { taskId })).toMatchObject({ status: "In Review", notes: "The big one.", progress: 100 });

  const [, , ...steps] = await readActivity(taskId);
  expect(steps.map(({ by }: { by: string }) => by)).toEqual(Array(8).fill("Engineer"));
  expect(steps.map(({ change, note, isBlocked }: { change?: string; note?: string; isBlocked?: boolean }) => change ?? [note, isBlocked])).toEqual([
    "took the task",
    "changed the status from Not Started to On Going",
    "changed the notes",
    'added the subtask "Call them"',
    'changed the status from Not Started to Completed on the subtask "Call them"',
    ["They hold it until Friday.", true],
    ["It is ours.", false],
    "handed the task over for review",
  ]);
});

test("a task that an agent works on shows that it needs a reviewer, and can't be handed over or completed until it has one", async () => {
  const { id: taskId } = await ask("create_task", { projectId: project.id, title: "Print the posters", assignees: [engineer.id] });
  expect((await ask("get_task", { taskId })).flags).toEqual(["Needs reviewer", "Unplaced"]);
  const refused = { refused: "This task needs a reviewer first, because an agent works on it. The project's Lead picks one." };
  expect(await ask("submit_for_review", { taskId })).toEqual(refused);
  expect(await ask("update_task", { taskId, status: "Completed" })).toEqual(refused);
});

test("an agent that reviews a task sends it back and approves it", async () => {
  const task = await addTask("Book the hall", { assignees: [ada.id] });
  done(await setReviewer(ada, { taskId: task.id, reviewer: engineer.id }));
  done(await submitForReview(ada, { taskId: task.id }));
  expect((await ask("review_task", { taskId: task.id, verdict: "send back" })).status).toBe("On Going");
  done(await submitForReview(ada, { taskId: task.id }));
  expect((await ask("review_task", { taskId: task.id, verdict: "approve" })).status).toBe("Completed");
  expect((await readActivity(task.id)).filter(({ by }: { by: string }) => by === "Engineer")).toMatchObject([
    { change: "sent the task back" },
    { change: "approved the task" },
  ]);
});

test("each tool refuses what the agent may not do, with the reason that a person would see", async () => {
  const task = await addTask("Book the hall", { assignees: [ada.id] });
  const { subtasks } = done(await addSubtask(ada, { taskId: task.id, title: "Call them" }));
  const taskId = task.id;
  const notYours = { refused: "Only the Lead and whoever a task is assigned to can change it." };
  expect(await ask("update_task", { taskId, title: "Mine" })).toEqual(notYours);
  expect(await ask("submit_for_review", { taskId })).toEqual(notYours);
  expect(await ask("update_subtask", { subtaskId: subtasks[0]!.id, status: "Completed" })).toEqual({
    refused: "Only the Lead and whoever the subtask or its task is assigned to can change it.",
  });
  expect(await ask("claim_task", { taskId })).toEqual({ refused: "This task is already taken by Ada Lovelace." });
  expect(await ask("review_task", { taskId, verdict: "approve" })).toEqual({ refused: "This task has no reviewer." });

  done(await changeRole(ada, { projectId: project.id, memberId: engineer.id, role: "Sponsor" }));
  const { id: freeTask } = await addTask("Find a band");
  const mayNotAdd = { refused: "The Sponsor can see a project but not add tasks to it." };
  expect(await ask("create_task", { projectId: project.id, title: "Mine" })).toEqual(mayNotAdd);
  expect(await ask("add_subtask", { taskId, title: "Mine" })).toEqual(mayNotAdd);
  expect(await ask("claim_task", { taskId: freeTask })).toEqual({ refused: "The Sponsor can see a project but not take its tasks." });
  expect(await ask("post_note", { taskId, text: "Hello" })).toEqual({
    refused: "The Sponsor can see a project but not post notes on its tasks.",
  });
  expect((await listTasks(ada, project.id)).map(({ title }) => title)).toEqual(["Book the hall", "Find a band"]);
});

test("an agent isn't offered the tools that set up projects, agents and the plan, and can't call them", async () => {
  const client = await connect(app.url, token);
  const { tools } = await client.listTools();
  expect(tools.map(({ name }) => name).at(-1)).toBe("post_note");
  await expect(client.callTool({ name: "create_project", arguments: { name: "Mine", startDate: "2026-03-01" } })).rejects.toThrow("create_project");
  await client.close();
  expect((await listProjects(ada)).map(({ name }) => name)).not.toContain("Mine");
});

test("the tools offer every field that the commands take, and refuse one that doesn't exist", async () => {
  const client = await connect(app.url, token);
  const { tools } = await client.listTools();
  await client.close();
  const fieldsOf = (name: string) => Object.keys(tools.find((tool) => tool.name === name)!.inputSchema.properties!);
  expect(fieldsOf("create_task")).toEqual(Object.keys(createTaskInput.shape));
  expect(fieldsOf("update_task")).toEqual(Object.keys(updateTaskInput.shape));

  const { id: taskId } = await addTask("Book the hall", { assignees: [engineer.id] });
  expect((await ask("update_task", { taskId, title: "Mine", reviewer: ada.id })).refused).toContain("reviewer");
  expect((await ask("update_task", { taskId, title: " " })).refused).toContain("Give the task a title.");
  expect((await ask("get_task", { taskId })).title).toBe("Book the hall");
});

test("an agent hands a task over, and a person picks its reviewer and approves it", async () => {
  const { id: taskId } = await addTask("Book the hall");
  await ask("claim_task", { taskId });
  await using opened = await openPage();
  const { page } = opened;
  await page.goto(`/projects/${project.id}/board`);
  const card = page.getByRole("link", { name: "Book the hall" });
  await card.getByText("Needs reviewer").waitFor();

  await card.click();
  const details = page.getByRole("dialog");
  await details.getByRole("combobox", { name: "Status", exact: true }).selectOption("Completed");
  await details.getByText("This task needs a reviewer first").waitFor();
  // It wouldn't complete it.
  expect(await details.getByRole("button", { name: "Complete this task" }).count()).toBe(0);
  await details.getByRole("combobox", { name: "Reviewer", exact: true }).selectOption("Ada Lovelace");
  await details.getByText("Needs reviewer").waitFor({ state: "detached" });

  await ask("update_task", { taskId, status: "On Going" });
  expect((await ask("submit_for_review", { taskId })).status).toBe("In Review");
  await page.reload();
  await details.getByRole("button", { name: "Approve" }).click();
  await expect.poll(async () => (await ask("get_task", { taskId })).status).toBe("Completed");
  await details.getByRole("link", { name: "Activity" }).click();
  await details.getByText("Engineer handed the task over for review").waitFor();
  await details.getByText("Ada Lovelace approved the task").waitFor();
});

test("someone creates an agent, copies its token, replaces it, changes the agent and revokes it", async () => {
  done(await createAgent(ada, { name: "Keeper", icon: "Planner" }));
  await using opened = await openPage();
  const { page } = opened;
  await page.goto("/projects");
  await page.getByRole("button", { name: "Account: Ada Lovelace" }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.waitForURL("/settings");
  await expect.poll(() => page.getByRole("button", { name: "Sign out" }).isVisible()).toBe(false);

  const form = page.getByRole("form", { name: "Create an agent" });
  await form.getByLabel("New agent").fill("Scout");
  await form.getByRole("radio", { name: "Researcher" }).check();
  await form.getByRole("button", { name: "Create agent" }).click();
  const shown = page.getByRole("textbox", { name: "Token of Scout" });
  const first = await shown.inputValue();
  expect(await getAgent(first)).toMatchObject({ name: "Scout", icon: "Researcher", owner: { name: "Ada Lovelace" } });

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy token" }).click();
  await page.getByText("Copied").waitFor();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(first);

  // It is gone with the page.
  await page.reload();
  const row = (name: string) => page.getByRole("list", { name: "Your agents" }).getByRole("listitem").filter({ hasText: name });
  await row("Scout").waitFor();
  expect(await page.content()).not.toContain(first);

  await page.getByRole("button", { name: "Give Scout a new token" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "New token" }).click();
  await shown.waitFor();
  const second = await shown.inputValue();
  expect(await getAgent(first)).toBeNull();
  expect(await getAgent(second)).toMatchObject({ name: "Scout" });
  await page.getByRole("button", { name: "Done" }).click();
  await shown.waitFor({ state: "detached" });

  await page.getByRole("button", { name: "Change Scout" }).click();
  await page.getByRole("form", { name: "Change Scout" }).getByLabel("Name").fill("Ranger");
  await page.getByRole("form", { name: "Change Scout" }).getByRole("button", { name: "Save" }).click();
  await row("Ranger").getByText("Can sign in with its token").waitFor();

  // Another agent's new token stays until it has been copied.
  await page.getByRole("button", { name: "Give Keeper a new token" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "New token" }).click();
  const otherToken = page.getByRole("textbox", { name: "Token of Keeper" });
  await otherToken.waitFor();
  await page.getByRole("button", { name: "Revoke Ranger" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Revoke" }).click();
  await row("Ranger").getByText("Revoked, so it can’t sign in").waitFor();
  expect(await getAgent(second)).toBeNull();
  expect(await page.getByRole("button", { name: "Revoke Ranger" }).count()).toBe(0);
  expect(await otherToken.count()).toBe(1);
  await page.getByRole("button", { name: "Revoke Keeper" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Revoke" }).click();
  await otherToken.waitFor({ state: "detached" });
});

test("the Lead adds an agent, which can't be made the Lead", async () => {
  done(await createAgent(ada, { name: "Newcomer", icon: "Assistant" }));
  await using opened = await openPage();
  const { page } = opened;
  await page.goto(`/projects/${project.id}/members`);
  await page.getByRole("combobox", { name: "Person or agent", exact: true }).selectOption("Newcomer (agent of Ada Lovelace)");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const row = page.getByRole("list", { name: "Members" }).getByRole("listitem").filter({ hasText: "Newcomer" });
  await row.getByText("Agent of Ada Lovelace").waitFor();
  expect(await row.getByRole("button", { name: "Make Newcomer the Lead" }).count()).toBe(0);
  expect(await row.getByRole("button", { name: "Remove Newcomer" }).count()).toBe(1);
});

/** The pictures in a part of a page: a letter for a circle, and what an agent's hexagon says when it is pointed at. */
const pictures = (part: ReturnType<Page["locator"]>) =>
  part.locator('[class*="avatar"]').evaluateAll((all) =>
    all.map((avatar) => (avatar.querySelector('path[d^="M12 2.6 20.2"]') ? `hexagon: ${(avatar as HTMLElement).title}` : avatar.textContent)),
  );

test("agents are hexagons that name their owner and people are circles, on the Board, in task details and in Activity", async () => {
  const task = await addTask("Book the hall", { assignees: [ada.id, engineer.id] });
  done(await addSubtask(ada, { taskId: task.id, title: "Sign", assignees: [engineer.id] }));
  done(await postNote(engineer, { taskId: task.id, text: "Called the hall." }));
  const checker = done(await createAgent(ada, { name: "Checker", icon: "Reviewer" }));
  done(await addMember(ada, { projectId: project.id, memberId: checker.id, role: "Member" }));
  done(await setReviewer(ada, { taskId: task.id, reviewer: checker.id }));
  const hexagon = "hexagon: Engineer (agent of Ada Lovelace)";
  await using opened = await openPage();
  const { page } = opened;

  await page.goto(`/projects/${project.id}/board`);
  const card = page.getByRole("link", { name: "Book the hall" });
  expect(await pictures(card)).toEqual(["A", hexagon]);
  await card.getByRole("img", { name: "Assigned to Ada Lovelace, Engineer (agent of Ada Lovelace)" }).waitFor();

  await card.click();
  const details = page.getByRole("dialog");
  await details.getByRole("img", { name: "Assigned to Engineer (agent of Ada Lovelace)" }).waitFor();
  expect(await pictures(details.getByRole("listitem").filter({ has: page.getByRole("button", { name: "off this task" }) }))).toEqual(["A", hexagon]);
  const reviewer = details.locator("[title]").filter({ has: page.getByRole("combobox", { name: "Reviewer", exact: true }) });
  expect(await pictures(reviewer)).toEqual(["hexagon: Checker (agent of Ada Lovelace)"]);
  expect(await reviewer.getAttribute("title")).toBe("Checker (agent of Ada Lovelace)");
  await details.getByRole("link", { name: "Activity" }).click();
  await details.getByText("Called the hall.").waitFor();
  // Ada added the task and its subtask, and later picked the reviewer.
  expect(await pictures(details.getByRole("log"))).toEqual(["A", "A", hexagon, "A"]);

  await page.goto(`/projects/${project.id}/board?group=member`);
  await page.getByRole("region", { name: "Engineer" }).waitFor();
  expect(await pictures(page.getByRole("region", { name: "Engineer" }).locator("header"))).toEqual([hexagon]);

  await page.goto(`/activity?project=${project.id}`);
  expect((await pictures(page.getByRole("main"))).slice(0, 3)).toEqual(["A", hexagon, "A"]);
});

test("every icon an agent can have is drawn, and the settings fit a phone", async () => {
  for (const icon of agentIcons) done(await createAgent(ada, { name: `The ${icon} with a rather long name for a phone`, icon }));
  await using opened = await openPage();
  const { page } = opened;
  await page.setViewportSize(phone);
  await page.goto("/settings");
  const drawn = await page
    .getByRole("group", { name: "Icon" })
    .getByRole("radio")
    .evaluateAll((all) => all.map((radio) => radio.parentElement!.querySelector("svg:last-child path")!.getAttribute("d")));
  expect(new Set(drawn).size).toBe(agentIcons.length);
  expect(await findSidewaysScrolling(page)).toEqual([]);
});

test.each(["light", "dark"] as const)("replacing the accent leaves none of the old %s one in the settings", async (colorScheme) => {
  await using opened = await openPage();
  await opened.page.emulateMedia({ colorScheme });
  await opened.page.goto("/settings");
  await expectAccentToBeReplaceable(opened.page);
});
