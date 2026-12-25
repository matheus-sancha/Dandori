import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { expectAccentToBeReplaceable, signIn } from "./support/screens.ts";

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let sessions: Awaited<ReturnType<typeof signIn>>[];
/** Ada leads the project. Grace is let in by the tests. */
let ada: Page;
let grace: Page;
let project: string;

beforeAll(async () => {
  database = await createDatabase();
  await migrate(database.url);
  app = await startApp({ ...inject("appSettings"), DATABASE_URL: database.url, ALLOWED_GITHUB_ACCOUNTS: "ada-l,grace-h" });
  chrome = await launchChrome();
  sessions = [await signIn(chrome, app.url, "ada-l"), await signIn(chrome, app.url, "grace-h")];
}, 30_000);

afterAll(async () => {
  await chrome.close();
  app.stop();
  await database.drop();
});

beforeEach(async () => {
  [ada, grace] = (await Promise.all(sessions.map((storageState) => chrome.newPage({ baseURL: app.url, storageState })))) as [Page, Page];
  await ada.goto("/projects/new");
  await ada.getByLabel("Name").fill("Spring fair");
  await ada.getByRole("button", { name: "Create the project" }).click();
  await ada.getByRole("link", { name: "Go to the Board" }).click();
  await ada.waitForURL("**/board");
  project = ada.url().replace("/board", "");
  return () => Promise.all([ada, grace].map((page) => page.context().close()));
});

const row = (page: Page, name: string) => page.getByRole("list", { name: "Members" }).getByRole("listitem").filter({ hasText: name });
const card = (page: Page, title: string) => page.getByRole("link", { name: title });
const details = (page: Page) => page.getByRole("dialog");

async function addGrace(role = "Member") {
  await ada.goto(`${project}/members`);
  await ada.getByRole("combobox", { name: "Person or agent", exact: true }).selectOption("Grace Hopper (grace-h)");
  await ada.getByRole("combobox", { name: "Role", exact: true }).selectOption(role);
  await ada.getByRole("button", { name: "Add" }).click();
  await row(ada, "Grace Hopper").waitFor();
}

async function addTask(title: string, assignee?: string) {
  await ada.goto(`${project}/board`);
  await ada.getByRole("button", { name: "Add task" }).click();
  await ada.getByLabel("Title of the new task").fill(title);
  if (assignee) await ada.getByRole("combobox", { name: "Assign the new task to", exact: true }).selectOption(assignee);
  await ada.getByRole("button", { name: "Add task" }).click();
  await card(ada, title).waitFor();
}

test("the Lead adds someone, changes their role and removes them again", async () => {
  await addGrace("Sponsor");
  await ada.getByText("Everyone who uses Dandori is already here.").waitFor();
  await ada.getByRole("combobox", { name: "Role of Grace Hopper", exact: true }).selectOption("Member");
  await expect.poll(() => ada.getByRole("combobox", { name: "Role of Grace Hopper", exact: true }).inputValue()).toBe("Member");
  await grace.goto(`${project}/members`);
  expect(await row(grace, "Grace Hopper").textContent()).toContain("Member");

  await ada.getByRole("button", { name: "Remove Grace Hopper" }).click();
  await ada.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await ada.getByRole("button", { name: "Remove Grace Hopper" }).click();
  await ada.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await row(ada, "Grace Hopper").waitFor({ state: "detached" });
  expect((await grace.goto(`${project}/board`))!.status()).toBe(404);
});

test("the Lead hands the project over, and then can't manage it any more", async () => {
  await addGrace();
  await ada.getByRole("button", { name: "Make Grace Hopper the Lead" }).click();
  await ada.getByRole("dialog").getByRole("button", { name: "Make Lead" }).click();
  await row(ada, "Grace Hopper").getByText("Lead", { exact: true }).waitFor();
  expect(await ada.getByRole("combobox").count()).toBe(0);
  expect(await ada.getByRole("heading", { name: "Add someone" }).count()).toBe(0);
  expect(await ada.getByRole("link", { name: "Settings" }).count()).toBe(0);
  await ada.goto(`${project}/settings`);
  await ada.getByText("Only the project’s Lead can change its settings.").waitFor();
});

test("a refused change to the members says why", async () => {
  await addGrace();
  const otherTab = await chrome.newPage({ baseURL: app.url, storageState: sessions[0] });
  await otherTab.goto(`${project}/members`);
  await otherTab.getByRole("button", { name: "Make Grace Hopper the Lead" }).click();
  await otherTab.getByRole("dialog").getByRole("button", { name: "Make Lead" }).click();
  await row(otherTab, "Grace Hopper").getByText("Lead", { exact: true }).waitFor();

  await ada.getByRole("combobox", { name: "Role of Grace Hopper", exact: true }).selectOption("Sponsor");
  await ada.getByText("Only the project's Lead can change its settings, members and buckets.").waitFor();
});

test("a card shows who its task is assigned to, and the details change that", async () => {
  await addGrace();
  await addTask("Book the hall", "Grace Hopper");
  await card(ada, "Book the hall").getByRole("img", { name: "Assigned to Grace Hopper" }).waitFor();

  await card(ada, "Book the hall").click();
  await details(ada).getByRole("combobox", { name: "Assign to", exact: true }).selectOption("Ada Lovelace");
  await details(ada).getByRole("button", { name: "Take Ada Lovelace off this task" }).waitFor();
  // Everyone is on it, so there is nobody left to choose.
  expect(await details(ada).getByRole("combobox", { name: "Assign to", exact: true }).count()).toBe(0);
  await details(ada).getByRole("button", { name: "Take Grace Hopper off this task" }).click();
  await details(ada).getByRole("button", { name: "Take Grace Hopper off this task" }).waitFor({ state: "detached" });
  await details(ada).getByRole("button", { name: "Close" }).click();
  await card(ada, "Book the hall").getByRole("img", { name: "Assigned to Ada Lovelace" }).waitFor();
});

test("a Member takes a free task, and only then can change it", async () => {
  await addGrace();
  await addTask("Book the hall");
  await grace.goto(`${project}/board`);
  expect(await card(grace, "Book the hall").getAttribute("draggable")).toBe("false");
  await card(grace, "Book the hall").click();
  await details(grace).getByText("Not Started").waitFor();
  // Any member can add a subtask.
  expect(await details(grace).getByRole("textbox").count()).toBe(1);
  await details(grace).getByRole("textbox", { name: "New subtask" }).waitFor();
  expect(await details(grace).getByRole("combobox").count()).toBe(1);
  await details(grace).getByRole("combobox", { name: "Assign the new subtask to" }).waitFor();

  await details(grace).getByRole("button", { name: "Take this task" }).click();
  await details(grace).getByRole("combobox", { name: "Status", exact: true }).selectOption("On Going");
  await details(grace).getByRole("button", { name: "Close" }).click();
  await grace.getByRole("region", { name: "On Going" }).getByRole("link", { name: "Book the hall" }).waitFor();
  expect(await card(grace, "Book the hall").getAttribute("draggable")).toBe("true");
});

test("taking a task that someone else just took says who has it", async () => {
  await addGrace();
  await addTask("Book the hall");
  await grace.goto(`${project}/board`);
  await card(grace, "Book the hall").click();
  await card(ada, "Book the hall").click();
  await details(ada).getByRole("button", { name: "Take this task" }).click();
  await details(ada).getByRole("button", { name: "Take Ada Lovelace off this task" }).waitFor();

  await details(grace).getByRole("button", { name: "Take this task" }).click();
  await details(grace).getByText("This task is already taken by Ada Lovelace.").waitFor();
});

test("the Sponsor sees the project and is offered no change", async () => {
  await addGrace("Sponsor");
  await addTask("Book the hall");
  await grace.goto(`${project}/board`);
  await card(grace, "Book the hall").click();
  await details(grace).getByText("Nobody yet").waitFor();
  expect(await details(grace).getByRole("button").allTextContents()).toEqual([""]);
  await details(grace).getByRole("button", { name: "Close" }).click();
  expect(await grace.getByRole("button", { name: "Add task" }).count()).toBe(0);
  await grace.getByRole("link", { name: "Members" }).click();
  await row(grace, "Ada Lovelace").waitFor();
  expect(await grace.getByRole("main").getByRole("button").count()).toBe(0);
});

test("a card with many people shows the first ones and says how many more there are", async () => {
  await addTask("Book the hall");
  const task = new URL((await card(ada, "Book the hall").getAttribute("href"))!, app.url).searchParams.get("task");
  const projectId = project.split("/").at(-1);
  await query(
    database.url,
    `with people as (
       insert into dandori.people (id, github_login, name)
       select gen_random_uuid(), name, name from unnest('{Ann,Ben,Cid,Dot,Eve}'::text[]) as name returning id
     ), members as (
       insert into dandori.memberships (project_id, person_id, role) select '${projectId}', id, 'Member' from people returning person_id
     )
     insert into dandori.task_assignees (task_id, project_id, person_id) select '${task}', '${projectId}', person_id from members`,
  );
  await ada.reload();
  const people = card(ada, "Book the hall").getByRole("img", { name: "Assigned to Ann, Ben, Cid, Dot, Eve" });
  expect(await people.textContent()).toBe("ABC+2");
});

test.each(["light", "dark"] as const)("replacing the accent leaves none of the old %s one on the members page", async (colorScheme) => {
  await ada.emulateMedia({ colorScheme });
  await ada.goto(`${project}/members`);
  await expectAccentToBeReplaceable(ada);
});
