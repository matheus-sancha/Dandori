import type { Browser as Chrome } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import type { Outcome, Project } from "../src/model.ts";
import { createAgent } from "../src/server/agents.ts";
import { addMember, createMilestone, createProject, createTask, updateTask } from "../src/server/commands.ts";
import { database } from "../src/server/database.ts";
import { listTasks } from "../src/server/projects.ts";
import { startApp } from "./support/app.ts";
import { Browser } from "./support/browser.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase } from "./support/database.ts";
import { openRequest, requestFromAllowedApp, requestFromNamelessApp } from "./support/fake-supabase.ts";
import { askTool, initialize } from "./support/mcp-client.ts";
import { signIn } from "./support/screens.ts";

const ada = { id: "0b0e7a52-6a0f-4f0e-9a55-3f1f5e3c9a01", kind: "person" as const, githubLogin: "ada-l", name: "Ada Lovelace" };
const grace = { id: "7c1d2f43-2b9e-4c58-8d17-9e2a4b6c8d02", kind: "person" as const, githubLogin: "grace-h", name: "Grace Hopper" };
const viaClaude = "Ada Lovelace via Claude";
/** What Claude got when Ada signed in there. */
const { ada: token, adaInBrowser, adaInNamelessApp } = inject("accessTokens");

let testDatabase: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Chrome;
/** Where Ada is signed in, and answers what an app asks. */
let browser: Browser;
/** Ada's. */
let project: Project;

beforeAll(async () => {
  testDatabase = await createDatabase();
  await migrate(testDatabase.url);
  process.env.DATABASE_URL = testDatabase.url;
  process.env.ALLOWED_GITHUB_ACCOUNTS = "ada-l,grace-h";
  for (const { id, githubLogin, name } of [ada, grace]) {
    await database().query("insert into dandori.people (id, github_login, name) values ($1, $2, $3)", [id, githubLogin, name]);
  }
  app = await startApp({ ...inject("appSettings"), DATABASE_URL: testDatabase.url });
  chrome = await launchChrome();
  browser = new Browser(app.url);
  await browser.signIn("ada-l");
}, 30_000);

afterAll(async () => {
  await chrome.close();
  app.stop();
  await database().end();
  await testDatabase.drop();
});

beforeEach(async () => {
  await database().query("delete from dandori.apps");
  project = done(await createProject(ada, { name: "Spring fair", startDate: "2026-03-01" }));
});

function done<T>(outcome: Outcome<T>): T {
  if (!outcome.ok) throw new Error(`Refused: ${outcome.reason}`);
  return outcome.value;
}

const openConsent = (request: string) => browser.open(`${app.url}/oauth/consent?authorization_id=${request}`);
const ask = (name: string, input: Record<string, unknown> = {}, as = token) => askTool(app.url, as, name, input);

async function allowClaude() {
  await openConsent(openRequest);
  await browser.press("Allow");
}

test("an app is sent to sign in until the person allows it", async () => {
  const expectStatus = async (status: number) => expect((await initialize(app.url, token)).status).toBe(status);
  await expectStatus(401);
  await openConsent(openRequest);
  await browser.press("Don’t allow");
  await expectStatus(401);
  await allowClaude();
  await expectStatus(200);
});

test("an app that was allowed before Dandori kept its name works once it is connected again", async () => {
  expect((await initialize(app.url, token)).status).toBe(401);
  await openConsent(requestFromAllowedApp);
  const { id: taskId } = await ask("create_task", { projectId: project.id, title: "Book the hall" });
  expect((await ask("get_task", { taskId })).activity.newestFirst).toMatchObject([{ by: viaClaude }]);
});

test("an app that doesn't say what it is called is still told from the person", async () => {
  await openConsent(requestFromNamelessApp);
  await browser.press("Allow");
  const { id: taskId } = await ask("create_task", { projectId: project.id, title: "Book the hall" }, adaInNamelessApp);
  expect((await ask("get_task", { taskId }, adaInNamelessApp)).activity.newestFirst).toMatchObject([{ by: "Ada Lovelace via an app" }]);
});

test("an app can't use its token to open the pages as if it were the person's browser", async () => {
  const open = (accessToken: string) => {
    const session = { access_token: accessToken, refresh_token: "none", token_type: "bearer", expires_in: 3600, expires_at: Date.now() / 1000 + 3600 };
    const cookie = `sb-127-auth-token=base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
    return fetch(`${app.url}/settings`, { headers: { Cookie: cookie }, redirect: "manual" });
  };
  expect((await open(adaInBrowser)).status).toBe(200);
  await allowClaude();
  const refused = await open(token);
  expect(refused.status).toBe(307);
  expect(refused.headers.get("location")).toBe("/login?next=%2Fsettings");
});

test("the Lead sets up a project and its plan through an app, which the activity names", async () => {
  await allowClaude();
  const { id: projectId, lead } = await ask("create_project", { name: "Summer camp", startDate: "2090-06-01" });
  expect(lead).toBe("Ada Lovelace");
  const { id: tents } = await ask("create_task", { projectId, title: "Rent the tents", duration: 3 });
  const { id: field } = await ask("create_task", { projectId, title: "Set up the field", duration: 2 });
  const milestone = await ask("create_milestone", { projectId, title: "Camp opens", deadline: "2090-06-10", goals: ["Every child sleeps outside"] });
  expect(milestone).toMatchObject({ isMilestone: true, deadline: "2090-06-10" });

  const linked = await ask("link_tasks", { predecessor: tents, successor: field });
  expect(linked).toMatchObject({ id: field, start: "2090-06-04", waitsOn: [{ id: tents, type: "Finish to Start", delay: 0 }] });
  const { linkId } = linked.waitsOn[0];
  expect(await ask("update_link", { dependencyId: linkId, delay: 2 })).toMatchObject({ start: "2090-06-06", waitsOn: [{ linkId, delay: 2 }] });
  await ask("link_tasks", { predecessor: field, successor: milestone.id });
  expect(await ask("remove_link", { dependencyId: linkId })).toMatchObject({ id: field, start: "2090-06-01", waitsOn: [] });

  const { goals } = await ask("create_goal", { projectId, statement: "Nobody gets wet", milestone: milestone.id });
  expect(goals).toMatchObject([{ statement: "Every child sleeps outside" }, { statement: "Nobody gets wet", milestone: { id: milestone.id } }]);
  await ask("update_goal", { goalId: goals[1].id, statement: "Everybody stays dry" });
  expect((await ask("remove_goal", { goalId: goals[0].id })).goals).toMatchObject([{ id: goals[1].id, statement: "Everybody stays dry" }]);

  await ask("take_baseline", { projectId, name: "First plan" });
  const { baselines } = await ask("take_baseline", { projectId, name: "Second plan" });
  expect(baselines).toMatchObject([{ name: "First plan", isPicked: true }, { name: "Second plan", isPicked: false }]);
  expect((await ask("pick_baseline", { baselineId: baselines[1].id })).baselines).toMatchObject([{ isPicked: false }, { isPicked: true }]);

  const changed = await ask("update_task", { taskId: milestone.id, title: "Camp starts", deadline: "2090-06-12" });
  expect(changed).toMatchObject({ title: "Camp starts", deadline: "2090-06-12", isMilestone: true });
  const { activity } = await ask("get_task", { taskId: milestone.id });
  expect(activity.newestFirst.length).toBeGreaterThan(5);
  expect(new Set(activity.newestFirst.map(({ by }: { by: string }) => by))).toEqual(new Set([viaClaude]));
});

test("the Lead creates an agent through an app, which never sees its token, and gives it reviewed work", async () => {
  await allowClaude();
  const agent = await ask("create_agent", { name: "Designer", icon: "Writer" });
  expect(agent).toEqual({ id: expect.any(String), name: "Designer", icon: "Writer" });

  const projectId = project.id;
  const listed = { id: agent.id, name: "Designer", kind: "agent", owner: { id: ada.id, name: "Ada Lovelace" } };
  expect((await ask("list_people_to_add", { projectId })).people).toContainEqual(listed);
  expect(await ask("add_member", { projectId, memberId: agent.id, role: "Member" })).toEqual({ ...listed, role: "Member" });
  expect((await ask("list_people_to_add", { projectId })).people).not.toContainEqual(listed);

  const { id: taskId, flags } = await ask("create_task", { projectId, title: "Draw the poster", assignees: [agent.id] });
  expect(flags).toContain("Needs reviewer");
  const reviewed = await ask("pick_reviewer", { taskId, reviewer: ada.id });
  expect(reviewed.reviewer).toEqual({ id: ada.id, name: "Ada Lovelace" });
  expect(reviewed.flags).not.toContain("Needs reviewer");
  expect((await ask("pick_reviewer", { taskId, reviewer: null })).reviewer).toBeNull();
});

test("the Lead creates buckets through an app and puts a task in one at once", async () => {
  await allowClaude();
  const projectId = project.id;
  expect(await ask("create_bucket", { projectId, name: "  " })).toEqual({ refused: expect.stringContaining("Give the bucket a name.") });
  await ask("create_bucket", { projectId, name: "Food" });
  const { id, buckets } = await ask("create_bucket", { projectId, name: "Stage" });
  expect(id).toBe(projectId);
  expect(buckets).toEqual([
    { id: expect.any(String), name: "Food" },
    { id: expect.any(String), name: "Stage" },
  ]);
  // The screens only list what happened to tasks, so this is read where it is kept.
  const { rows } = await database().query(
    `select author_id as "authorId", app, changes from dandori.activity_entries
     where project_id = $1 and action = 'changed the buckets' order by id`,
    [projectId],
  );
  expect(rows).toEqual([
    { authorId: ada.id, app: "Claude", changes: { buckets: { from: [], to: ["Food"] } } },
    { authorId: ada.id, app: "Claude", changes: { buckets: { from: ["Food"], to: ["Food", "Stage"] } } },
  ]);

  const task = await ask("create_task", { projectId, title: "Plan the menu", bucket: buckets[0].id });
  expect(task.bucket).toBe("Food");
  expect((await ask("update_task", { taskId: task.id, bucket: buckets[1].id })).bucket).toBe("Stage");
});

test("an app can't set up a project where the person isn't the Lead", async () => {
  await allowClaude();
  const { id: projectId } = done(await createProject(grace, { name: "New website", startDate: "2026-03-01" }));
  const { id: milestone } = done(await createMilestone(grace, { projectId, title: "Site is live" }));
  expect(await ask("list_people_to_add", { projectId })).toEqual({ refused: "There is no such project, or you aren't a member of it." });
  done(await addMember(grace, { projectId, memberId: ada.id, role: "Member" }));

  const onlyLead = (what: string) => ({ refused: expect.stringMatching(`^Only the project's Lead can change its ${what}`) });
  expect(await ask("list_people_to_add", { projectId })).toEqual(onlyLead("settings, members"));
  expect(await ask("add_member", { projectId, memberId: ada.id, role: "Sponsor" })).toEqual(onlyLead("settings, members"));
  expect(await ask("create_bucket", { projectId, name: "Mine" })).toEqual(onlyLead("settings, members"));
  expect(await ask("create_milestone", { projectId, title: "Mine" })).toEqual(onlyLead("links, sprints, milestones"));
  expect(await ask("create_goal", { projectId, statement: "Mine", milestone })).toEqual(onlyLead("links, sprints, milestones"));
  expect(await ask("take_baseline", { projectId, name: "Mine" })).toEqual(onlyLead("links, sprints, milestones"));
  expect(await ask("update_task", { taskId: milestone, title: "Mine" })).toEqual({
    refused: "Only the Lead and whoever a task is assigned to can change it.",
  });
  expect(await listTasks(ada, projectId)).toMatchObject([{ title: "Site is live" }]);
  expect((await ask("get_project", { projectId })).buckets).toEqual([]);
});

test("what someone does through an app is theirs and names the app, unlike what they and their agents do", async () => {
  await allowClaude();
  const { id: taskId } = await ask("create_task", { projectId: project.id, title: "Book the hall" });
  expect(await ask("claim_task", { taskId })).toMatchObject({ assignees: [{ id: ada.id, name: "Ada Lovelace" }] });
  await ask("update_task", { taskId, status: "On Going" });
  await ask("post_note", { taskId, text: "They hold it until Friday." });
  done(await updateTask(ada, { taskId, priority: "Urgent" }));
  const agent = done(await createAgent(ada, { name: "Engineer", icon: "Engineer" }));
  done(await addMember(ada, { projectId: project.id, memberId: agent.id, role: "Member" }));
  await ask("post_note", { taskId, text: "I can call them." }, agent.token);

  const { activity } = await ask("get_task", { taskId });
  expect(activity.newestFirst.toReversed()).toMatchObject([
    { by: viaClaude, change: "added the task" },
    { by: viaClaude, change: "took the task" },
    { by: viaClaude, change: "changed the status from Not Started to On Going" },
    { by: viaClaude, note: "They hold it until Friday." },
    { by: "Ada Lovelace", change: "changed the priority from Medium to Urgent" },
    { by: "Engineer", note: "I can call them." },
  ]);
});

test("an app is refused what the person may not do, with the reason that they would see", async () => {
  await allowClaude();
  const theirs = done(await createProject(grace, { name: "New website", startDate: "2026-03-01" }));
  const { id: taskId } = done(await createTask(grace, { projectId: theirs.id, title: "Write the home page", assignees: [grace.id] }));
  expect(await ask("post_note", { taskId, text: "Hello" })).toEqual({ refused: "There is no such task, or you aren't a member of its project." });

  done(await addMember(grace, { projectId: theirs.id, memberId: ada.id, role: "Member" }));
  expect(await ask("update_task", { taskId, title: "Mine" })).toEqual({
    refused: "Only the Lead and whoever a task is assigned to can change it.",
  });
  expect((await ask("get_task", { taskId })).title).toBe("Write the home page");
});

test("the screens say what came through an app", async () => {
  await allowClaude();
  const { id: taskId } = await ask("create_task", { projectId: project.id, title: "Book the hall" });
  await ask("post_note", { taskId, text: "They hold it until Friday." });

  const page = await chrome.newPage({ baseURL: app.url, storageState: await signIn(chrome, app.url, "ada-l") });
  await page.goto(`/projects/${project.id}/board?task=${taskId}&tab=activity`);
  const activity = page.getByRole("log", { name: "Activity" });
  await activity.getByText(`${viaClaude} added the task`).waitFor();
  await page.getByLabel("New note").fill("I signed it.");
  await page.getByRole("button", { name: "Post" }).click();
  await activity.getByText("I signed it.").waitFor();
  const notes = (await activity.getByRole("listitem").allInnerTexts()).slice(1).map((line) => line.replace(/\d\d:\d\d/, "12:00"));
  expect(notes).toEqual([
    expect.stringMatching(/^Ada Lovelace via Claude, 12:00\s+They hold it until Friday\.$/),
    expect.stringMatching(/^Ada Lovelace, 12:00\s+I signed it\.$/),
  ]);

  await page.goto(`/activity?project=${project.id}`);
  const entries = page.getByRole("main").getByRole("listitem");
  await entries.first().waitFor();
  expect(await entries.locator("strong").allInnerTexts()).toEqual(["Ada Lovelace", viaClaude, viaClaude]);
  await page.context().close();
});
