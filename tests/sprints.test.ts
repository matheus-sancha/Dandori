import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* Sprints in Settings, on the Board and in a task, in a project that starts far enough ahead to know its dates. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let sessions: Awaited<ReturnType<typeof signIn>>[];
/** Ada leads the project, and Grace is a Member. */
let ada: Page;
let grace: Page;
let project: string;
let settings: string;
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

/** Booking the hall takes 3 days from June 1, and printing the posters 9. */
beforeEach(async () => {
  [ada, grace] = (await Promise.all(sessions.map((storageState) => chrome.newPage({ baseURL: app.url, storageState })))) as [Page, Page];
  [{ id: project }] = (await run("insert into dandori.projects (name, start_date) values ('Spring fair', '2098-06-01') returning id")) as [{ id: string }];
  await run(
    `insert into dandori.memberships (project_id, person_id, role)
     select $1, id, case github_login when 'ada-l' then 'Lead' else 'Member' end from dandori.people`,
    [project],
  );
  await run("insert into dandori.tasks (project_id, title, duration) values ($1, 'Book the hall', 3), ($1, 'Print the posters', 9)", [project]);
  settings = `/projects/${project}/settings`;
  board = `/projects/${project}/board?group=sprint`;
  return () => Promise.all([ada, grace].map((page) => page.context().close()));
});

const run = (text: string, values: unknown[] = []) => query(database.url, text, values);
/** Two sprints of a week, from June 8. */
const planSprints = () =>
  run(
    `insert into dandori.sprints (project_id, name, starts_on, ends_on)
     values ($1, 'Sprint 2', '2098-06-15', '2098-06-21'), ($1, 'Sprint 1', '2098-06-08', '2098-06-14')`,
    [project],
  );

const sprints = (page: Page) => page.getByRole("region", { name: "Sprints" });
const listed = (page: Page) => sprints(page).getByRole("listitem");
const newSprint = () => ada.getByRole("form", { name: "Add a sprint" });
const edited = (name: string) => ada.getByRole("form", { name: `Change the sprint ${name}` });
const column = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const columnNames = (page: Page) => page.locator("section > header > h2").allTextContents();
const cardIn = (page: Page, name: string, title: string) => column(page, name).getByRole("link", { name: title });
const details = (page: Page) => page.getByRole("dialog");
const sprintOf = (page: Page) => details(page).getByRole("combobox", { name: "Sprint" });

/** Does something that sends a change to the server, and waits until it is there. */
async function saved(page: Page, doIt: () => Promise<unknown>) {
  const answer = page.waitForResponse((response) => response.request().method() === "POST");
  await doIt();
  await (await answer).finished();
}

async function fillSprint(name: string, start: string, end: string) {
  await newSprint().getByLabel("New sprint").fill(name);
  await newSprint().getByLabel("Starts").fill(start);
  await newSprint().getByLabel("Ends").fill(end);
  await newSprint().getByRole("button", { name: "Add sprint" }).click();
}

test("the Lead adds sprints in Settings, and reads why one can't be there", async () => {
  await ada.goto(settings);
  await fillSprint("Sprint 2", "2098-06-15", "2098-06-28");
  await expect.poll(() => listed(ada).allInnerTexts()).toEqual(["Sprint 2\n15/06/98 to 28/06/98"]);
  await expect.poll(() => newSprint().getByLabel("New sprint").inputValue()).toBe("");

  await fillSprint("Sprint 1", "2098-06-14", "2098-06-01");
  await newSprint().getByText("A sprint can't end before it starts.").waitFor();
  // What was typed stays, to correct it.
  await newSprint().getByLabel("Starts").fill("2098-06-01");
  await newSprint().getByLabel("Ends").fill("2098-06-15");
  await newSprint().getByRole("button", { name: "Add sprint" }).click();
  await newSprint().getByText('Sprints can\'t overlap, and "Sprint 2" is from 15/06/98 to 28/06/98.').waitFor();
  await newSprint().getByLabel("Ends").fill("2098-06-14");
  await newSprint().getByRole("button", { name: "Add sprint" }).click();
  await expect.poll(() => listed(ada).allInnerTexts()).toEqual(["Sprint 1\n01/06/98 to 14/06/98", "Sprint 2\n15/06/98 to 28/06/98"]);
});

test("the Lead changes a sprint, which moves its tasks, and is asked before removing one", async () => {
  await planSprints();
  await run("update dandori.tasks set sprint_id = (select id from dandori.sprints where project_id = $1 and name = 'Sprint 1') where project_id = $1", [project]);
  await grace.goto(board);
  await cardIn(grace, "Sprint 1", "Book the hall").getByText("10/06/98").waitFor();

  await ada.goto(settings);
  await ada.getByRole("button", { name: "Change the sprint Sprint 1" }).click();
  expect(await edited("Sprint 1").getByLabel("Starts").inputValue()).toBe("2098-06-08");
  await edited("Sprint 1").getByLabel("Name").fill("Prepare");
  await edited("Sprint 1").getByLabel("Starts").fill("2098-06-04");
  await edited("Sprint 1").getByRole("button", { name: "Save" }).click();
  await expect.poll(() => listed(ada).allInnerTexts()).toEqual(["Prepare\n04/06/98 to 14/06/98", "Sprint 2\n15/06/98 to 21/06/98"]);
  await grace.reload();
  await cardIn(grace, "Prepare", "Book the hall").getByText("06/06/98").waitFor();

  await ada.getByRole("button", { name: "Change the sprint Prepare" }).click();
  await ada.getByRole("button", { name: "Remove the sprint Prepare" }).click();
  await ada.getByText("Its tasks stay in the project, without a sprint").waitFor();
  await ada.getByRole("dialog", { name: "Remove the sprint Prepare" }).getByRole("button", { name: "Remove" }).click();
  await expect.poll(() => listed(ada).allInnerTexts()).toEqual(["Sprint 2\n15/06/98 to 21/06/98"]);
  await grace.reload();
  await cardIn(grace, "No sprint", "Book the hall").getByText("03/06/98").waitFor();
});

test("the Board groups by sprint, and moving a card changes its sprint and its dates", async () => {
  await planSprints();
  await ada.goto(board.replace("?group=sprint", ""));
  await ada.getByLabel("Group by").selectOption("Sprint");
  await expect.poll(() => columnNames(ada)).toEqual(["No sprint", "Sprint 1", "Sprint 2"]);
  await column(ada, "Sprint 1").getByText("08/06/98 to 14/06/98").waitFor();
  await cardIn(ada, "No sprint", "Book the hall").getByText("03/06/98").waitFor();

  await saved(ada, () => cardIn(ada, "No sprint", "Book the hall").dragTo(column(ada, "Sprint 1")));
  await cardIn(ada, "Sprint 1", "Book the hall").getByText("10/06/98").waitFor();
  // Nine days don't fit in a week.
  await saved(ada, () => cardIn(ada, "No sprint", "Print the posters").dragTo(column(ada, "Sprint 1")));
  await cardIn(ada, "Sprint 1", "Print the posters").getByText("Late, sprint ends 14/06/98").waitFor();
  await ada.reload();
  await cardIn(ada, "Sprint 1", "Book the hall").waitFor();
  await saved(ada, () => cardIn(ada, "Sprint 1", "Book the hall").dragTo(column(ada, "No sprint")));
  await ada.reload();
  await cardIn(ada, "No sprint", "Book the hall").getByText("03/06/98").waitFor();

  await column(ada, "Sprint 2").getByRole("button", { name: "Add task" }).click();
  await ada.getByLabel("Title of the new task").fill("Order the food");
  await ada.keyboard.press("Enter");
  await cardIn(ada, "Sprint 2", "Order the food").getByText("15/06/98").waitFor();
});

test("a task's details say in which sprint it is, and whoever may change the task can choose another", async () => {
  await planSprints();
  await ada.goto(board);
  await cardIn(ada, "No sprint", "Book the hall").click();
  await sprintOf(ada).waitFor();
  expect(await sprintOf(ada).locator("option").allTextContents()).toEqual(["No sprint", "Sprint 1", "Sprint 2"]);
  await saved(ada, () => sprintOf(ada).selectOption("Sprint 2"));
  await details(ada).getByText("15/06/98", { exact: true }).waitFor();

  await grace.goto(board);
  await cardIn(grace, "Sprint 2", "Book the hall").click();
  await details(grace).getByText("Sprint 2", { exact: true }).waitFor();
  expect(await sprintOf(grace).count()).toBe(0);
});

test("without sprints the Board leads the Lead to where they are added, and nobody else", async () => {
  await ada.goto(board);
  expect(await columnNames(ada)).toEqual(["No sprint"]);
  await cardIn(ada, "No sprint", "Book the hall").click();
  await details(ada).getByLabel("Status").waitFor();
  expect(await sprintOf(ada).count()).toBe(0);
  await details(ada).getByRole("button", { name: "Close" }).click();
  await ada.getByRole("link", { name: "Add a sprint" }).click();
  await sprints(ada).waitFor();

  await planSprints();
  await ada.goto(board);
  await ada.getByRole("link", { name: "Change the sprints" }).waitFor();
  await grace.goto(board);
  await column(grace, "Sprint 1").waitFor();
  expect(await grace.getByRole("link", { name: "Change the sprints" }).count()).toBe(0);
});

test("on a phone neither the sprints in Settings nor the Board with them scrolls the page sideways", async () => {
  await planSprints();
  await ada.setViewportSize(phone);
  await ada.goto(settings);
  await ada.getByRole("button", { name: "Change the sprint Sprint 1" }).click();
  await edited("Sprint 1").waitFor();
  expect(await findSidewaysScrolling(ada)).toEqual([]);
  await ada.goto(board);
  await column(ada, "Sprint 1").waitFor();
  expect(await ada.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("replacing the accent leaves none of the old one in the sprints", async () => {
  await planSprints();
  await ada.goto(settings);
  await ada.getByRole("button", { name: "Change the sprint Sprint 1" }).click();
  await edited("Sprint 1").waitFor();
  await expectAccentToBeReplaceable(ada);
  await ada.goto(board);
  await column(ada, "Sprint 1").waitFor();
  await expectAccentToBeReplaceable(ada);
});
