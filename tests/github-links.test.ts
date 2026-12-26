import type { Browser, Locator, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test, vi } from "vitest";
import { migrate } from "../db/migrate.ts";
import type { Outcome, Person, Project, Task } from "../src/model.ts";
import { createAgent } from "../src/server/agents.ts";
import { addMember, createProject, createTask, setTaskStatus, updateTask } from "../src/server/commands.ts";
import { today } from "../src/server/config.ts";
import { database } from "../src/server/database.ts";
import { refreshGitHubLinks } from "../src/server/github-links.ts";
import { listTasks } from "../src/server/projects.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { githubAppSettings, startFakeGithub } from "./support/fake-github.ts";
import { askTool } from "./support/mcp-client.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* The issues and pull requests that tasks link to, with a stand-in for GitHub. */

let testDatabase: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let session: Awaited<ReturnType<typeof signIn>>;
let github: Awaited<ReturnType<typeof startFakeGithub>>;
let ada: Person;
let grace: Person;
let project: Project;
let task: Task;

/** What is on GitHub. */
const repos: Parameters<typeof startFakeGithub>[0] = {
  "ada-l/fair": {
    items: {
      1: { title: "Find a hall", state: "open" },
      2: { title: "Print posters", state: "closed" },
      3: { title: "Add the map", state: "open", pull: {} },
      4: { title: "Try another map", state: "open", pull: { draft: true } },
      5: { title: "Fix the date", state: "closed", pull: { mergedAt: "2026-01-06T09:30:00Z" } },
      6: { title: "Sell hats", state: "closed", pull: {} },
      // A draft can be closed too.
      7: { title: "Sell socks", state: "closed", pull: { draft: true } },
    },
  },
  "ada-l/budget": { isPrivate: true, hasApp: true, items: { 1: { title: "Pay the band", state: "open" } } },
  "ada-l/surprise": { isPrivate: true, items: { 1: { title: "Cake for Grace", state: "open" } } },
};

beforeAll(async () => {
  github = await startFakeGithub(repos);
  testDatabase = await createDatabase();
  await migrate(testDatabase.url);
  const settings = { DATABASE_URL: testDatabase.url, ALLOWED_GITHUB_ACCOUNTS: "ada-l,grace-h", GITHUB_API_URL: github.url, ...githubAppSettings };
  Object.assign(process.env, settings);
  app = await startApp({ ...inject("appSettings"), ...settings });
  chrome = await launchChrome();
  session = await signIn(chrome, app.url, "ada-l");
  await signIn(chrome, app.url, "grace-h");
  [ada, grace] = (await query(testDatabase.url, `select id, kind, github_login as "githubLogin", name from dandori.people order by name`)) as [Person, Person];
}, 30_000);

afterAll(async () => {
  await chrome.close();
  app.stop();
  github.stop();
  await database().end();
  await testDatabase.drop();
});

beforeEach(async () => {
  github.asked.length = 0;
  github.isDown = false;
  project = done(await createProject(ada, { name: "Spring fair", startDate: "2090-03-01" }));
  task = done(await createTask(ada, { projectId: project.id, title: "Book the hall" }));
});

function done<T>(outcome: Outcome<T>): T {
  if (!outcome.ok) throw new Error(`Refused: ${outcome.reason}`);
  return outcome.value;
}

const link = async (...addresses: string[]) => done(await updateTask(ada, { taskId: task.id, linkGithub: addresses }));
const readTask = async () => (await listTasks(ada, project.id)).find(({ id }) => id === task.id)!;
const refresh = async () => (await refreshGitHubLinks(ada, task.id)).map(({ title, state, lastKnown }) => [title, state, lastKnown]);

test("a link gets the title of its issue or pull request, and whether that is open, draft, merged or closed", async () => {
  await link(...[1, 2, 3, 4, 5, 6, 7].map((number) => `ada-l/fair#${number}`));
  expect(await refresh()).toEqual([
    ["Find a hall", "open", null],
    ["Print posters", "closed", null],
    ["Add the map", "open", null],
    ["Try another map", "draft", null],
    ["Fix the date", "merged", null],
    ["Sell hats", "closed", null],
    ["Sell socks", "closed", null],
  ]);
  const [first] = (await readTask()).githubLinks;
  expect(first).toMatchObject({ title: "Find a hall", state: "open" });
  expect(Date.now() - Date.parse(first!.checkedAt!)).toBeLessThan(60_000);
  // Someone who isn't in the project gets nothing, and GitHub isn't asked for them.
  github.asked.length = 0;
  expect(await refreshGitHubLinks(grace, task.id)).toEqual([]);
  expect(github.asked).toEqual([]);
});

test("a private repo is read as the app where it is installed, and says nothing where it isn't", async () => {
  await link("ada-l/budget#1", "ada-l/surprise#1", "ada-l/fair#99", "nobody/nothing#1");
  const unknown = [null, null, null];
  expect(await refresh()).toEqual([["Pay the band", "open", null], unknown, unknown, unknown]);
  expect(github.asked.filter(({ question }) => question.includes("/issues/")).every(({ as }) => as === "an installation")).toBe(true);
});

test("what a link showed goes away when the repo can't be seen any more", async () => {
  await link("ada-l/surprise#1");
  await database().query("update dandori.github_links set title = 'Cake for Grace', state = 'open', checked_at = now() where task_id = $1", [task.id]);
  expect(await refresh()).toEqual([[null, null, null]]);
  expect((await readTask()).githubLinks).toMatchObject([{ title: null, state: null }]);
});

test("without the app's settings public repos can still be read, and private ones can't", async () => {
  vi.stubEnv("GITHUB_APP_CLIENT_ID", "");
  vi.stubEnv("GITHUB_APP_PRIVATE_KEY", "");
  try {
    await link("ada-l/fair#1", "ada-l/budget#1");
    expect(await refresh()).toEqual([["Find a hall", "open", null], [null, null, null]]);
    expect(github.asked.map(({ as }) => as)).toEqual(["nobody", "nobody"]);
  } finally {
    vi.unstubAllEnvs();
  }
});

test("a key that is written on one line works too", async () => {
  vi.stubEnv("GITHUB_APP_PRIVATE_KEY", githubAppSettings.GITHUB_APP_PRIVATE_KEY.replaceAll("\n", "\\n"));
  try {
    await link("ada-l/budget#1");
    expect(await refresh()).toEqual([["Pay the band", "open", null]]);
  } finally {
    vi.unstubAllEnvs();
  }
});

test("when GitHub can't be reached, the last known state stays, with when it was checked", async () => {
  await link("ada-l/fair#1", "ada-l/fair#2");
  await refresh();
  await link("ada-l/fair#3");
  const { githubLinks } = await readTask();
  await database().query("update dandori.github_links set checked_at = '2026-03-02 01:30+00' where task_id = $1 and number = 1", [task.id]);
  github.isDown = true;
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await refresh()).toEqual([
    // Still the day before in São Paulo.
    ["Find a hall", "open", { day: "2026-03-01", time: "22:30" }],
    ["Print posters", "closed", { day: today(), time: expect.stringMatching(/^\d\d:\d\d$/) }],
    [null, null, null],
  ]);
  expect(log).toHaveBeenCalledTimes(3);
  log.mockRestore();
  expect((await readTask()).githubLinks.slice(1)).toEqual(githubLinks.slice(1));
});

test("completing a task doesn't touch its issue, and an issue that is closed doesn't touch the task", async () => {
  await link("ada-l/budget#1", "ada-l/fair#2");
  const before = await readTask();
  const readEntries = async () => (await database().query("select from dandori.activity_entries where task_id = $1", [task.id])).rowCount;
  const entries = await readEntries();
  await refresh();
  expect(await readTask()).toEqual({ ...before, githubLinks: expect.any(Array) });
  expect(await readEntries()).toBe(entries);

  done(await setTaskStatus(ada, { taskId: task.id, status: "Completed" }));
  await refresh();
  // The only thing it ever does on GitHub is to ask for a token to read with.
  const changes = github.asked.map(({ question }) => question).filter((question) => !question.startsWith("GET "));
  expect(changes.every((question) => question === "POST /app/installations/42/access_tokens")).toBe(true);
});

const details = (page: Page) => page.getByRole("dialog");
const rows = (section: Locator) => section.getByRole("listitem").allInnerTexts();
const taskAddress = () => `/projects/${project.id}/board?task=${task.id}`;

async function openPage() {
  const page = await chrome.newPage({ baseURL: app.url, storageState: session });
  return { page, section: details(page).getByRole("region", { name: "GitHub" }) };
}

test("a member links an issue in the open task, sees its state, and takes the link off again", async () => {
  const { page, section } = await openPage();
  await page.goto(`/projects/${project.id}/settings`);
  const repos = page.getByRole("region", { name: "GitHub repos" });
  await repos.getByLabel("New repo").fill("https://github.com/ada-l/fair");
  await repos.getByRole("button", { name: "Add repo" }).click();
  await repos.getByRole("link", { name: "ada-l/fair" }).waitFor();

  await page.goto(taskAddress());
  await section.getByRole("button", { name: "Link an issue or pull request" }).click();
  const address = section.getByLabel("Its address on GitHub, or its repo and number");
  expect(await address.getAttribute("placeholder")).toBe("ada-l/fair#12");
  await address.fill("https://example.com/1");
  await page.keyboard.press("Enter");
  await section.getByText("Give the address of an issue or a pull request on GitHub, or write it as owner/repo#12.").waitFor();
  await address.fill("https://github.com/ada-l/fair/pull/5");
  await page.keyboard.press("Enter");
  const found = section.getByRole("link", { name: "Fix the date" });
  await found.waitFor();
  expect(await found.getAttribute("href")).toBe("https://github.com/ada-l/fair/issues/5");
  expect((await rows(section)).map((row) => row.split(/\s*\n\s*/))).toEqual([["Fix the date", "Merged", "ada-l/fair#5"]]);

  await section.getByRole("button", { name: "Remove the link to ada-l/fair#5" }).click();
  await found.waitFor({ state: "detached" });
  await page.goto(`/projects/${project.id}/settings`);
  await repos.getByRole("button", { name: "Take ada-l/fair off the list" }).click();
  await repos.getByRole("link").waitFor({ state: "detached" });
  await page.context().close();
});

test("opening a task checks its links again, and still works when GitHub can't be reached", async () => {
  await link("ada-l/fair#1", "ada-l/surprise#1");
  // As if it was a draft when it was last checked.
  const known = "update dandori.github_links set title = 'Find a hall', state = 'draft', checked_at = '2026-03-02 12:30+00' where task_id = $1 and number = 1 and repo = 'ada-l/fair'";
  await database().query(known, [task.id]);
  github.isDown = true;
  const { page, section } = await openPage();
  await page.goto(taskAddress());
  await section.getByText("GitHub can’t be reached, checked 02/03/26 at 09:30").waitFor();
  expect((await rows(section)).map((row) => row.split(/\s*\n\s*/).slice(0, 2))).toEqual([
    ["Find a hall", "Draft"],
    ["ada-l/surprise#1", "State not available"],
  ]);
  await details(page).getByLabel("Title").waitFor();

  github.isDown = false;
  await details(page).getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("link", { name: "Book the hall" }).click();
  await section.getByText("Open", { exact: true }).waitFor();
  expect((await rows(section)).map((row) => row.split(/\s*\n\s*/))).toEqual([
    ["Find a hall", "Open", "ada-l/fair#1"],
    ["ada-l/surprise#1", "State not available"],
  ]);
  expect(await section.getByText("Cake").count()).toBe(0);
  await expectAccentToBeReplaceable(page);
  await page.setViewportSize(phone);
  expect((await findSidewaysScrolling(page)).filter((element) => !element.includes("board"))).toEqual([]);
  await page.context().close();
});

test("whoever may not change a task reads its links, and only a person who is signed in can have them checked", async () => {
  done(await addMember(ada, { projectId: project.id, memberId: grace.id, role: "Member" }));
  await link("ada-l/fair#2");
  const storageState = await signIn(chrome, app.url, "grace-h");
  const page = await chrome.newPage({ baseURL: app.url, storageState });
  await page.goto(taskAddress());
  const section = details(page).getByRole("region", { name: "GitHub" });
  await section.getByRole("link", { name: "Print posters" }).waitFor();
  expect(await section.getByRole("button").count()).toBe(0);
  await page.context().close();
  expect((await fetch(`${app.url}/github-links?task=${task.id}`, { method: "POST" })).status).toBe(401);
});

test("an agent links a task to an issue, and reads its state with the task", async () => {
  const { id, token } = done(await createAgent(ada, { name: "Engineer", icon: "Engineer" }));
  done(await addMember(ada, { projectId: project.id, memberId: id, role: "Member" }));
  const ask = (name: string, input: Record<string, unknown>) => askTool(app.url, token, name, input);
  const created = await ask("create_task", { projectId: project.id, title: "Draw the map", assignees: [id], githubLinks: ["ada-l/fair#3"] });
  await ask("update_task", { taskId: created.id, linkGithub: ["https://github.com/ada-l/budget/issues/1"], unlinkGithub: [created.githubLinks[0].id] });
  expect((await ask("get_task", { taskId: created.id })).githubLinks).toEqual([
    { id: expect.any(String), repo: "ada-l/budget", number: 1, title: "Pay the band", state: "open", checkedAt: expect.stringContaining("T") },
  ]);
});
