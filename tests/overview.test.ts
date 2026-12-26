import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* The Overview, of a project that starts far enough ahead to know its dates. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let sessions: Awaited<ReturnType<typeof signIn>>[];
/** Ada leads the project, and Grace is a Member. */
let ada: Page;
let grace: Page;
let project: string;
let screen: string;

beforeAll(async () => {
  database = await createDatabase();
  await migrate(database.url);
  app = await startApp({ ...inject("appSettings"), DATABASE_URL: database.url, ALLOWED_GITHUB_ACCOUNTS: "ada-l,grace-h" });
  chrome = await launchChrome();
  sessions = [await signIn(chrome, app.url, "ada-l"), await signIn(chrome, app.url, "grace-h")];
  await run(
    `insert into dandori.people (id, kind, name, icon, owner_id, token_hash)
     select gen_random_uuid(), 'agent', 'Scout', 'Researcher', id, 'not a real one' from dandori.people where github_login = 'ada-l'`,
  );
}, 30_000);

afterAll(async () => {
  await chrome.close();
  app.stop();
  await database.drop();
});

beforeEach(async () => {
  const viewport = { width: 1280, height: 900 };
  [ada, grace] = (await Promise.all(sessions.map((storageState) => chrome.newPage({ baseURL: app.url, storageState, viewport })))) as [Page, Page];
  [{ id: project }] = (await run("insert into dandori.projects (name, start_date) values ('Spring fair', '2098-06-01') returning id")) as [{ id: string }];
  await run(
    `insert into dandori.memberships (project_id, person_id, role)
     select $1, id, case name when 'Ada Lovelace' then 'Lead' else 'Member' end from dandori.people`,
    [project],
  );
  screen = `/projects/${project}`;
  return () => Promise.all([ada, grace].map((page) => page.context().close()));
});

const run = (text: string, values: unknown[] = []) => query(database.url, text, values);

type Seed = { days: number; status?: string; progress?: number; holder?: string; reviewer?: string; deadline?: string; after?: string };

async function addTask(title: string, { days, status = "Not Started", progress = 0, holder, reviewer, deadline, after }: Seed) {
  await run(
    `insert into dandori.tasks (project_id, title, duration, status, progress, deadline, reviewer_id, actual_start, actual_finish, created_at)
     values ($1, $2, $3, $4, $5, $6, (select id from dandori.people where name = $7),
       case when $4 in ('On Going', 'In Review', 'Completed') then date '2098-06-01' end,
       case when $4 = 'Completed' then date '2098-06-03' end,
       timestamptz '2026-03-02T12:00:00Z' + (select count(*) from dandori.tasks where project_id = $1) * interval '1 minute')`,
    [project, title, days, status, progress, deadline, reviewer],
  );
  await run(
    `insert into dandori.task_assignees (task_id, project_id, person_id)
     select tasks.id, project_id, people.id from dandori.tasks, dandori.people where project_id = $1 and title = $2 and people.name = $3`,
    [project, title, holder],
  );
  await run(
    `insert into dandori.dependencies (project_id, predecessor_id, successor_id, type)
     select $1, first.id, second.id, 'Finish to Start' from dandori.tasks as first, dandori.tasks as second
     where first.project_id = $1 and second.project_id = $1 and first.title = $3 and second.title = $2`,
    [project, title, after],
  );
}

const addEntry = (title: string, author: string, daysAgo: number, action: string, { changes = {}, note, app }: { changes?: object; note?: string; app?: string } = {}) =>
  run(
    `insert into dandori.activity_entries (project_id, task_id, author_id, at, action, changes, note, is_blocked, app)
     select project_id, tasks.id, people.id, now() - make_interval(days => $4), $5, $6, $7::text, $7::text is not null, $8
     from dandori.tasks, dandori.people where project_id = $1 and title = $2 and people.name = $3`,
    [project, title, author, daysAgo, action, changes, note, app],
  );

/** A copy of the plan in which each of these finished on that day. */
async function addBaseline(name: string, finishes: Record<string, string>) {
  await run("insert into dandori.baselines (project_id, name, taken_on) values ($1, $2, '2098-05-01')", [project, name]);
  for (const [title, finish] of Object.entries(finishes)) {
    await run(
      `insert into dandori.baseline_tasks (baseline_id, project_id, task_id, planned_start, planned_finish, duration)
       select baselines.id, tasks.project_id, tasks.id, $4, $4, duration from dandori.baselines, dandori.tasks
       where baselines.project_id = $1 and tasks.project_id = $1 and baselines.name = $2 and title = $3`,
      [project, name, title, finish],
    );
  }
}

/**
 * The hall was June 1 to 3, the posters are June 4 to 8, and with them the doors open on June 8, a day after the deadline.
 * Nothing links the food and the cleaning.
 */
async function planFair() {
  await addTask("Book the hall", { days: 3, status: "Completed", progress: 100, holder: "Ada Lovelace" });
  await addTask("Print the posters", { days: 5, holder: "Grace Hopper", after: "Book the hall" });
  await addTask("Doors open", { days: 0, deadline: "2098-06-07", after: "Print the posters" });
  await addTask("Order the food", { days: 1, holder: "Scout" });
  await addTask("Plan the cleaning", { days: 1, status: "In Review", progress: 50, holder: "Grace Hopper", reviewer: "Ada Lovelace" });
  await addTask("Hire a clown", { days: 9, status: "Cancelled" });
  await addEntry("Order the food", "Ada Lovelace", 30, "added the task", { app: "Claude" });
  await addEntry("Print the posters", "Grace Hopper", 10, "posted a note", { note: "The printer wants the final date." });
  await addEntry("Plan the cleaning", "Grace Hopper", 3, "handed the task over for review", {
    changes: { status: { from: "On Going", to: "In Review" } },
  });
  await run(
    "insert into dandori.goals (project_id, milestone_id, statement) select $1, id, 'Raise enough for the playground' from dandori.tasks where project_id = $1 and title = 'Doors open'",
    [project],
  );
  await addBaseline("Kickoff", { "Print the posters": "2098-06-06", "Doors open": "2098-06-06" });
  await addBaseline("Second plan", { "Print the posters": "2098-06-10", "Doors open": "2098-06-10" });
}

const finding = (page: Page) => page.locator("header h2");
const card = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const rows = (page: Page, name: string) => card(page, name).getByRole("listitem").allInnerTexts();
const details = (page: Page, title: string) => page.getByRole("dialog", { name: title });
const strip = (page: Page) => page.getByRole("list", { name: "Milestones over time" });
const tidy = (text: string) => text.replace(/\s+/g, " ").trim();

test("a project opens on its Overview, which says when it finishes, how far it is and what needs attention", async () => {
  await planFair();
  await ada.goto("/projects");
  await ada.locator(`a[href="${screen}"]`).click();
  await finding(ada).waitFor();
  expect(await finding(ada).textContent()).toBe("Doors open is planned for 08/06/98, 2 days late against Kickoff");
  // The hall counts for 3 days of 10 and the cleaning for half a day.
  expect(tidy(await card(ada, "Progress").innerText())).toBe("35% done 1 of 4 tasks completed 4 need attention");
  expect((await rows(ada, "Needs attention")).map(tidy)).toEqual([
    "Print the posters Blocked The printer wants the final date. 08/06/98 G",
    "Order the food Needs reviewer 01/06/98",
    "Plan the cleaning In review for 3 days Waiting for Ada Lovelace 01/06/98 G",
    "Doors open Late, deadline 07/06/98 08/06/98",
  ]);
  expect((await rows(ada, "Unplaced")).map(tidy)).toEqual([
    expect.stringContaining("Order the food Added by Ada Lovelace via Claude on 02/03/26"),
    expect.stringContaining("Plan the cleaning Added on 02/03/26"),
  ]);
  const team = (name: string) => card(ada, "People and agents").getByRole("group", { name }).innerText();
  expect(tidy(await team("People"))).toBe("People 38% 1 of 3 completed");
  expect(tidy(await team("Agents"))).toBe("Agents 0% 0 of 1 completed");
  // What is older than a week isn't here.
  expect((await rows(ada, "This week")).map(tidy)).toEqual([expect.stringContaining("Grace Hopper handed the task over for review Plan the cleaning")]);
});

test("another baseline changes what the page compares with, and not the one that the project picked", async () => {
  await planFair();
  await ada.goto(screen);
  const goal = card(ada, "Goals").getByRole("listitem").filter({ hasText: "Raise enough" });
  expect(tidy(await goal.innerText())).toBe(
    "Raise enough for the playground Doors open, misses its deadline, 07/06/98 37% 08/06/98 2 days later",
  );
  await strip(ada).getByRole("img", { name: "Doors open in Kickoff: 06/06/98" }).waitFor();
  await strip(ada).getByText("Today").waitFor();

  await ada.getByLabel("Compared with").selectOption("Second plan");
  await expect.poll(() => finding(ada).textContent()).toBe("Doors open is planned for 08/06/98, 2 days early against Second plan");
  await goal.getByText("2 days earlier").waitFor();
  await strip(ada).getByRole("img", { name: "Doors open in Second plan: 10/06/98" }).waitFor();
  await ada.reload();
  expect(await finding(ada).textContent()).toContain("against Second plan");
  await goal.getByRole("link").click();
  await details(ada, "Doors open").getByRole("button", { name: "Close" }).click();
  expect(await finding(ada).textContent()).toContain("against Second plan");

  expect(await run("select picked_baseline_id from dandori.projects where id = $1", [project])).toEqual([{ picked_baseline_id: null }]);
  await grace.goto(screen);
  expect(await finding(grace).textContent()).toContain("against Kickoff");
});

test("every task and milestone on the page opens, and what changes there shows at once", async () => {
  await planFair();
  await ada.goto(screen);
  const open = async (link: ReturnType<Page["locator"]>, title: string) => {
    await link.click();
    await details(ada, title).waitFor();
    await details(ada, title).getByRole("button", { name: "Close" }).click();
    await details(ada, title).waitFor({ state: "detached" });
  };
  await open(strip(ada).getByRole("link", { name: "Doors open" }), "Doors open");
  await open(card(ada, "Goals").getByRole("link", { name: "Raise enough" }), "Doors open");
  await open(card(ada, "Needs attention").getByRole("link", { name: "Print the posters" }), "Print the posters");
  await open(card(ada, "Unplaced").getByRole("link", { name: "Order the food" }), "Order the food");
  await open(card(ada, "This week").getByRole("link", { name: "Plan the cleaning" }), "Plan the cleaning");

  await card(ada, "Needs attention").getByRole("link", { name: "Plan the cleaning" }).click();
  await details(ada, "Plan the cleaning").getByRole("button", { name: "Approve" }).click();
  await details(ada, "Plan the cleaning").getByRole("button", { name: "Close" }).click();
  await expect.poll(async () => tidy(await card(ada, "Progress").innerText())).toBe("40% done 2 of 4 tasks completed 3 need attention");
  await card(ada, "This week").getByText("approved the task").waitFor();
});

test("without a baseline, milestones or goals the page still says when the project finishes", async () => {
  await addTask("Book the hall", { days: 3 });
  for (const page of [ada, grace]) {
    await page.goto(screen);
    expect(await finding(page).textContent()).toBe("The project finishes on 03/06/98");
    expect(await strip(page).count()).toBe(0);
    await card(page, "Needs attention").getByText("Nothing needs attention.").waitFor();
    await card(page, "This week").getByText("Nothing happened in the last 7 days.").waitFor();
  }
  await ada.getByRole("link", { name: "Add a baseline to compare it with" }).waitFor();
  await card(ada, "Goals").getByRole("link", { name: "Milestones" }).waitFor();
  await card(grace, "Goals").getByText("The project’s Lead adds them.").waitFor();
  expect(await grace.getByRole("link", { name: "Add a baseline" }).count()).toBe(0);
});

test("a new project says what to do first", async () => {
  await grace.goto(screen);
  await grace.getByRole("heading", { name: "Nothing planned yet" }).waitFor();
  await run("update dandori.memberships set role = 'Sponsor' from dandori.people where people.id = person_id and project_id = $1 and name = 'Grace Hopper'", [project]);
  await grace.reload();
  await grace.getByText("The project’s members add its tasks.").waitFor();
  expect(await grace.getByRole("link", { name: "Go to the Board" }).count()).toBe(0);
  await ada.goto(screen);
  await ada.getByRole("link", { name: "Go to the Board" }).click();
  await ada.waitForURL("**/board");
});

test("a long list of unplaced tasks starts short", async () => {
  for (const number of [1, 2, 3, 4, 5, 6, 7]) await addTask(`Stall ${number}`, { days: 1 });
  await ada.goto(screen);
  expect(await rows(ada, "Unplaced")).toHaveLength(5);
  await card(ada, "Unplaced").getByRole("button", { name: "Show all 7" }).click();
  expect(await rows(ada, "Unplaced")).toHaveLength(7);
});

test("on a phone everything is in one column and nothing scrolls sideways", async () => {
  await planFair();
  await addTask("The mayor opens the renovated playground", { days: 0, after: "Book the hall" });
  await addTask("Everything is cleaned up again", { days: 0, after: "Doors open" });
  await ada.setViewportSize(phone);
  await ada.goto(screen);
  const names = ["Progress", "Goals", "Needs attention", "Unplaced", "People and agents", "This week"];
  const boxes = await Promise.all(names.map(async (name) => (await card(ada, name).boundingBox())!));
  expect(new Set(boxes.map(({ x, width }) => `${x} ${width}`)).size).toBe(1);
  expect(boxes.map(({ y }) => y)).toEqual(boxes.map(({ y }) => y).toSorted((a, b) => a - b));
  // The title has a line of its own here, which doesn't touch the bar above it.
  const space = await ada.getByRole("heading", { level: 1 }).evaluate((title) => {
    const words = document.createRange();
    words.selectNodeContents(title);
    return words.getBoundingClientRect().top - title.parentElement!.getBoundingClientRect().top;
  });
  expect(space).toBeGreaterThanOrEqual(8);
  expect(await findSidewaysScrolling(ada)).toEqual([]);
});

test("someone who isn't a member can't open it", async () => {
  await run("delete from dandori.memberships using dandori.people where people.id = person_id and project_id = $1 and name = 'Grace Hopper'", [project]);
  expect((await grace.goto(screen))!.status()).toBe(404);
});

test("the accent can be replaced in one place", async () => {
  await planFair();
  await ada.goto(screen);
  await expectAccentToBeReplaceable(ada);
});
