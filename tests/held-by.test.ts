import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* The filter that a project's views share: all tasks, or those of its people or its agents. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let session: Awaited<ReturnType<typeof signIn>>;
/** Ada leads the project. */
let page: Page;
let project: string;
let path: string;

beforeAll(async () => {
  database = await createDatabase();
  await migrate(database.url);
  app = await startApp({ ...inject("appSettings"), DATABASE_URL: database.url, ALLOWED_GITHUB_ACCOUNTS: "ada-l" });
  chrome = await launchChrome();
  session = await signIn(chrome, app.url, "ada-l");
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
  page = await chrome.newPage({ baseURL: app.url, storageState: session, viewport: { width: 1440, height: 900 } });
  [{ id: project }] = (await run("insert into dandori.projects (name, start_date) values ('Spring fair', '2098-06-01') returning id")) as [{ id: string }];
  await run(
    "insert into dandori.memberships (project_id, person_id, role) select $1, id, case kind when 'person' then 'Lead' else 'Member' end from dandori.people",
    [project],
  );
  path = `/projects/${project}`;
  return () => page.context().close();
});

const run = (text: string, values: unknown[] = []) => query(database.url, text, values);

async function addTask(title: string, { days, holders = [], after, progress = 0 }: { days: number; holders?: string[]; after?: string; progress?: number }) {
  await run(
    `insert into dandori.tasks (project_id, title, duration, progress, created_at)
     values ($1, $2, $3, $4, now() - interval '1 hour' + (select count(*) from dandori.tasks where project_id = $1) * interval '1 minute')`,
    [project, title, days, progress],
  );
  await run(
    `insert into dandori.task_assignees (task_id, project_id, person_id)
     select tasks.id, project_id, people.id from dandori.tasks, dandori.people where project_id = $1 and title = $2 and people.name = any ($3)`,
    [project, title, holders],
  );
  await run(
    `insert into dandori.dependencies (project_id, predecessor_id, successor_id, type)
     select $1, first.id, second.id, 'Finish to Start' from dandori.tasks as first, dandori.tasks as second
     where first.project_id = $1 and second.project_id = $1 and first.title = $3 and second.title = $2`,
    [project, title, after],
  );
  await run(
    `insert into dandori.activity_entries (project_id, task_id, author_id, at, action, changes)
     select project_id, tasks.id, people.id, now(), 'added the task', '{}' from dandori.tasks, dandori.people
     where project_id = $1 and title = $2 and people.name = 'Ada Lovelace'`,
    [project, title],
  );
}

/** The hall, the posters and the doors follow each other, and the last day is June 8. Nothing links the food and the cleaning. */
async function planFair() {
  await addTask("Book the hall", { days: 3, holders: ["Ada Lovelace"], progress: 50 });
  await addTask("Print the posters", { days: 5, holders: ["Ada Lovelace", "Scout"], after: "Book the hall" });
  await addTask("Doors open", { days: 0, after: "Print the posters" });
  await addTask("Order the food", { days: 1, holders: ["Scout"] });
  await addTask("Plan the cleaning", { days: 1 });
  await run("insert into dandori.goals (project_id, statement, milestone_id) select project_id, 'A fair for everyone', id from dandori.tasks where project_id = $1 and duration = 0", [project]);
}

const filter = () => page.getByRole("group", { name: "Show tasks held by" });
const choose = (name: string) => filter().getByRole("button", { name }).click();
const chosen = () => filter().locator("[aria-pressed=true]").innerText();
const openView = (name: string) => page.getByRole("navigation", { name: "Project views" }).getByRole("link", { name }).click();
const all = ["Book the hall", "Doors open", "Order the food", "Plan the cleaning", "Print the posters"];
const ofPeople = ["Book the hall", "Print the posters"];
const ofAgents = ["Order the food", "Print the posters"];

/** The titles in the main part of the open view, in the order of the alphabet. */
const listTitles = async () => {
  const texts = await page.getByRole("main").getByRole("link").allInnerTexts();
  return all.filter((title) => texts.some((text) => text.includes(title)));
};

test("the Board shows and counts the tasks of people or agents, and a task with both in both", async () => {
  await planFair();
  await page.goto(`${path}/board`);
  const column = page.getByRole("region", { name: "Not Started" });
  const board = all.filter((title) => title !== "Doors open");
  await expect.poll(listTitles).toEqual(board);
  expect(await chosen()).toBe("All");
  await choose("People");
  await expect.poll(listTitles).toEqual(ofPeople);
  await column.getByText("2", { exact: true }).waitFor();
  await choose("Agents");
  await expect.poll(listTitles).toEqual(ofAgents);
  // What it is grouped by and the open task leave it as it is.
  await page.getByLabel("Group by").selectOption("Priority");
  await page.getByRole("link", { name: /Order the food/ }).click();
  await page.getByRole("dialog", { name: "Order the food" }).getByRole("button", { name: "Close" }).click();
  await expect.poll(listTitles).toEqual(ofAgents);
  await choose("All");
  await expect.poll(listTitles).toEqual(board);
  expect(new URL(page.url()).search).toBe("?group=priority");
});

test("the choice carries over between the four views, and to a reload", async () => {
  await planFair();
  await page.goto(path);
  await choose("Agents");
  for (const [view, end] of [["Board", "/board"], ["Grid", "/grid"], ["Gantt", "/gantt"], ["Overview", ""]] as const) {
    await openView(view);
    await page.waitForURL(`**${path}${end}?held=agents`);
    await expect.poll(chosen).toBe("Agents");
    expect(await page.getByRole("navigation", { name: "Project views" }).locator("[aria-current=page]").innerText()).toBe(view);
    if (view !== "Overview") await expect.poll(listTitles).toEqual(ofAgents);
  }
  await page.reload();
  expect(await chosen()).toBe("Agents");
  await openView("Members");
  await page.waitForURL("**/members");
  expect(await filter().count()).toBe(0);
});

test("on the Overview the figures and lists follow the filter, and the forecast, goals and milestones don't", async () => {
  await planFair();
  await page.goto(path);
  const section = (name: string) => page.getByRole("region", { name, exact: true });
  const read = async (name: string) => (await section(name).innerText()).replace(/\s+/g, " ");
  const forecast = await page.getByRole("heading", { level: 2 }).first().innerText();
  expect(forecast).toContain("08/06/98");
  const goals = await read("Goals");
  expect(goals).toContain("Doors open");
  expect(await read("Progress")).toContain("0 of 4 tasks completed");
  const week = () => section("This week").getByRole("listitem").allInnerTexts();
  expect(await week()).toHaveLength(5);

  await choose("People");
  await expect.poll(() => read("Progress")).toContain("0 of 2 tasks completed");
  // 3 days of which half is done, and 5 of which nothing is.
  expect(await read("Progress")).toContain("18% done");
  expect(await section("Unplaced").count()).toBe(0);
  const entries = await week();
  expect(entries).toHaveLength(2);
  expect(entries.join()).toMatch(/Print the posters[^]*Book the hall/);
  expect(await section("People and agents").getByRole("group").count()).toBe(1);

  await choose("Agents");
  await expect.poll(() => read("Progress")).toContain("0% done");
  expect(await section("Unplaced").getByRole("link").count()).toBe(1);
  expect(await section("Unplaced").innerText()).toContain("Order the food");
  expect(await page.getByRole("heading", { level: 2 }).first().innerText()).toBe(forecast);
  expect(await read("Goals")).toBe(goals);
});

test("on the Gantt the dates and the critical path are the same under every filter", async () => {
  await planFair();
  await page.goto(`${path}/gantt`);
  const bars = async () => {
    const rows = page.getByRole("main").getByRole("listitem").filter({ has: page.getByRole("link") });
    const read = await rows.evaluateAll((rows) =>
      rows.map((row) => {
        const bar = row.querySelector("[data-critical][role=img]")!;
        return [row.querySelector("a")!.innerText.split("\n")[0], [bar.getAttribute("aria-label"), bar.getAttribute("data-critical")]];
      }),
    );
    return Object.fromEntries(read) as Record<string, [string, string]>;
  };
  const whole = await bars();
  expect(Object.keys(whole).sort()).toEqual(all);
  expect(whole["Print the posters"]![1]).toBe("true");
  const pick = (titles: string[]) => Object.fromEntries(titles.map((title) => [title, whole[title]]));
  await choose("Agents");
  await expect.poll(bars).toEqual(pick(ofAgents));
  await choose("People");
  await expect.poll(bars).toEqual(pick(ofPeople));
});

test("a view with nothing left says so and offers all tasks", async () => {
  await addTask("Book the hall", { days: 3, holders: ["Ada Lovelace"] });
  for (const view of ["", "/board", "/grid", "/gantt"]) {
    await page.goto(`${path}${view}?held=agents`);
    await page.getByRole("heading", { name: "No tasks held by agents" }).waitFor();
    expect(await listTitles()).toEqual([]);
    await page.getByRole("button", { name: "Show all tasks" }).click();
    await page.getByRole("link", { name: /Book the hall/ }).first().waitFor();
    expect(await chosen()).toBe("All");
  }
});

test("on a phone the filter fits, and nothing else scrolls sideways than without it", async () => {
  await planFair();
  await page.setViewportSize(phone);
  await page.goto(`${path}?held=people`);
  await filter().waitFor();
  expect(await findSidewaysScrolling(page)).toEqual([]);
  const { x, width } = (await filter().boundingBox())!;
  expect(x + width).toBeLessThanOrEqual(phone.width);
});

test("signing in leads back to the same choice, and the accent can be replaced", async () => {
  await planFair();
  for (const view of ["", "/board", "/grid", "/gantt"]) {
    const visitor = await chrome.newPage({ baseURL: app.url });
    await visitor.goto(`${path}${view}?held=people`);
    expect(new URL(visitor.url()).searchParams.get("next")).toBe(`${path}${view}?held=people`);
    await visitor.context().close();
  }
  await page.goto(`${path}?held=people`);
  await filter().waitFor();
  await expectAccentToBeReplaceable(page);
});
