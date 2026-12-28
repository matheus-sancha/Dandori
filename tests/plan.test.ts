import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* Links between tasks and the dates that follow from them, in a project that starts far enough ahead to know its dates. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let sessions: Awaited<ReturnType<typeof signIn>>[];
/** Ada leads the project. Grace holds the posters. */
let ada: Page;
let grace: Page;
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
  const [{ id }] = await run("insert into dandori.projects (name, start_date) values ('Spring fair', '2098-06-01') returning id");
  await run(
    `insert into dandori.memberships (project_id, person_id, role)
     select $1, id, case github_login when 'ada-l' then 'Lead' else 'Member' end from dandori.people`,
    [id],
  );
  await run(
    `insert into dandori.tasks (project_id, title, duration)
     values ($1, 'Book the hall', 3), ($1, 'Print the posters', 2), ($1, 'Open the fair', 1)`,
    [id],
  );
  await run(
    `insert into dandori.task_assignees (task_id, project_id, person_id)
     select tasks.id, $1, people.id from dandori.tasks, dandori.people
     where project_id = $1 and title = 'Print the posters' and github_login = 'grace-h'`,
    [id],
  );
  board = `/projects/${id}/board`;
  await ada.goto(board);
  return () => Promise.all([ada, grace].map((page) => page.context().close()));
});

const run = (text: string, values: unknown[] = []) => query(database.url, text, values);
const card = (page: Page, title: string) => page.getByRole("link", { name: title });
const details = (page: Page, title = "") => page.getByRole("dialog", { name: title });
const waitsOn = (page: Page) => details(page).getByRole("region", { name: "Waits on" });
const leadsTo = (page: Page) => details(page).getByRole("region", { name: "Leads to" });
const fact = (page: Page, name: string) => details(page).locator("dl > div").filter({ hasText: name }).locator("dd");
const close = (page: Page) => details(page).getByRole("button", { name: "Close" }).click();

async function fill(page: Page, label: string, value: string) {
  await details(page).getByLabel(label, { exact: true }).fill(value);
  await page.keyboard.press("Enter");
}

/** Opens a task and makes it wait on another. */
async function link(successor: string, predecessor: string) {
  await card(ada, successor).click();
  await waitsOn(ada).getByLabel("Add a task it waits on").selectOption(predecessor);
  await waitsOn(ada).getByRole("link", { name: predecessor }).waitFor();
}

test("linking a task to another plans it after that one, and it moves along", async () => {
  await card(ada, "Print the posters Unplaced 2 days Planned finish 02/06/98").waitFor();
  await link("Print the posters", "Book the hall");
  await expect.poll(() => fact(ada, "Starts").textContent()).toBe("04/06/98");
  expect(await fact(ada, "Due").textContent()).toBe("05/06/98");
  expect(await details(ada).getByText("Unplaced").count()).toBe(0);

  await waitsOn(ada).getByRole("button", { name: "Change the link with Book the hall" }).click();
  await waitsOn(ada).getByLabel("Delay in days").fill("");
  await waitsOn(ada).getByRole("button", { name: "Save" }).click();
  await waitsOn(ada).getByText("The delay has to be a whole number of days, such as 2, 0 or -1.").waitFor();
  await waitsOn(ada).getByLabel("Delay in days").fill("1");
  await waitsOn(ada).getByLabel("Type").selectOption("Start to Start");
  await waitsOn(ada).getByRole("button", { name: "Save" }).click();
  await waitsOn(ada).getByText("Start to Start, 1 day later").waitFor();
  expect(await fact(ada, "Starts").textContent()).toBe("02/06/98");
  await close(ada);

  // The first task slips, and the second one with it.
  await card(ada, "Book the hall").click();
  await fill(ada, "Earliest start", "2098-06-10");
  await expect.poll(() => fact(ada, "Due").textContent()).toBe("12/06/98");
  await close(ada);
  await card(ada, "Print the posters 2 days Planned finish 12/06/98").waitFor();

  await card(ada, "Book the hall").click();
  await leadsTo(ada).getByRole("button", { name: "Remove the link with Print the posters" }).click();
  await leadsTo(ada).getByText("Nothing").waitFor();
  await close(ada);
  await card(ada, "Print the posters Unplaced 2 days Planned finish 02/06/98").waitFor();
});

test("a card shows the task's deadline when it has one, in red once the plan misses it", async () => {
  const dateOf = (title: string) => card(ada, title).locator("[data-means]");
  await run("update dandori.tasks set deadline = '2098-06-05' where title = 'Book the hall'");
  await ada.reload();
  await card(ada, "Book the hall Unplaced 3 days Deadline 05/06/98").waitFor();
  await card(ada, "Print the posters Unplaced 2 days Planned finish 02/06/98").waitFor();
  expect(await dateOf("Book the hall").getAttribute("data-late")).toBe("false");
  const [deadline, planned] = await Promise.all(["Book the hall", "Print the posters"].map((title) => dateOf(title).evaluate((date) => getComputedStyle(date).color)));
  expect(deadline).not.toBe(planned);

  await card(ada, "Book the hall").click();
  await fill(ada, "Duration in days", "6");
  await expect.poll(() => fact(ada, "Due").textContent()).toBe("06/06/98");
  await close(ada);
  await card(ada, "Book the hall Late, deadline 05/06/98 6 days Deadline 05/06/98").waitFor();
  expect(await dateOf("Book the hall").getAttribute("data-late")).toBe("true");

  await card(ada, "Book the hall").click();
  await fill(ada, "Deadline", "");
  await close(ada);
  await card(ada, "Book the hall Unplaced 6 days Planned finish 06/06/98").waitFor();
});

test("a task that is only late for its sprint doesn't have its deadline in red", async () => {
  await run(
    `with sprint as (
       insert into dandori.sprints (project_id, name, starts_on, ends_on)
       select id, 'Sprint 1', '2098-06-01', '2098-06-02' from dandori.projects where id = $1 returning id)
     update dandori.tasks set deadline = '2098-06-05', sprint_id = (select id from sprint) where project_id = $1 and title = 'Book the hall'`,
    [board.split("/")[2]],
  );
  await ada.reload();
  await card(ada, "Book the hall Late, sprint ends 02/06/98 3 days Deadline 05/06/98").waitFor();
  expect(await card(ada, "Book the hall").locator("[data-means]").getAttribute("data-late")).toBe("false");
});

test("a link that closes a loop is refused with the reason, and a linked task opens from the other one", async () => {
  await link("Print the posters", "Book the hall");
  await leadsTo(ada).getByLabel("Add a task that waits on it").selectOption("Open the fair");
  await leadsTo(ada).getByRole("link", { name: "Open the fair" }).click();
  await details(ada, "Open the fair").waitFor();
  await expect.poll(() => fact(ada, "Starts").textContent()).toBe("06/06/98");
  await leadsTo(ada).getByLabel("Add a task that waits on it").selectOption("Book the hall");
  await leadsTo(ada).getByText('That would close a loop, because "Open the fair" already waits on "Book the hall" through other tasks.').waitFor();
  await leadsTo(ada).getByRole("button", { name: "Dismiss this message" }).click();
  await leadsTo(ada).getByRole("alert").waitFor({ state: "detached" });

  await ada.goBack();
  await details(ada, "Print the posters").waitFor();
});

test("whoever holds a task sets its earliest start, and only sees its links", async () => {
  await link("Print the posters", "Book the hall");
  await grace.goto(board);
  await card(grace, "Print the posters").click();
  await waitsOn(grace).getByText("Finish to Start").waitFor();
  expect(await waitsOn(grace).locator("button, select").count()).toBe(0);
  await fill(grace, "Earliest start", "2098-06-20");
  await expect.poll(() => fact(grace, "Starts").textContent()).toBe("20/06/98");
  await details(grace).getByLabel("Status").selectOption("On Going");
  await fact(grace, "Started").waitFor();
  expect(await details(grace).getByLabel("Started", { exact: true }).count()).toBe(0);
  await close(grace);

  await card(grace, "Open the fair").click();
  await fact(grace, "Starts").waitFor();
  expect(await details(grace).getByLabel("Earliest start").count()).toBe(0);
  expect(await waitsOn(grace).count()).toBe(0);
});

test("the Lead corrects the days a task started and finished", async () => {
  await card(ada, "Book the hall").click();
  await details(ada).getByLabel("Status").selectOption("Completed");
  await details(ada).getByLabel("Finished").waitFor();
  await fill(ada, "Started", "2026-03-02");
  await fill(ada, "Finished", "2026-03-01");
  await details(ada).getByText("A task can't finish before it started.").waitFor();
  await fill(ada, "Finished", "2026-03-04");
  await close(ada);
  await ada.getByText("Completed tasks").click();
  await card(ada, "Book the hall Unplaced 3 days Finished 04/03/26").waitFor();
});

test("a task moved back to Not Started says when it starts, not when it once did", async () => {
  await card(ada, "Book the hall").click();
  await details(ada).getByLabel("Status").first().selectOption("On Going");
  await expect.poll(() => details(ada).getByLabel("Started", { exact: true }).inputValue()).not.toBe("");
  await details(ada).getByLabel("Status").first().selectOption("Not Started");
  await expect.poll(() => fact(ada, "Starts").textContent()).toBe("01/06/98");
  expect(await fact(ada, "Started").count()).toBe(0);
});

test("an open subtask that is due outside its task's dates says so", async () => {
  await run(
    `insert into dandori.subtasks (task_id, project_id, title, due_date)
     select id, project_id, 'Pay the deposit', '2098-06-04' from dandori.tasks where title = 'Book the hall' and project_id = $1`,
    [board.split("/")[2]],
  );
  await ada.reload();
  await card(ada, "Book the hall").click();
  const warning = details(ada).getByText("Outside the task’s dates");
  await warning.waitFor();
  await fill(ada, "Duration in days", "4");
  await warning.waitFor({ state: "detached" });

  await fill(ada, "Duration in days", "3");
  await warning.waitFor();
  await details(ada).getByRole("button", { name: "Complete Pay the deposit" }).click();
  await warning.waitFor({ state: "detached" });
});

test("on a phone the links fit, and nothing keeps an old accent", async () => {
  await link("Print the posters", "Book the hall");
  await ada.setViewportSize(phone);
  await waitsOn(ada).getByRole("button", { name: "Change the link with Book the hall" }).click();
  await waitsOn(ada).getByLabel("Delay in days").waitFor();
  expect((await findSidewaysScrolling(ada)).filter((element) => !element.includes("board"))).toEqual([]);
  await expectAccentToBeReplaceable(ada);
});
