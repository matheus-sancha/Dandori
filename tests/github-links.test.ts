import type { Browser, Locator, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test, vi } from "vitest";
import { migrate } from "../db/migrate.ts";
import type { Outcome, Person, Project, Task } from "../src/model.ts";
import { createAgent } from "../src/server/agents.ts";
import { addMember, createProject, createTask, setTaskStatus, updateTask } from "../src/server/commands.ts";
import { today } from "../src/server/config.ts";
import { database } from "../src/server/database.ts";
import { isFromGitHub } from "../src/server/github.ts";
import { readGitHubLinks, refreshGitHubLinks } from "../src/server/github-links.ts";
import { listTasks } from "../src/server/projects.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { githubAppSettings, signMessage, startFakeGithub, writeMessage } from "./support/fake-github.ts";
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
/** Whether each link of the task is a pull request, as far as Dandori knows. */
const readKinds = async () =>
  (await query(testDatabase.url, "select is_pull_request as kind from dandori.github_links where task_id = $1 order by added_at", [task.id])).map(({ kind }) => kind);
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

test("whether a link is a pull request comes from its address, and from GitHub once that tells", async () => {
  await link("https://github.com/ada-l/fair/pull/3", "https://github.com/ada-l/fair/issues/6", "ada-l/fair#4", "ada-l/fair#1", "github.com/ada-l/fair/pull/2");
  // GitHub has the address of an issue for a pull request too.
  expect(await readKinds()).toEqual([true, null, null, null, true]);
  await refresh();
  expect(await readKinds()).toEqual([true, true, true, false, false]);
  // It stays known when the repo can't be seen any more.
  await database().query("update dandori.github_links set repo = 'ada-l/surprise', number = number + 10 where task_id = $1", [task.id]);
  await refresh();
  expect((await readTask()).githubLinks.map(({ state }) => state)).toEqual([null, null, null, null, null]);
  expect(await readKinds()).toEqual([true, true, true, false, false]);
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

const send = async (message: RequestInit) => (await fetch(`${app.url}/api/github`, message)).status;
const readStates = async () => (await readTask()).githubLinks.map(({ title, state }) => [title, state]);
/** A time on the day that everything below happens. */
const at = (time: string) => `2026-03-02T${time}:00Z`;

test.each([
  ["closed issue", "closed", { title: "Pay the band", state: "closed" }, "closed"],
  ["reopened issue", "reopened", { title: "Pay the band", state: "open" }, "open"],
  ["issue with a new title", "edited", { title: "Pay the choir", state: "open" }, "open"],
  ["closed pull request", "closed", { title: "Add the prices", state: "closed", pull: {} }, "closed"],
  ["reopened pull request", "reopened", { title: "Add the prices", state: "open", pull: {} }, "open"],
  ["merged pull request", "closed", { title: "Add the prices", state: "closed", pull: { mergedAt: at("09:00") } }, "merged"],
  ["pull request that became a draft", "converted_to_draft", { title: "Add the prices", state: "open", pull: { draft: true } }, "draft"],
  ["draft that is ready", "ready_for_review", { title: "Add the prices", state: "open", pull: {} }, "open"],
] as const)("a message about a %s updates every task that links to it", async (_, action, item, state) => {
  await link("ada-l/budget#1", "ada-l/budget#2");
  const other = done(await createProject(grace, { name: "Autumn fair", startDate: "2090-09-01" }));
  // GitHub ignores case in the names of repos.
  const theirs = done(await createTask(grace, { projectId: other.id, title: "Count the money", githubLinks: ["Ada-L/Budget#1"] }));
  const before = await readTask();
  github.asked.length = 0;
  expect(await send(writeMessage("ada-l/budget", 1, action, { ...item, updatedAt: at("09:00") }))).toBe(204);
  expect(await readStates()).toEqual([[item.title, state], [null, null]]);
  expect(await readKinds()).toEqual(["pull" in item, null]);
  expect(await readGitHubLinks(grace, theirs.id)).toMatchObject([{ title: item.title, state }]);
  // Nothing else of the task changes, and GitHub doesn't have to be asked.
  expect(await readTask()).toEqual({ ...before, githubLinks: expect.any(Array) });
  expect(github.asked).toEqual([]);
});

test("a message with a wrong signature or none is refused and changes nothing", async () => {
  await link("ada-l/budget#1");
  const closed = { title: "Pay the band", state: "closed", updatedAt: at("09:00") } as const;
  const message = writeMessage("ada-l/budget", 1, "closed", closed);
  const { "X-Hub-Signature-256": signature, ...unsigned } = message.headers;
  for (const wrong of [
    { ...message, headers: unsigned },
    { ...message, headers: { ...unsigned, "X-Hub-Signature-256": "" } },
    { ...message, headers: { ...unsigned, "X-Hub-Signature-256": signature!.slice(0, -1) } },
    { ...message, body: message.body.replace("Pay the band", "Pay the king") },
    writeMessage("ada-l/budget", 1, "closed", closed, "another secret"),
  ])
    expect(await send(wrong)).toBe(401);
  expect(await readStates()).toEqual([[null, null]]);

  // The example in GitHub's documentation.
  const example = ["Hello, World!", "sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17"] as const;
  vi.stubEnv("GITHUB_WEBHOOK_SECRET", "It's a Secret to Everybody");
  expect(isFromGitHub(...example)).toBe(true);
  // Without the setting there is no secret, which isn't the same as an empty one.
  vi.stubEnv("GITHUB_WEBHOOK_SECRET", "");
  expect(isFromGitHub("Hello", signMessage("ping", "Hello", "").headers["X-Hub-Signature-256"]!)).toBe(false);
  vi.unstubAllEnvs();
});

test("a message that comes twice changes nothing more, and an older one that comes late is left out", async () => {
  await link("ada-l/budget#1");
  const pull = { title: "Add the prices", pull: {} };
  const opened = writeMessage("ada-l/budget", 1, "opened", { ...pull, state: "open", updatedAt: at("09:00") });
  const merged = writeMessage("ada-l/budget", 1, "closed", { ...pull, state: "closed", pull: { mergedAt: at("09:05") }, updatedAt: at("09:05") });
  for (const message of [merged, merged, opened]) {
    expect(await send(message)).toBe(204);
    expect(await readStates()).toEqual([["Add the prices", "merged"]]);
  }
});

test("what GitHub answers when a task opens doesn't replace something newer that it sent", async () => {
  await link("ada-l/budget#1");
  await send(writeMessage("ada-l/budget", 1, "closed", { title: "Pay the band", state: "closed", updatedAt: at("09:00") }));
  expect(await refresh()).toEqual([["Pay the band", "closed", null]]);
  // This link was known before the app could no longer see the repo, and is known again once it can.
  await database().query("update dandori.github_links set repo = 'ada-l/surprise' where task_id = $1", [task.id]);
  expect(await refresh()).toEqual([[null, null, null]]);
  await send(writeMessage("ada-l/surprise", 1, "edited", { title: "Cake for Grace", state: "open" }));
  expect(await readStates()).toEqual([["Cake for Grace", "open"]]);
});

test("a message about something that no task links to is accepted and ignored", async () => {
  await link("ada-l/budget#1");
  expect(await send(writeMessage("ada-l/budget", 9, "opened", { title: "Buy flags", state: "open" }))).toBe(204);
  expect(await send(signMessage("ping", JSON.stringify({ zen: "Keep it logically awesome.", hook_id: 1 })))).toBe(204);
  expect(await send(signMessage("installation", JSON.stringify({ action: "created" })))).toBe(204);
  expect(await readStates()).toEqual([[null, null]]);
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

test("a task that stays open shows what GitHub sends, without a reload", async () => {
  await link("ada-l/fair#3", "ada-l/budget#1");
  const { page, section } = await openPage();
  await page.clock.install();
  await page.goto(taskAddress());
  await section.getByText("Pay the band").waitFor();
  const readRows = async () => (await rows(section)).map((row) => row.split(/\s*\n\s*/).slice(0, 2));
  expect(await readRows()).toEqual([["Add the map", "Open"], ["Pay the band", "Open"]]);
  const loaded = await page.evaluate(() => performance.timeOrigin);
  const notes = details(page).getByLabel("Notes");
  await notes.fill("Not saved yet");

  await send(writeMessage("ada-l/fair", 3, "closed", { title: "Add the map", state: "closed", pull: { mergedAt: at("09:00") }, updatedAt: at("09:00") }));
  github.asked.length = 0;
  await page.clock.runFor(10_000);
  await section.getByText("Merged").waitFor();
  expect(await readRows()).toEqual([["Add the map", "Merged"], ["Pay the band", "Open"]]);
  expect(await notes.inputValue()).toBe("Not saved yet");

  // In the background it waits, and it looks as soon as it is back.
  const hide = (hidden: boolean) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  let looks = 0;
  page.on("request", (request) => request.url().includes("/github-links") && looks++);
  await hide(true);
  await send(writeMessage("ada-l/budget", 1, "closed", { title: "Pay the band", state: "closed", updatedAt: at("09:00") }));
  await page.clock.runFor(60_000);
  expect(looks).toBe(0);
  await hide(false);
  await section.getByText("Closed").waitFor();
  expect(github.asked).toEqual([]);
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(loaded);

  // Once it is closed, nothing asks any more.
  await details(page).getByRole("button", { name: "Close", exact: true }).click();
  const countLooks = async () => {
    looks = 0;
    await page.clock.runFor(20_000);
    return looks;
  };
  await expect.poll(countLooks).toBe(0);
  await page.context().close();
});

test("only a member of the project is told how its links are", async () => {
  await link("ada-l/fair#2");
  await refresh();
  expect(await readGitHubLinks(ada, task.id)).toMatchObject([{ title: "Print posters", state: "closed" }]);
  const storageState = await signIn(chrome, app.url, "grace-h");
  const page = await chrome.newPage({ baseURL: app.url, storageState });
  const response = await page.request.get(`/github-links?task=${task.id}`);
  expect([response.status(), await response.json()]).toEqual([200, []]);
  await page.context().close();
  expect((await fetch(`${app.url}/github-links?task=${task.id}`)).status).toBe(401);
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
