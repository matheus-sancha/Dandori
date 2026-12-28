import { readdirSync } from "node:fs";
import type { Browser } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import type { Outcome, Project, Task } from "../src/model.ts";
import { addDays } from "../src/schedule.ts";
import { createAgent } from "../src/server/agents.ts";
import {
  addDependency,
  addMember,
  addSubtask,
  createProject,
  createTask,
  makeRecurring,
  postNote,
  setTaskStatus,
} from "../src/server/commands.ts";
import { today } from "../src/server/config.ts";
import { database } from "../src/server/database.ts";
import { updateGitHubLinks } from "../src/server/github-links.ts";
import { listTasks } from "../src/server/projects.ts";
import { createScheduleKey, revokeScheduleKey } from "../src/server/schedule-key.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase } from "./support/database.ts";
import { initialize } from "./support/mcp-client.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* The key with which a program reads what is due to start, and nothing else. */

const ada = { id: "0b0e7a52-6a0f-4f0e-9a55-3f1f5e3c9a01", kind: "person" as const, githubLogin: "ada-l", name: "Ada Lovelace" };
const grace = { id: "7c1d2f43-2b9e-4c58-8d17-9e2a4b6c8d02", kind: "person" as const, githubLogin: "grace-h", name: "Grace Hopper" };
/** She signed in once, and has been taken off the list since. */
const mary = { id: "5b6c7d8e-9f01-4a2b-8c3d-4e5f6a7b8c04", kind: "person" as const, githubLogin: "mary-s", name: "Mary Somerville" };

let testDatabase: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let session: Awaited<ReturnType<typeof signIn>>;
/** Ada's, and so is the key. */
let project: Project;
let key: string;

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
  await database().query("truncate dandori.projects cascade");
  project = done(await createProject(ada, { name: "Spring fair", startDate: "2026-03-01" }));
  key = done(await createScheduleKey(ada));
});

function done<T>(outcome: Outcome<T>): T {
  if (!outcome.ok) throw new Error(`Refused: ${outcome.reason}`);
  return outcome.value;
}

/** Adds a task to Ada's project, with an issue unless `fields` says otherwise. */
const addTask = async (title: string, fields: Partial<Parameters<typeof createTask>[1]> = {}): Promise<Task> =>
  done(await createTask(ada, { projectId: project.id, title, githubLinks: ["ada-l/fair#1"], ...fields }));

const ask = (token?: string, headers: Record<string, string> = {}) =>
  fetch(`${app.url}/api/schedule`, { headers: { ...headers, ...(token && { Authorization: `Bearer ${token}` }) } });

async function readTasks(token = key) {
  const response = await ask(token);
  expect(response.status).toBe(200);
  return (await response.json()).tasks as { title: string; isWaiting: boolean; isDue: boolean; githubIssues: string[] }[];
}
const readTitles = async (token = key) => (await readTasks(token)).map(({ title }) => title);

test("a schedule key is kept only as a hash", async () => {
  expect(key).toMatch(/^dandori_schedule_[\w-]{43}$/);
  const { rows } = await database().query("select people::text as all from dandori.people where id = $1", [ada.id]);
  expect(rows[0].all).toContain("Ada Lovelace");
  expect(rows[0].all).not.toContain(key.slice("dandori_schedule_".length));
});

test("the answer has these fields of a task and no others", async () => {
  const { id: engineer } = done(await createAgent(ada, { name: "Engineer", icon: "Engineer" }));
  for (const memberId of [engineer, grace.id]) done(await addMember(ada, { projectId: project.id, memberId, role: "Member" }));
  const first = await addTask("Find a hall", { githubLinks: [] });
  const task = await addTask("Book the hall", {
    notes: "The big one.",
    duration: 2,
    earliestStart: "2090-03-04",
    deadline: "2090-03-31",
    assignees: [grace.id, engineer],
    tags: ["urgent-call"],
    attachments: [{ name: "Offer", url: "https://example.com/offer" }],
    githubLinks: ["ada-l/fair#1", "https://github.com/ada-l/budget/issues/2"],
  });
  done(await addDependency(ada, { predecessor: first.id, successor: task.id }));
  done(await addSubtask(ada, { taskId: task.id, title: "Sign" }));
  done(await postNote(ada, { taskId: task.id, text: "Nobody answers.", isBlocked: true }));

  const response = await ask(key);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({
    tasks: [
      {
        project: "Spring fair",
        title: "Book the hall",
        githubIssues: ["ada-l/fair#1", "ada-l/budget#2"],
        status: "Not Started",
        start: "2090-03-04",
        finish: "2090-03-05",
        deadline: "2090-03-31",
        agents: ["Engineer"],
        isWaiting: true,
        isDue: false,
      },
    ],
  });
});

test("only open tasks with an issue are in the answer, and only of the projects that the key's owner leads", async () => {
  for (const status of ["On Going", "Paused", "Completed", "Cancelled"] as const) {
    done(await setTaskStatus(ada, { taskId: (await addTask(status)).id, status }));
  }
  await addTask("Without an issue", { githubLinks: [] });
  // Its address says what it is, before GitHub has told anything.
  await addTask("With the address of a pull request", { githubLinks: ["https://github.com/ada-l/fair/pull/9"] });
  await addTask("With a pull request", { githubLinks: ["ada-l/fair#7"] });
  await addTask("With both", { githubLinks: ["ada-l/fair#7", "ada-l/fair#8"] });
  const told = { title: "Add the map", state: "open" as const, changedAt: "2026-03-01T10:00:00Z" };
  await updateGitHubLinks({ repo: "ada-l/fair", number: 7 }, { ...told, isPullRequest: true });
  await updateGitHubLinks({ repo: "ada-l/fair", number: 8 }, { ...told, isPullRequest: false });

  const other = done(await createProject(grace, { name: "Autumn fair", startDate: "2026-03-01" }));
  done(await addMember(grace, { projectId: other.id, memberId: ada.id, role: "Member" }));
  done(await createTask(grace, { projectId: other.id, title: "Pick apples", githubLinks: ["ada-l/fair#2"], assignees: [ada.id] }));

  const tasks = await readTasks();
  expect(tasks.map(({ title }) => title)).toEqual(["On Going", "Paused", "With both"]);
  expect(tasks[2]!.githubIssues).toEqual(["ada-l/fair#8"]);
  expect(await readTitles(done(await createScheduleKey(grace)))).toEqual(["Pick apples"]);
});

test("a task is due when it is Not Started, its planned start has come and nothing it waits on is unfinished", async () => {
  await addTask("Today", { earliestStart: today() });
  await addTask("Tomorrow", { earliestStart: addDays(today(), 1) });
  done(await setTaskStatus(ada, { taskId: (await addTask("Started")).id, status: "On Going" }));
  const waitFor = async (title: string, status: Task["status"], link: { type?: "Start to Start"; delay?: number } = {}) => {
    const first = await addTask(`Before ${title}`, { githubLinks: [] });
    done(await addDependency(ada, { predecessor: first.id, successor: (await addTask(title)).id, ...link }));
    done(await setTaskStatus(ada, { taskId: first.id, status }));
  };
  await waitFor("After an open one", "On Going");
  // Its dates would let it start, but the other task isn't finished.
  await waitFor("Beside an open one", "On Going", { type: "Start to Start" });
  await waitFor("Before the end of an open one", "On Going", { delay: -1 });
  await waitFor("After a Cancelled one", "Cancelled");
  // A task that finished today lets the next one start tomorrow.
  await waitFor("After one of today", "Completed");
  await waitFor("Right after one of today", "Completed", { delay: -1 });

  expect((await readTasks()).map(({ title, isWaiting, isDue }) => [title, isWaiting, isDue])).toEqual([
    ["Today", false, true],
    ["Tomorrow", false, false],
    ["Started", false, false],
    ["After an open one", true, false],
    ["Beside an open one", true, false],
    ["Before the end of an open one", true, false],
    ["After a Cancelled one", false, true],
    ["After one of today", false, false],
    ["Right after one of today", false, true],
  ]);
});

test("nothing but a key that is good now gets an answer", async () => {
  const { token: agentToken } = done(await createAgent(ada, { name: "Engineer", icon: "Engineer" }));
  const expectRefusal = async (response: Response) => {
    expect(response.status).toBe(401);
    expect(await response.text()).toBe("The schedule key is missing or wrong.");
  };
  await expectRefusal(await ask());
  await expectRefusal(await ask("dandori_schedule_made-up"));
  await expectRefusal(await ask(agentToken));
  // Of an app that acts for Ada, and of her own browser.
  await expectRefusal(await ask(inject("accessTokens").ada));
  await expectRefusal(await ask(inject("accessTokens").adaInBrowser));
  const cookie = session.cookies.map(({ name, value }) => `${name}=${value}`).join("; ");
  expect((await fetch(`${app.url}/settings`, { headers: { Cookie: cookie }, redirect: "manual" })).status).toBe(200);
  await expectRefusal(await ask(undefined, { Cookie: cookie }));
  await expectRefusal(await ask(done(await createScheduleKey(mary))));

  const second = done(await createScheduleKey(ada));
  await expectRefusal(await ask(key));
  expect((await ask(second)).status).toBe(200);
  done(await revokeScheduleKey(ada));
  await expectRefusal(await ask(second));
});

/** Every address of the app that isn't the key's own, from the files that make them, with whether it is a page. */
const listAddresses = () =>
  readdirSync("src/app", { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/").match(/^(.*?)\/?(page|route)\.tsx?$/))
    .flatMap((match) => {
      if (!match) return [];
      const path = `/${match[1]!.replace("(app)", "").replace("[projectId]", project.id)}`.replace("//", "/");
      return path === "/api/schedule" ? [] : [{ path, isPage: match[2] === "page" }];
    });

/** Everything in the database. */
async function readEverything() {
  const { rows: tables } = await database().query<{ name: string }>(
    "select format('%I.%I', table_schema, table_name) as name from information_schema.tables where table_schema = 'dandori' order by 1",
  );
  const found: Record<string, unknown> = {};
  for (const { name } of tables) {
    found[name] = (await database().query(`select coalesce(json_agg(t order by t::text), '[]') as rows from ${name} t`)).rows[0].rows;
  }
  return found;
}

test("with the key every page and every other route answers as it does without a sign-in", async () => {
  await addTask("Book the hall");
  const addresses = listAddresses();
  expect(addresses.map(({ path }) => path)).toEqual(expect.arrayContaining(["/", "/settings", `/projects/${project.id}/board`, "/api/mcp", "/search"]));
  const before = await readEverything();
  const cookie = `sb-127-auth-token=${key}`;
  for (const { path, isPage } of addresses) {
    for (const method of isPage ? ["GET"] : ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
      const open = async (headers: Record<string, string>) => {
        const response = await fetch(app.url + path, { method, headers, redirect: "manual" });
        // Next.js writes the scripts of the same page in another order now and then.
        const text = (await response.text()).replaceAll(/<script.*?<\/script>/gs, "");
        return { address: `${method} ${path}`, status: response.status, location: response.headers.get("location"), text };
      };
      const signedOut = await open({});
      const withKey = await open({ Authorization: `Bearer ${key}`, Cookie: cookie });
      expect(withKey).toEqual(signedOut);
      expect(withKey.text).not.toContain("Book the hall");
    }
  }

  const refused = await initialize(app.url, key);
  const signedOut = await initialize(app.url);
  expect([refused.status, await refused.text()]).toEqual([401, await signedOut.text()]);
  // As for every token that isn't good, the header also says so.
  expect(refused.headers.get("www-authenticate")).toBe(signedOut.headers.get("www-authenticate")!.replace("Bearer ", 'Bearer error="invalid_token", '));
  expect(await readEverything()).toEqual(before);
});

test("no request with the key changes any data, also when a recurring task is due to come back", async () => {
  const chore = await addTask("Water the plants", { githubLinks: ["ada-l/fair#1", "ada-l/fair#7"] });
  const pull = { title: "Add the map", state: "open" as const, isPullRequest: true, changedAt: "2026-03-01T10:00:00Z" };
  await updateGitHubLinks({ repo: "ada-l/fair", number: 7 }, pull);
  done(await makeRecurring(ada, { taskId: chore.id, every: 1, unit: "day", start: addDays(today(), -3) }));
  done(await setTaskStatus(ada, { taskId: chore.id, status: "Completed" }));
  await database().query("update dandori.recurrences set next_on = $1", [today()]);
  await addTask("Book the hall");

  const before = await readEverything();
  expect(await readTitles()).toEqual(["Book the hall"]);
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const response = await fetch(`${app.url}/api/schedule`, { method, headers: { Authorization: `Bearer ${key}` }, body: "{}" });
    expect(response.status).toBe(405);
  }
  expect(await readEverything()).toEqual(before);

  // Someone who opens Dandori makes it come back, and then the key shows it too.
  await listTasks(ada, project.id);
  expect((await readTasks()).map(({ title, githubIssues }) => [title, githubIssues])).toEqual([
    ["Book the hall", ["ada-l/fair#1"]],
    ["Water the plants", ["ada-l/fair#1"]],
  ]);
});

test("someone creates a schedule key in Settings, copies it, replaces it and revokes it", async () => {
  done(await revokeScheduleKey(ada));
  await addTask("Book the hall");
  const page = await chrome.newPage({ baseURL: app.url, storageState: session, viewport: phone });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/settings");
  const card = page.getByRole("region", { name: "Schedule key" });
  await card.getByRole("button", { name: "Create key" }).click();
  const shown = card.getByRole("textbox", { name: "Your schedule key" });
  const first = await shown.inputValue();
  expect(await readTitles(first)).toEqual(["Book the hall"]);
  await card.getByRole("button", { name: "Copy key" }).click();
  await card.getByText("Copied").waitFor();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(first);
  expect(await findSidewaysScrolling(page)).toEqual([]);

  // It is gone with the page.
  await page.reload();
  await card.getByRole("button", { name: "Replace the schedule key" }).click();
  expect(await page.content()).not.toContain(first);
  await page.getByRole("dialog").getByRole("button", { name: "New key" }).click();
  await shown.waitFor();
  const second = await shown.inputValue();
  expect([(await ask(first)).status, (await ask(second)).status]).toEqual([401, 200]);

  await card.getByRole("button", { name: "Revoke the schedule key" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Revoke" }).click();
  await card.getByRole("button", { name: "Create key" }).waitFor();
  await shown.waitFor({ state: "detached" });
  expect((await ask(second)).status).toBe(401);
  await expectAccentToBeReplaceable(page);
  await page.context().close();
});
