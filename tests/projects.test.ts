import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* The list of projects, where tasks that run started on June 1, 2098, so that nothing moves with the day of the test. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let session: Awaited<ReturnType<typeof signIn>>;
let ada: Page;

beforeAll(async () => {
  database = await createDatabase();
  await migrate(database.url);
  app = await startApp({ ...inject("appSettings"), DATABASE_URL: database.url, ALLOWED_GITHUB_ACCOUNTS: "ada-l,grace-h" });
  chrome = await launchChrome();
  session = await signIn(chrome, app.url, "ada-l");
  await signIn(chrome, app.url, "grace-h");

  // Added in another order than the list has. The hall takes 5 days, and in the baseline it took 3.
  await addProject("Winter market", "ada-l");
  await addProject("Fun run", "grace-h", "ada-l");
  await addTask("Fun run", "Ask for the permit", 4);
  await addProject("Refresh the website", "grace-h", "ada-l");
  await addTask("Refresh the website", "Write the texts", 5, "On Going");
  await addBaseline("Refresh the website", "First plan", "2098-06-03");
  await addProject("Spring fair", "ada-l");
  await addTask("Spring fair", "Book the hall", 3, "Completed");
  await addTask("Spring fair", "Print the posters", 5, "On Going");
  await addTask("Spring fair", "Posters are up", 0, "Not Started", "2098-06-04");
  await run(
    `insert into dandori.dependencies (project_id, predecessor_id, successor_id, type)
     select first.project_id, first.id, second.id, 'Finish to Start' from dandori.tasks as first, dandori.tasks as second
     where first.title = 'Print the posters' and second.title = 'Posters are up'`,
  );
  await addProject("Grace's own", "grace-h");
}, 30_000);

afterAll(async () => {
  await chrome.close();
  app.stop();
  await database.drop();
});

beforeEach(async () => {
  ada = await chrome.newPage({ baseURL: app.url, storageState: session, viewport: { width: 1280, height: 800 } });
  return () => ada.context().close();
});

const run = (text: string, values: unknown[] = []) => query(database.url, text, values);

async function addProject(name: string, lead: string, member = "") {
  await run("insert into dandori.projects (name, start_date) values ($1, '2098-06-01')", [name]);
  await run(
    `insert into dandori.memberships (project_id, person_id, role)
     select projects.id, people.id, case github_login when $2 then 'Lead' else 'Member' end
     from dandori.projects, dandori.people where projects.name = $1 and github_login in ($2, $3)`,
    [name, lead, member],
  );
}

const addTask = (project: string, title: string, days: number, status = "Not Started", deadline: string | null = null) =>
  run(
    `insert into dandori.tasks (project_id, title, duration, status, deadline, actual_start, actual_finish)
     select id, $2, $3, $4, $5, case when $4 <> 'Not Started' then date '2098-06-01' end, case when $4 = 'Completed' then date '2098-06-03' end
     from dandori.projects where name = $1`,
    [project, title, days, status, deadline],
  );

/** A baseline in which the project's only task finished on that day. */
async function addBaseline(project: string, name: string, finish: string) {
  await run("insert into dandori.baselines (project_id, name, taken_on) select id, $2, '2098-05-01' from dandori.projects where name = $1", [project, name]);
  await run(
    `insert into dandori.baseline_tasks (baseline_id, project_id, task_id, planned_start, planned_finish, duration)
     select baselines.id, tasks.project_id, tasks.id, '2098-06-01', $2, 3
     from dandori.baselines join dandori.projects on projects.id = baselines.project_id join dandori.tasks on tasks.project_id = projects.id
     where projects.name = $1`,
    [project, finish],
  );
}

const row = (name: string) => ada.getByRole("row").filter({ has: ada.getByRole("link", { name }) });

test("the list has every project the viewer belongs to, those in trouble first, each with how it is doing and why", async () => {
  await ada.goto("/projects");
  const rows = await ada.getByRole("row").evaluateAll((rows) => rows.map((row) => [...row.children].map((cell) => (cell as HTMLElement).innerText.split(/\s*\n\s*/).join(" | "))));
  expect(rows).toEqual([
    ["Project", "Status", "Progress", "Next milestone", "Finish", "Lead"],
    // 3 of 8 days are done.
    ["Spring fair", "Off track | Posters are up misses its deadline, 04/06/98", "37%", "Posters are up | 05/06/98", "05/06/98", "A | Ada Lovelace"],
    ["Refresh the website", "At risk | Finishes 2 days later than in First plan", "0%", "", "05/06/98", "G | Grace Hopper"],
    ["Fun run", "Not started | Starts on 01/06/98", "0%", "", "04/06/98", "G | Grace Hopper"],
    ["Winter market", "Not started | No tasks yet", "", "", "", "A | Ada Lovelace"],
  ]);
});

test("anywhere on a row leads to the project", async () => {
  await ada.goto("/projects");
  await row("Fun run").getByText("Starts on 01/06/98").click({ force: true });
  await ada.getByRole("heading", { name: "The project finishes on 04/06/98" }).waitFor();
  expect(await ada.getByRole("heading", { level: 1 }).textContent()).toBe("Fun run");
});

test("on a phone each project is its name, its progress and its status, and nothing scrolls sideways", async () => {
  await ada.setViewportSize(phone);
  await ada.goto("/projects");
  expect((await row("Spring fair").innerText()).split(/\s*\n\s*/)).toEqual([
    "Spring fair",
    "Off track",
    "Posters are up misses its deadline, 04/06/98",
    "37%",
  ]);
  expect(await ada.getByRole("columnheader").count()).toBe(0);
  expect(await findSidewaysScrolling(ada)).toEqual([]);
});

test("the sections of the settings pages are in one wide column in the middle", async () => {
  await ada.setViewportSize({ width: 1600, height: 900 });
  const [{ id }] = await run("select id from dandori.projects where name = 'Spring fair'");
  for (const path of [`/projects/${id}/settings`, `/projects/${id}/members`, "/settings", "/projects/new"]) {
    await ada.goto(path);
    const button = ada.locator("main form button").first();
    await button.waitFor();
    // The first section with a form in it, with the room it has on each side.
    const { width, left, right } = await button.evaluate((button) => {
      const main = button.closest("main")!.getBoundingClientRect();
      let section = button as Element;
      while (getComputedStyle(section).maxWidth === "none") section = section.parentElement!;
      const box = section.getBoundingClientRect();
      return { width: box.width, left: box.left - main.left, right: main.right - box.right };
    });
    expect(width, path).toBe(900);
    expect(Math.abs(left - right), path).toBeLessThanOrEqual(1);
  }
});

test("the accent can be replaced in one place", async () => {
  await ada.goto("/projects");
  await row("Spring fair").waitFor();
  await expectAccentToBeReplaceable(ada);
});
