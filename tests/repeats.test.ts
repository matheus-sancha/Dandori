import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { addDays } from "../src/schedule.ts";
import { formatDay } from "../src/ui/day.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* Recurring tasks on the screens. One is made in a project that starts on June 2, 2098, a Monday, and one is due today. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let sessions: Awaited<ReturnType<typeof signIn>>[];
/** Ada leads the project, and Grace is a Member. */
let ada: Page;
let grace: Page;
let project: string;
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

/** Booking the hall leads to printing the posters, and nothing is linked to the review. */
beforeEach(async () => {
  const viewport = { width: 1280, height: 900 };
  [ada, grace] = (await Promise.all(sessions.map((storageState) => chrome.newPage({ baseURL: app.url, storageState, viewport })))) as [Page, Page];
  await run("truncate dandori.projects cascade");
  [{ id: project }] = (await run("insert into dandori.projects (name, start_date) values ('Spring fair', '2098-06-02') returning id")) as [{ id: string }];
  await run(
    `insert into dandori.memberships (project_id, person_id, role)
     select $1, id, case github_login when 'ada-l' then 'Lead' else 'Member' end from dandori.people`,
    [project],
  );
  await run("insert into dandori.tasks (project_id, title, duration) values ($1, 'Book the hall', 3), ($1, 'Print the posters', 2), ($1, 'Review the budget', 1)", [project]);
  await run(
    `insert into dandori.dependencies (project_id, predecessor_id, successor_id, type)
     select $1, first.id, second.id, 'Finish to Start' from dandori.tasks as first, dandori.tasks as second
     where first.title = 'Book the hall' and second.title = 'Print the posters'`,
    [project],
  );
  board = `/projects/${project}/board`;
  return () => Promise.all([ada, grace].map((page) => page.context().close()));
});

const run = (text: string, values: unknown[] = []) => query(database.url, text, values);
const today = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

/** A task of Ada's that repeats every 3 days, was done the last time, and should have come back 2 days ago. */
const addChore = () =>
  run(
    `with recurrence as (
       insert into dandori.recurrences (project_id, every, unit, weekdays, starts_on, next_on, created_by)
       select $1, 3, 'day', '{}', $2, $3, id from dandori.people where github_login = 'ada-l' returning id, created_by),
     chore as (
       insert into dandori.tasks (project_id, title, status, actual_start, actual_finish, recurrence_id, repeats_on)
       select $1, 'Water the plants', 'Completed', $2, $2, id, $2 from recurrence returning id)
     insert into dandori.task_assignees (task_id, project_id, person_id) select chore.id, $1, created_by from chore, recurrence`,
    [project, addDays(today, -5), addDays(today, -2)],
  );

const card = (page: Page, title: string) => page.getByRole("link", { name: title });
const details = (page: Page) => page.getByRole("dialog").first();
const repeats = (page: Page) => details(page).getByRole("region", { name: "Repeats" });
const form = (page: Page) => page.getByRole("form", { name: "How often it repeats" });

/** Opens the review on the Board, and the form for how often it repeats. */
async function openForm(page: Page) {
  await page.goto(board);
  await card(page, "Review the budget").click();
  await repeats(page).getByRole("button", { name: "Make it repeat" }).click();
}

test("a task is made to repeat in its details, where the first dates are shown before it is saved", async () => {
  await openForm(ada);
  // It starts with the day that the task is planned for.
  expect(await form(ada).getByLabel("From").inputValue()).toBe("2098-06-02");
  await form(ada).getByText("Comes on 02/06/98, 09/06/98, 16/06/98 and so on.").waitFor();
  await form(ada).getByLabel("Every").fill("2");
  await form(ada).getByRole("button", { name: "Thursday" }).click();
  await form(ada).getByText("Comes on 02/06/98, 05/06/98, 16/06/98 and so on.").waitFor();
  await form(ada).getByLabel("Until").fill("2098-06-01");
  await form(ada).getByText("No dates are left before that last day.").waitFor();
  await form(ada).getByRole("button", { name: "Save" }).click();
  await form(ada).getByText("It would end before the first date it repeats on. Pick a later last day.").waitFor();
  await form(ada).getByLabel("Until").fill("2098-06-30");
  await form(ada).getByRole("button", { name: "Save" }).click();

  await repeats(ada).getByText("Every 2 weeks on Monday and Thursday until 30/06/98. This one is for 02/06/98.").waitFor();
  await repeats(ada).getByText("The next one comes on 05/06/98, once this one is completed or cancelled.").waitFor();
  // What only fits the plan is gone.
  for (const label of ["Earliest start", "Deadline"]) expect(await details(ada).getByLabel(label).count()).toBe(0);
  expect(await details(ada).getByRole("region", { name: "Waits on" }).count()).toBe(0);
  await details(ada).getByRole("button", { name: "Close" }).click();
  await card(ada, "Review the budget").getByRole("img", { name: "Repeats every 2 weeks on Monday and Thursday until 30/06/98" }).waitFor();
  expect(await card(ada, "Review the budget").getByText("Unplaced").count()).toBe(0);

  // Nor can another task be linked to it, or a linked one repeat.
  await card(ada, "Book the hall").click();
  await details(ada).getByRole("region", { name: "Leads to" }).getByText("Print the posters").waitFor();
  expect(await details(ada).getByLabel("Add a task it waits on").count()).toBe(0);
  expect(await repeats(ada).count()).toBe(0);
});

test("every few days or months has no weekdays, and shows its dates too", async () => {
  await openForm(ada);
  await form(ada).getByLabel("Unit").selectOption("days");
  await form(ada).getByText("Comes on 02/06/98, 03/06/98, 04/06/98 and so on.").waitFor();
  expect(await form(ada).getByRole("button", { name: "Monday" }).count()).toBe(0);
  await form(ada).getByLabel("Unit").selectOption("months");
  await form(ada).getByLabel("From").fill("2098-08-31");
  await form(ada).getByText("Comes on 31/08/98, 30/09/98, 31/10/98 and so on.").waitFor();
  await form(ada).getByRole("button", { name: "Save" }).click();
  await repeats(ada).getByText("Every month on day 31. This one is for 31/08/98.").waitFor();
});

test("whoever made it repeat changes and stops it, and others read how often it comes", async () => {
  await openForm(grace);
  await form(grace).getByRole("button", { name: "Save" }).click();
  await repeats(grace).getByRole("button", { name: "Change" }).click();
  await form(grace).getByLabel("Unit").selectOption("days");
  await form(grace).getByRole("button", { name: "Save" }).click();
  await repeats(grace).getByText("Every day. ").waitFor();

  await repeats(grace).getByRole("button", { name: "Stop" }).click();
  const question = grace.getByRole("dialog", { name: "Stop “Review the budget” from repeating" });
  await question.getByText("No more repeats come. Those that are there stay.").waitFor();
  await question.getByRole("button", { name: "Stop" }).click();
  await repeats(grace).getByText("No more repeats come.", { exact: true }).waitFor();
  await repeats(grace).getByRole("button", { name: "Repeat it again" }).waitFor();

  await run("update dandori.recurrences set created_by = (select id from dandori.people where github_login = 'ada-l'), next_on = '2098-06-03'");
  await grace.reload();
  await repeats(grace).getByText("Every day. ").waitFor();
  expect(await repeats(grace).getByRole("button").count()).toBe(0);
});

test("a repeat that nobody opened yet is on every screen from its date on", async () => {
  await addChore();
  const due = formatDay(addDays(today, -2));
  await ada.goto("/brief");
  await ada.getByRole("region", { name: "Up next" }).getByRole("link", { name: "Water the plants" }).getByText(due).waitFor();

  await ada.goto(board);
  await ada.getByRole("region", { name: "Not Started" }).getByRole("link", { name: "Water the plants" }).getByText(`Late, due ${due}`).waitFor();
  await card(ada, "Water the plants").first().click();
  await repeats(ada).getByText(`Every 3 days. This one is for ${due}.`).waitFor();
  await details(ada).getByRole("link", { name: "Activity" }).click();
  await details(ada).getByText(`made it come back on ${due}`).waitFor();

  await ada.goto(`/projects/${project}/grid`);
  await expect.poll(() => ada.getByRole("row", { name: "Water the plants" }).count()).toBe(2);
  await ada.getByRole("row", { name: "Water the plants" }).getByRole("img", { name: "Repeats every 3 days" }).first().waitFor();

  await ada.goto(`/projects/${project}/gantt?zoom=month`);
  await ada.getByRole("img", { name: `${due}, Not Started, late, due ${due}, repeats every 3 days`, exact: true }).waitFor();
  // Three tasks are in the plan, and each has a dot at both ends of its bar.
  expect(await ada.getByTitle(/^Drag to a task that/).count()).toBe(6);
});

test("the Overview counts no repeats, and shows a late one under Needs attention", async () => {
  await addChore();
  await ada.goto(`/projects/${project}`);
  const attention = ada.getByRole("region", { name: "Needs attention" });
  await attention.getByRole("link", { name: "Water the plants" }).getByText(`Late, due ${formatDay(addDays(today, -2))}`).waitFor();
  await ada.getByRole("region", { name: "Progress", exact: true }).getByText("0 of 3 tasks completed").waitFor();
  await ada.getByRole("heading", { name: "The project finishes on 06/06/98" }).waitFor();
  expect(await ada.getByRole("region", { name: "Unplaced" }).getByRole("link", { name: "Water the plants" }).count()).toBe(0);
});

test("on a phone the form doesn't scroll the page sideways, and replacing the accent leaves none of the old one", async () => {
  await ada.setViewportSize(phone);
  await openForm(ada);
  await form(ada).waitFor();
  expect(await details(ada).evaluate((panel) => panel.scrollWidth <= panel.clientWidth)).toBe(true);
  expect(await ada.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expectAccentToBeReplaceable(ada);
  await form(ada).getByRole("button", { name: "Save" }).click();
  await repeats(ada).getByRole("button", { name: "Stop" }).waitFor();
  await ada.goto(`/projects/${project}`);
  await ada.getByRole("region", { name: "Goals" }).waitFor();
  expect(await findSidewaysScrolling(ada)).toEqual([]);
});
