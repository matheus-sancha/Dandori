import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* Baselines in Settings and on the Gantt, in a project that starts far enough ahead to know its dates. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let sessions: Awaited<ReturnType<typeof signIn>>[];
/** Ada leads the project, and Grace is a Member. */
let ada: Page;
let grace: Page;
let project: string;
let settings: string;
let gantt: string;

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

/** The hall is June 1 to 3, and the doors open once it is booked. */
beforeEach(async () => {
  [ada, grace] = (await Promise.all(sessions.map((storageState) => chrome.newPage({ baseURL: app.url, storageState })))) as [Page, Page];
  [{ id: project }] = (await run("insert into dandori.projects (name, start_date) values ('Spring fair', '2098-06-01') returning id")) as [{ id: string }];
  await run(
    `insert into dandori.memberships (project_id, person_id, role)
     select $1, id, case github_login when 'ada-l' then 'Lead' else 'Member' end from dandori.people`,
    [project],
  );
  await run("insert into dandori.tasks (project_id, title, duration) values ($1, 'Book the hall', 3), ($1, 'Doors open', 0)", [project]);
  await run(
    `insert into dandori.dependencies (project_id, predecessor_id, successor_id, type)
     select $1, hall.id, doors.id, 'Finish to Start' from dandori.tasks as hall, dandori.tasks as doors
     where hall.project_id = $1 and doors.project_id = $1 and hall.title = 'Book the hall' and doors.title = 'Doors open'`,
    [project],
  );
  settings = `/projects/${project}/settings`;
  gantt = `/projects/${project}/gantt`;
  return () => Promise.all([ada, grace].map((page) => page.context().close()));
});

const run = (text: string, values: unknown[] = []) => query(database.url, text, values);
const planHall = (days: number) => run("update dandori.tasks set duration = $2 where project_id = $1 and title = 'Book the hall'", [project, days]);

const baselines = (page: Page) => page.getByRole("region", { name: "Baselines" });
const row = (page: Page, name: string) => baselines(page).getByRole("listitem").filter({ hasText: name });
const choice = (page: Page, name: string) => baselines(page).getByRole("radio", { name });
const picker = (page: Page) => page.getByRole("combobox", { name: "Baseline" });
const thinBar = (page: Page, task: string) => page.getByRole("link", { name: task }).getByRole("img", { name: "Baseline:" });
const bar = (page: Page, task: string) => page.getByRole("link", { name: task }).getByRole("img", { name: /^\d\d\/\d\d\/\d\d/ });

/** Saves the plan as it is now, in Settings. */
async function take(name: string) {
  if (!ada.url().endsWith(settings)) await ada.goto(settings);
  await ada.getByLabel("New baseline").fill(name);
  await ada.getByRole("button", { name: "Add baseline" }).click();
  await choice(ada, name).waitFor();
}

test("the Lead adds baselines, sees how far the plan has moved, and picks what the project is measured against", async () => {
  await take("First plan");
  await row(ada, "First plan").getByText("The project now finishes on the same day.").waitFor();
  expect(await ada.getByLabel("New baseline").inputValue()).toBe("");
  await planHall(5);
  await take("Longer hall");
  await row(ada, "First plan").getByText("The project now finishes 2 days later.").waitFor();
  expect(await choice(ada, "First plan").isChecked()).toBe(true);
  await planHall(4);
  await ada.reload();
  await row(ada, "First plan").getByText("The project now finishes 1 day later.").waitFor();
  await row(ada, "Longer hall").getByText("The project now finishes 1 day earlier.").waitFor();

  await choice(ada, "Longer hall").click();
  await expect.poll(() => choice(ada, "Longer hall").isChecked()).toBe(true);
  await ada.reload();
  expect(await choice(ada, "Longer hall").isChecked()).toBe(true);
  expect(await choice(ada, "First plan").isChecked()).toBe(false);
});

test("the Lead renames a baseline, and is asked before deleting one", async () => {
  await take("First plan");
  await take("Second plan");
  await ada.getByRole("button", { name: "Change the baseline Second plan" }).click();
  const form = baselines(ada).getByRole("form", { name: "Change the baseline Second plan" });
  await form.getByLabel("Name").fill(" ");
  await form.getByRole("button", { name: "Save" }).click();
  await form.getByRole("alert").getByText("Give the baseline a name.").waitFor();
  await form.getByLabel("Name").fill("After the storm");
  await form.getByRole("button", { name: "Save" }).click();
  await choice(ada, "After the storm").waitFor();
  expect(await choice(ada, "Second plan").count()).toBe(0);

  await ada.getByRole("button", { name: "Change the baseline First plan" }).click();
  await ada.getByRole("button", { name: "Delete the baseline First plan" }).click();
  const question = ada.getByRole("dialog", { name: "Delete the baseline First plan" });
  await question.getByText("The project is then measured against the oldest baseline that is left.").waitFor();
  await question.getByRole("button", { name: "Delete" }).click();
  await expect.poll(() => choice(ada, "First plan").count()).toBe(0);
  expect(await choice(ada, "After the storm").isChecked()).toBe(true);
});

test("the Gantt starts without a baseline, and can show each as a thin bar under every task that it holds", async () => {
  await take("First plan");
  await planHall(5);
  await take("Longer hall");
  await run("insert into dandori.tasks (project_id, title, duration) values ($1, 'Order the food', 2)", [project]);

  // A Member can look at them too.
  await grace.goto(gantt);
  await bar(grace, "Book the hall").waitFor();
  expect(await picker(grace).locator("option").allTextContents()).toEqual(["None", "First plan", "Longer hall"]);
  expect(await picker(grace).inputValue()).toBe("");
  expect(await grace.getByRole("img", { name: "Baseline:" }).count()).toBe(0);

  await picker(grace).selectOption("First plan");
  await grace.getByText("The project now finishes 2 days later").waitFor();
  expect(await thinBar(grace, "Book the hall").getAttribute("title")).toBe("Baseline: 01/06/98 to 03/06/98, now finishes 2 days later");
  expect(await thinBar(grace, "Doors open").getAttribute("title")).toBe("Baseline: 03/06/98, now finishes 2 days later");
  // It was added after both baselines.
  expect(await thinBar(grace, "Order the food").count()).toBe(0);
  const [now, before] = [(await bar(grace, "Book the hall").boundingBox())!, (await thinBar(grace, "Book the hall").boundingBox())!];
  expect(before.x).toBeCloseTo(now.x, 0);
  expect(before.width).toBeCloseTo((now.width * 3) / 5, 0);
  expect(before.y).toBeGreaterThanOrEqual(now.y + now.height);
  expect(before.height).toBeLessThan(now.height / 2);
  await grace.getByRole("listitem").getByText("Baseline", { exact: true }).waitFor();

  // The address keeps it.
  await grace.reload();
  await thinBar(grace, "Book the hall").waitFor();
  await picker(grace).selectOption("Longer hall");
  await grace.getByText("The project now finishes on the same day").waitFor();
  expect(await thinBar(grace, "Book the hall").getAttribute("title")).toBe("Baseline: 01/06/98 to 05/06/98, now finishes on the same day");
  await picker(grace).selectOption("None");
  await expect.poll(() => grace.getByRole("img", { name: "Baseline:" }).count()).toBe(0);
});

test("the time line reaches back to a baseline that was earlier", async () => {
  await take("First plan");
  await run("update dandori.projects set start_date = '2098-09-01' where id = $1", [project]);
  await ada.goto(gantt);
  await picker(ada).selectOption("First plan");
  await ada.getByText("The project now finishes 92 days later").waitFor();
  const name = (await ada.getByText("Book the hall").boundingBox())!;
  await expect.poll(async () => (await thinBar(ada, "Book the hall").boundingBox())!.x).toBeGreaterThan(name.x + name.width);
});

test("the Gantt shows none when its baseline is gone, and offers the Lead to add one when there are none", async () => {
  await ada.goto(`${gantt}?baseline=7c1d2f43-2b9e-4c58-8d17-9e2a4b6c8d02`);
  await ada.getByRole("link", { name: "Add a baseline" }).click();
  await ada.waitForURL(settings);
  await grace.goto(gantt);
  await bar(grace, "Book the hall").waitFor();
  expect(await grace.getByRole("link", { name: "Add a baseline" }).count()).toBe(0);
  expect(await picker(grace).count()).toBe(0);

  await take("First plan");
  await ada.goto(`${gantt}?baseline=7c1d2f43-2b9e-4c58-8d17-9e2a4b6c8d02`);
  await bar(ada, "Book the hall").waitFor();
  expect(await picker(ada).inputValue()).toBe("");
});

test("Settings with baselines fits on a phone, and the accent can be replaced in one place", async () => {
  await take("A plan with a very long name that says what everyone agreed on that evening");
  await ada.setViewportSize(phone);
  expect(await findSidewaysScrolling(ada)).toEqual([]);
  await expectAccentToBeReplaceable(ada);
  await ada.goto(gantt);
  await picker(ada).selectOption({ index: 1 });
  await thinBar(ada, "Book the hall").waitFor();
  expect(await findSidewaysScrolling(ada)).toEqual([expect.stringContaining("chart")]);
});
