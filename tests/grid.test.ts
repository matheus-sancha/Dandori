import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* The Grid, of a project that starts far enough ahead to know its dates. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let session: Awaited<ReturnType<typeof signIn>>;
/** Ada leads the project. */
let page: Page;
let project: string;
let grid: string;

beforeAll(async () => {
  database = await createDatabase();
  await migrate(database.url);
  app = await startApp({ ...inject("appSettings"), DATABASE_URL: database.url, ALLOWED_GITHUB_ACCOUNTS: "ada-l,grace-h" });
  chrome = await launchChrome();
  session = await signIn(chrome, app.url, "ada-l");
  await signIn(chrome, app.url, "grace-h");
}, 30_000);

afterAll(async () => {
  await chrome.close();
  app.stop();
  await database.drop();
});

beforeEach(async () => {
  page = await chrome.newPage({ baseURL: app.url, storageState: session, viewport: { width: 1280, height: 800 } });
  [{ id: project }] = (await run("insert into dandori.projects (name, start_date) values ('Spring fair', '2098-06-01') returning id")) as [{ id: string }];
  await run(
    `insert into dandori.memberships (project_id, person_id, role)
     select $1, id, case github_login when 'ada-l' then 'Lead' else 'Member' end from dandori.people`,
    [project],
  );
  grid = `/projects/${project}/grid`;
  return () => page.context().close();
});

const run = (text: string, values: unknown[] = []) => query(database.url, text, values);

type Seed = { days: number; status?: string; progress?: number; holder?: string; reviewer?: string; bucket?: string; priority?: string; tag?: string; deadline?: string; earliestStart?: string };

async function addTask(title: string, { days, status = "Not Started", progress = 0, holder, reviewer, bucket, priority = "Medium", tag, deadline, earliestStart }: Seed) {
  await run(
    `insert into dandori.tasks (project_id, title, duration, status, progress, reviewer_id, bucket_id, priority, deadline, earliest_start, actual_start, actual_finish, created_at)
     values ($1, $2, $3, $4, $5, (select id from dandori.people where name = $6), (select id from dandori.buckets where project_id = $1 and name = $7),
       $8, $9, $10, case when $4 = 'Completed' then date '2098-05-20' end, case when $4 = 'Completed' then date '2098-05-22' end,
       now() + (select count(*) from dandori.tasks where project_id = $1) * interval '1 minute')`,
    [project, title, days, status, progress, reviewer, bucket, priority, deadline, earliestStart],
  );
  await run(
    `insert into dandori.task_assignees (task_id, project_id, person_id)
     select tasks.id, project_id, people.id from dandori.tasks, dandori.people where project_id = $1 and title = $2 and people.name = $3`,
    [project, title, holder],
  );
  if (!tag) return;
  await run("insert into dandori.tags (name, color) values ($1, 'green') on conflict do nothing", [tag]);
  await run(
    "insert into dandori.task_tags (task_id, tag_id) select tasks.id, tags.id from dandori.tasks, dandori.tags where project_id = $1 and title = $2 and name = $3",
    [project, title, tag],
  );
}

/** Nothing is linked, so what isn't Completed or later on purpose starts on June 1. */
async function planFair() {
  await run("insert into dandori.buckets (project_id, name, position) values ($1, 'Place', 1), ($1, 'Food', 2)", [project]);
  await addTask("Print the posters", { days: 2, holder: "Grace Hopper", progress: 40, deadline: "2098-06-01", priority: "Urgent", tag: "Paper" });
  await addTask("Book the hall", { days: 3, status: "Completed", progress: 100, holder: "Ada Lovelace", reviewer: "Grace Hopper", bucket: "Place" });
  await addTask("Order the food", { days: 10, bucket: "Food", earliestStart: "2098-06-05" });
  await addTask("Hire a clown", { days: 1, status: "Cancelled", holder: "Ada Lovelace" });
  await addTask("Doors open", { days: 0, earliestStart: "2098-06-20" });
}

const table = () => page.getByRole("table");
const headers = () => table().getByRole("columnheader").allInnerTexts();
const titles = () => table().getByRole("rowheader").getByRole("link").allInnerTexts();
const header = (name: string) => table().getByRole("columnheader", { name, exact: true });
const sortBy = (name: string) => header(name).getByRole("button").click();
const row = (title: string) => table().getByRole("row").filter({ has: page.getByRole("link", { name: title }) });
const cells = (title: string) => row(title).getByRole("cell").allInnerTexts();
const allColumns = () => page.getByRole("switch", { name: "All columns" });
const details = (title: string) => page.getByRole("dialog", { name: title });

const mainColumns = ["Title", "Status", "Assigned to", "Planned start", "Planned finish", "Progress", "Bucket"];
const extraColumns = ["Sprint", "Priority", "Duration", "Earliest start", "Deadline", "Reviewer", "Tags", "Actual start", "Actual finish"];

test("the Grid has a row for every task, with its main facts and its most pressing flag", async () => {
  await planFair();
  await page.goto(`/projects/${project}`);
  await page.getByRole("navigation", { name: "Project views" }).getByRole("link", { name: "Grid" }).click();
  await page.waitForURL(`**${grid}`);
  await table().waitFor();
  expect(await headers()).toEqual(mainColumns);
  // The first to start is on top, and a Cancelled one never does.
  expect(await titles()).toEqual(["Book the hall", "Print the posters", "Order the food", "Doors open", "Hire a clown"]);
  expect((await cells("Print the posters")).map((text) => text.replace(/\s+/g, " "))).toEqual(["Not Started", "G Grace Hopper", "01/06/98", "02/06/98", "40%", ""]);
  await row("Print the posters").getByText("Late, deadline 01/06/98").waitFor();
  expect(await row("Print the posters").getByText("Unplaced").count()).toBe(0);
  await row("Order the food").getByText("Unplaced").waitFor();
  expect(await cells("Doors open")).toEqual(["Not Started", "", "20/06/98", "20/06/98", "", ""]);

  expect((await cells("Hire a clown"))[0]).toBe("Cancelled");
  const line = (title: string) => row(title).getByRole("link").evaluate((link) => getComputedStyle(link).textDecorationLine);
  expect([await line("Hire a clown"), await line("Book the hall")]).toEqual(["line-through", "none"]);
});

test("the other columns are one click away and stay after a reload", async () => {
  await planFair();
  await run(
    `with sprint as (insert into dandori.sprints (project_id, name, starts_on, ends_on) values ($1, 'Sprint 1', '2098-06-01', '2098-06-14') returning id)
     update dandori.tasks set sprint_id = (select id from sprint) where project_id = $1 and title = 'Print the posters'`,
    [project],
  );
  await page.goto(grid);
  await allColumns().click();
  await expect.poll(headers).toEqual([...mainColumns, ...extraColumns]);
  await page.reload();
  expect(await headers()).toEqual([...mainColumns, ...extraColumns]);
  const extras = async (title: string) => (await cells(title)).slice(6).map((text) => text.replace(/\s+/g, " "));
  expect(await extras("Book the hall")).toEqual(["", "Medium", "3 days", "", "", "G Grace Hopper", "", "20/05/98", "22/05/98"]);
  expect(await extras("Print the posters")).toEqual(["Sprint 1", "Urgent", "2 days", "", "01/06/98", "", "Paper", "", ""]);
  expect(await extras("Hire a clown")).toEqual(["", "Medium", "1 day", "", "", "", "", "", ""]);
});

test("a click on a header sorts by it, another one reverses that, and empty cells come last both ways", async () => {
  await planFair();
  await page.goto(`${grid}?columns=all`);
  const [hall, posters, food, doors, clown] = ["Book the hall", "Print the posters", "Order the food", "Doors open", "Hire a clown"];
  const orders: Record<string, [ascending: string[], reversed: string[]]> = {
    Title: [[hall, doors, clown, food, posters], [posters, food, clown, doors, hall]],
    Status: [[posters, food, doors, hall, clown], [clown, hall, posters, food, doors]],
    "Assigned to": [[hall, clown, posters, food, doors], [posters, hall, clown, food, doors]],
    "Planned finish": [[hall, posters, food, doors, clown], [doors, food, posters, hall, clown]],
    Bucket: [[food, hall, posters, clown, doors], [hall, food, posters, clown, doors]],
    Priority: [[posters, hall, food, clown, doors], [hall, food, clown, posters, doors]],
    // 10 days come after 3.
    Duration: [[clown, posters, hall, food, doors], [food, hall, posters, clown, doors]],
    Tags: [[posters, hall, food, clown, doors], [posters, hall, food, clown, doors]],
  };
  for (const [name, [ascending, reversed]] of Object.entries(orders)) {
    await sortBy(name);
    await expect.poll(titles).toEqual(ascending);
    await expect.poll(() => header(name).getAttribute("aria-sort")).toBe("ascending");
    await sortBy(name);
    await expect.poll(titles).toEqual(reversed);
    await expect.poll(() => header(name).getAttribute("aria-sort")).toBe("descending");
    expect(await table().locator("[aria-sort]").count()).toBe(1);
  }
  // The one it is sorted by stays when the others go.
  await allColumns().click();
  await expect.poll(headers).toEqual([...mainColumns, "Tags"]);
  await page.reload();
  expect(await header("Tags").getAttribute("aria-sort")).toBe("descending");
});

test("a click anywhere on a row opens its task, and what changes there shows in the row", async () => {
  await planFair();
  await page.goto(`${grid}?sort=title`);
  await row("Print the posters").getByText("40%").click();
  await details("Print the posters").getByLabel("Status").selectOption("On Going");
  await details("Print the posters").getByRole("button", { name: "Close" }).click();
  await row("Print the posters").getByText("On Going").waitFor();
  expect(await header("Title").getAttribute("aria-sort")).toBe("ascending");

  await row("Doors open").getByRole("link").focus();
  await page.keyboard.press("Enter");
  await details("Doors open").waitFor();
  // Opening it took one step, so one step back closes it.
  await page.goBack();
  await details("Doors open").waitFor({ state: "detached" });
  await table().waitFor();
});

test("the circle in a row completes and reopens its task, and only where that works", async () => {
  await planFair();
  await page.goto(`${grid}?sort=title`);
  await row("Order the food").getByRole("button", { name: "Complete Order the food" }).click();
  await expect.poll(async () => (await cells("Order the food"))[0]).toBe("Completed");
  await row("Order the food").getByRole("button", { name: "Reopen Order the food" }).click();
  await expect.poll(async () => (await cells("Order the food"))[0]).toBe("Not Started");
  expect(await page.getByRole("dialog").count()).toBe(0);
  // One was approved by its reviewer, one is Cancelled and one is a milestone.
  for (const title of ["Book the hall", "Hire a clown", "Doors open"]) expect(await row(title).getByRole("button").count()).toBe(0);
});

test("on a phone only the Grid scrolls sideways, and the titles stay in sight", async () => {
  await planFair();
  await page.setViewportSize(phone);
  await page.goto(`${grid}?columns=all`);
  await table().waitFor();
  const scrolling = await findSidewaysScrolling(page);
  expect(scrolling).toHaveLength(1);
  expect(scrolling[0]).toContain("grid");
  await page.getByRole("region", { name: "Tasks" }).evaluate((grid) => grid.scrollBy(600, 0));
  const { x } = (await row("Book the hall").getByRole("link").boundingBox())!;
  expect(x).toBeGreaterThan(0);
  expect(x).toBeLessThan(phone.width / 2);
});

test("an empty project offers to add the first task right there", async () => {
  await page.goto(grid);
  await page.getByRole("heading", { name: "No tasks yet" }).waitFor();
  await page.getByRole("button", { name: "Add task" }).click();
  await page.getByLabel("Title of the new task").fill("Book the hall");
  await page.keyboard.press("Enter");
  await expect.poll(titles).toEqual(["Book the hall"]);
});

test("the Sponsor of an empty project reads that others add the tasks", async () => {
  await run("update dandori.memberships set role = 'Sponsor' where project_id = $1 and role = 'Member'", [project]);
  const sponsor = await chrome.newPage({ baseURL: app.url, storageState: await signIn(chrome, app.url, "grace-h") });
  await sponsor.goto(grid);
  await sponsor.getByText("The project’s members add its tasks.").waitFor();
  expect(await sponsor.getByRole("button", { name: "Add task" }).count()).toBe(0);
  await sponsor.context().close();
});

test("signing in leads back to the Grid as it was", async () => {
  const visitor = await chrome.newPage({ baseURL: app.url });
  await visitor.goto(`${grid}?sort=bucket&order=reversed&columns=all`);
  await visitor.getByRole("button", { name: "Sign in with GitHub" }).click();
  await visitor.getByRole("button", { name: "Continue as ada-l" }).click();
  await visitor.waitForURL(`${grid}?sort=bucket&order=reversed&columns=all`);
  await visitor.context().close();
});

test("replacing the accent leaves none of the old one in the Grid", async () => {
  await planFair();
  await page.goto(`${grid}?columns=all`);
  await table().waitFor();
  await expectAccentToBeReplaceable(page);
});
