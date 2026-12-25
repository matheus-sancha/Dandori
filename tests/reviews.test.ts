import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let sessions: Awaited<ReturnType<typeof signIn>>[];
/** Ada leads the project and reviews its task, which Grace works on. */
let ada: Page;
let grace: Page;
/** Where the Board of the project is. */
let board: string;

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
  board = ada.url();
  await run("insert into dandori.memberships (project_id, person_id, role) select $1, id, 'Member' from dandori.people where name = 'Grace Hopper'", [
    projectId(),
  ]);
  await ada.getByRole("button", { name: "Add task" }).click();
  await ada.getByLabel("Title of the new task").fill("Book the hall");
  await ada.keyboard.press("Enter");
  await card(ada).waitFor();
  await run("insert into dandori.task_assignees (task_id, project_id, person_id) select tasks.id, $1, people.id from dandori.tasks, dandori.people where project_id = $1 and name = 'Grace Hopper'", [
    projectId(),
  ]);
  await ada.reload();
  return () => Promise.all([ada, grace].map((page) => page.context().close()));
});

const run = (text: string, values: unknown[] = []) => query(database.url, text, values);
const projectId = () => board.split("/").at(-2)!;
const card = (page: Page) => page.getByRole("link", { name: "Book the hall" });
const column = (page: Page, name: string) => page.getByRole("region", { name });
const details = (page: Page) => page.getByRole("dialog");
const status = (page: Page) => details(page).getByRole("combobox", { name: "Status", exact: true });
const button = (page: Page, name: string) => details(page).getByRole("button", { name });

/** Waits until the task has a status in the database. */
const saved = (status: string) =>
  expect.poll(async () => (await run("select status from dandori.tasks where project_id = $1", [projectId()]))[0].status).toBe(status);

async function open(page: Page) {
  await page.goto(board);
  await card(page).click();
}

async function pickAda() {
  await open(ada);
  await details(ada).getByRole("combobox", { name: "Reviewer", exact: true }).selectOption("Ada Lovelace");
  await expect.poll(async () => (await run("select reviewer_id from dandori.tasks where project_id = $1", [projectId()]))[0].reviewer_id).not.toBeNull();
}

/** Moves the task to In Review some days ago. */
async function handOver(days: number) {
  await open(grace);
  await status(grace).selectOption("On Going");
  await button(grace, "Hand over for review").click();
  await details(grace).getByText("In review since today, waiting for Ada Lovelace").waitFor();
  await saved("In Review");
  await run("update dandori.activity_entries set at = at - make_interval(days => $2) where project_id = $1", [projectId(), days]);
}

test("the Lead picks a reviewer, the assignee hands the task over, and the reviewer sends it back or approves it", async () => {
  await pickAda();
  // Grace works on it, so only Ada can review it.
  expect(await details(ada).getByRole("combobox", { name: "Reviewer", exact: true }).getByRole("option").allTextContents()).toEqual([
    "No reviewer",
    "Ada Lovelace",
  ]);
  await handOver(0);
  expect(await button(grace, "Approve").count()).toBe(0);
  expect(await details(grace).getByRole("combobox", { name: "Reviewer" }).count()).toBe(0);

  await open(ada);
  await details(ada).getByText("In review since today, waiting for you").waitFor();
  await button(ada, "Send back").click();
  await saved("On Going");
  await open(grace);
  await button(grace, "Hand over for review").click();
  await saved("In Review");
  await open(ada);
  await button(ada, "Approve").click();
  await saved("Completed");
  await button(ada, "Approve").waitFor({ state: "detached" });
  await details(ada).getByRole("link", { name: "Activity" }).click();
  for (const line of ["Ada Lovelace made Ada Lovelace the reviewer", "Ada Lovelace sent the task back", "Ada Lovelace approved the task"]) {
    await details(ada).getByText(line).waitFor();
  }
});

test("the open task offers nobody what a reviewer rules out", async () => {
  const person = "(select id from dandori.people where name = 'Grace Hopper')";
  const complete = (page: Page) => button(page, "Complete this task");
  await open(ada);
  await complete(ada).waitFor();
  await run("delete from dandori.task_assignees where project_id = $1", [projectId()]);
  await open(grace);
  await button(grace, "Take this task").waitFor();

  await run(`update dandori.tasks set reviewer_id = ${person} where project_id = $1`, [projectId()]);
  await open(grace);
  // Not the Lead, so it is read and not picked.
  await details(grace).getByRole("definition").filter({ hasText: "Grace Hopper" }).waitFor();
  expect(await button(grace, "Take this task").count()).toBe(0);
  await open(ada);
  const assignTo = details(ada).getByRole("combobox", { name: "Assign to", exact: true });
  expect(await assignTo.getByRole("option").allTextContents()).toEqual(["Assign to…", "Ada Lovelace"]);
  expect(await complete(ada).count()).toBe(0);
});

test("a card in review says how many days it has waited", async () => {
  // A task without a reviewer can be In Review too.
  await open(grace);
  await status(grace).selectOption("In Review");
  await saved("In Review");
  for (const [days, wait] of [[0, "In review since today"], [1, "In review for 1 day"], [3, "In review for 3 days"]] as const) {
    await run("update dandori.activity_entries set at = now() - make_interval(days => $2) where project_id = $1", [projectId(), days]);
    await grace.goto(board);
    await column(grace, "In Review").getByText(wait).waitFor();
  }
});

test("dragging a card follows the same rules, and says why it can't move", async () => {
  await pickAda();
  await run("insert into dandori.subtasks (task_id, project_id, title) select id, $1, 'Ask for the key' from dandori.tasks where project_id = $1", [projectId()]);
  await grace.goto(board);
  await card(grace).dragTo(column(grace, "In Review"));
  await grace.getByText('Book the hall: Complete or cancel what is still open first: "Ask for the key".').waitFor();
  await column(grace, "Not Started").getByRole("link").waitFor();

  await run("update dandori.subtasks set status = 'Completed' where project_id = $1", [projectId()]);
  await card(grace).dragTo(column(grace, "Completed"));
  await grace.getByText("Book the hall: Ada Lovelace has to approve this task first. Move it to In Review to hand it over.").waitFor();
  await card(grace).dragTo(column(grace, "In Review"));
  await column(grace, "In Review").getByRole("link").waitFor();
  await saved("In Review");
  await card(grace).dragTo(column(grace, "Completed"));
  await grace.getByText("Book the hall: Only Ada Lovelace, this task's reviewer, can approve it or send it back.").waitFor();
});

test("a reviewer who doesn't work on the task drags it to Completed only once it is handed over", async () => {
  // Now Ada works on it, and Grace reviews it without being the Lead.
  await run("update dandori.task_assignees set person_id = (select id from dandori.people where name = 'Ada Lovelace') where project_id = $1", [projectId()]);
  await run("update dandori.tasks set reviewer_id = (select id from dandori.people where name = 'Grace Hopper') where project_id = $1", [projectId()]);
  await grace.goto(board);
  expect(await card(grace).getAttribute("draggable")).toBe("false");
  await run("update dandori.tasks set status = 'In Review' where project_id = $1", [projectId()]);
  await grace.reload();
  await card(grace).dragTo(column(grace, "Completed"));
  await column(grace, "Completed").getByText("Completed tasks").waitFor();
  await saved("Completed");
});

test("on a phone a review fits the screen", async () => {
  await pickAda();
  await handOver(12);
  await ada.setViewportSize(phone);
  await open(ada);
  await details(ada).getByText("In review for 12 days, waiting for you").waitFor();
  // The Board behind it is the one thing that does.
  expect(await findSidewaysScrolling(ada)).toEqual([expect.stringContaining("board")]);
});

test.each(["light", "dark"] as const)("replacing the accent leaves none of the old %s one in a review", async (colorScheme) => {
  await pickAda();
  await handOver(2);
  await ada.emulateMedia({ colorScheme });
  await ada.goto(board);
  await column(ada, "In Review").getByText("In review for 2 days").waitFor();
  await expectAccentToBeReplaceable(ada);
  await open(ada);
  await button(ada, "Approve").waitFor();
  await expectAccentToBeReplaceable(ada);
});
