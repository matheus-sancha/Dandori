import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { agentIcons, type Agent, type Outcome, type Project, type Task } from "../src/model.ts";
import { listActivity } from "../src/server/activity.ts";
import { createAgent, getAgent, listAgents, replaceToken, revokeToken, updateAgent } from "../src/server/agents.ts";
import {
  addBucket,
  addDependency,
  addMember,
  addSubtask,
  createGoal,
  createMilestone,
  createProject,
  createTask,
  postNote,
  setReviewer,
} from "../src/server/commands.ts";
import { database } from "../src/server/database.ts";
import { listMembers, listPeopleToAdd, listTasks } from "../src/server/projects.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase } from "./support/database.ts";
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

function call(token: string | null) {
  return fetch(`${app.url}/api/mcp`, {
    method: "POST",
    headers: {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      ...(token !== null && { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } },
    }),
  });
}

/** Calls a tool over HTTP with an agent's token. */
async function callTool(name: string, input: Record<string, unknown> = {}, as = token) {
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${app.url}/api/mcp`), { requestInit: { headers: { Authorization: `Bearer ${as}` } } }),
  );
  const { isError, content } = await client.callTool({ name, arguments: input });
  await client.close();
  return { isError, text: (content[0] as { text: string }).text };
}

/** Calls a tool that answers data, and reads it. */
async function ask(...toolCall: Parameters<typeof callTool>) {
  const { isError, text } = await callTool(...toolCall);
  return isError ? { refused: text } : JSON.parse(text);
}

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
  expect((await call(token)).status).toBe(200);
  expect((await callTool("whoami")).text).toBe("Engineer");
  expect((await ask("get_project", { projectId: project.id })).you).toEqual({ id: engineer.id, role: "Member" });

  const missing = await call(null);
  expect(missing.status).toBe(401);
  expect(missing.headers.get("www-authenticate")).toMatch(/^Bearer resource_metadata=/);
});

test("a replaced or revoked token is refused from the next call on, and a new one works", async () => {
  const expectRefusal = async (token: string) => {
    const response = await call(token);
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toMatch(/^Bearer error="invalid_token", resource_metadata=/);
  };
  await expectRefusal("dandori_made-up");

  const second = done(await replaceToken(ada, engineer.id)).token;
  await expectRefusal(token);
  expect((await call(second)).status).toBe(200);

  done(await revokeToken(ada, engineer.id));
  await expectRefusal(second);

  const third = done(await replaceToken(ada, engineer.id)).token;
  await expectRefusal(second);
  expect((await call(third)).status).toBe(200);
});

test("an agent of someone who may no longer use Dandori is refused, and can't be added to a project", async () => {
  const { id, token } = done(await createAgent(mary, { name: "Mary's agent", icon: "Writer" }));
  expect((await call(token)).status).toBe(401);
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
  const visit = await addTask("Visit the halls", { duration: 3 });
  const book = await addTask("Book the hall", {
    duration: 2,
    notes: "The big one.",
    deadline: "2090-03-04",
    assignees: [engineer.id],
    bucket: bucket!.id,
    tags: ["urgent-call"],
    attachments: [{ name: "Offer", url: "https://example.com/offer" }],
  });
  const milestone = done(await createMilestone(ada, { projectId: project.id, title: "Hall booked" }));
  done(await createGoal(ada, { projectId: project.id, statement: "A fair for the whole street", milestone: milestone.id }));
  done(await addDependency(ada, { predecessor: visit.id, successor: book.id }));
  done(await addDependency(ada, { predecessor: book.id, successor: milestone.id }));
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
    you: { id: engineer.id, role: "Member" },
    members: [
      { id: ada.id, name: "Ada Lovelace", kind: "person", role: "Lead" },
      { ...you, kind: "agent", role: "Member", owner: { id: ada.id, name: "Ada Lovelace" } },
    ],
    buckets: [{ id: bucket!.id, name: "Venue" }],
    goals: [{ statement: "A fair for the whole street", milestone: { id: milestone.id, title: "Hall booked", status: "Not Started" } }],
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
    tags: ["urgent-call"],
    flags: ["Blocked", "Late, deadline 04/03/90"],
  };
  expect(task).toEqual({
    ...listed,
    notes: "The big one.",
    earliestStart: null,
    actualStart: null,
    actualFinish: null,
    attachments: [{ name: "Offer", url: "https://example.com/offer" }],
    subtasks: [
      { id: expect.any(String), title: "Sign", status: "Not Started", progress: 0, assignees: [you], dueDate: null, actualFinish: null },
    ],
    waitsOn: [{ id: visit.id, title: "Visit the halls", status: "Not Started", type: "Finish to Start", delay: 0 }],
    leadsTo: [{ id: milestone.id, title: "Hall booked", status: "Not Started", type: "Finish to Start", delay: 0 }],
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
