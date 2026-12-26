import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { addDays } from "../src/schedule.ts";
import { formatDay } from "../src/ui/day.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* The roadmap of Ada, who is in every project but Grace's own. Its days are counted from today. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let session: Awaited<ReturnType<typeof signIn>>;
let ada: Page;

const today = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const day = (days: number) => addDays(today, days);
const written = (days: number) => formatDay(day(days));

beforeAll(async () => {
  database = await createDatabase();
  await migrate(database.url);
  app = await startApp({ ...inject("appSettings"), DATABASE_URL: database.url, ALLOWED_GITHUB_ACCOUNTS: "ada-l,grace-h" });
  chrome = await launchChrome();
  session = await signIn(chrome, app.url, "ada-l");
  await signIn(chrome, app.url, "grace-h");

  await addProject("Winter market", "ada-l", 40);
  await addProject("Fun run", "ada-l", 20);
  await addTask("Fun run", "Ask for the permit", { days: 5 });
  // The posters take 20 days, and have to be up 5 days from now. The gate was agreed 4 days ago, together with the hall.
  await addProject("Spring fair", "ada-l", -10);
  await addTask("Spring fair", "Print the posters", { days: 20, status: "On Going", start: -10, progress: 50 });
  await addTask("Spring fair", "Posters are up", { days: 0, deadline: 5 });
  await addTask("Spring fair", "Gate is agreed", { days: 0, status: "Completed", start: -4, finish: -4, deadline: -6 });
  await addTask("Spring fair", "Hall is agreed", { days: 0, status: "Completed", start: -4, finish: -4 });
  await addTask("Spring fair", "Never mind", { days: 0, status: "Cancelled" });
  await run(
    `insert into dandori.dependencies (project_id, predecessor_id, successor_id, type)
     select first.project_id, first.id, second.id, 'Finish to Start' from dandori.tasks as first, dandori.tasks as second
     where first.title = 'Print the posters' and second.title = 'Posters are up'`,
  );
  await addProject("Grace's own", "grace-h", 0);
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

async function addProject(name: string, lead: string, start: number) {
  await run("insert into dandori.projects (name, start_date) values ($1, $2)", [name, day(start)]);
  await run(
    `insert into dandori.memberships (project_id, person_id, role)
     select projects.id, people.id, 'Lead' from dandori.projects, dandori.people where projects.name = $1 and github_login = $2`,
    [name, lead],
  );
}

type Seed = { days: number; status?: string; progress?: number; start?: number; finish?: number; deadline?: number };

const addTask = (project: string, title: string, { days, status = "Not Started", progress = 0, start, finish, deadline }: Seed) =>
  run(
    `insert into dandori.tasks (project_id, title, duration, status, progress, actual_start, actual_finish, deadline)
     select id, $2, $3, $4, $5, $6, $7, $8 from dandori.projects where name = $1`,
    [project, title, days, status, progress, ...[start, finish, deadline].map((days) => (days === undefined ? null : day(days)))],
  );

const row = (name: string) => ada.getByRole("listitem").filter({ has: ada.getByRole("link", { name }) });
const bar = (project: string, period: string) => row(project).getByRole("img", { name: period });
/** How many days there are between the left edges of two things, in months, where a day is 6 pixels wide. */
async function countDaysBetween(from: ReturnType<Page["getByRole"]>, to: ReturnType<Page["getByRole"]>) {
  const [first, second] = [(await from.boundingBox())!, (await to.boundingBox())!];
  return (second.x - first.x) / 6;
}

test("the roadmap has a bar for every project the viewer belongs to, from its start to its finish, and a line for today", async () => {
  await ada.goto("/projects");
  await ada.getByRole("navigation", { name: "Views of your projects" }).getByRole("link", { name: "Roadmap" }).click();
  await row("Spring fair").waitFor();
  expect(new URL(ada.url()).pathname).toBe("/projects/roadmap");
  // In the order they start. The market has no tasks, so nothing says when it finishes.
  const names = await ada.getByRole("main").getByRole("listitem").getByRole("link").evaluateAll((links) => links.map((link) => (link as HTMLElement).innerText.split(/\s*\n\s*/)));
  expect(names).toEqual([["Spring fair", "Off track"], ["Fun run", "Not started"], ["Winter market", "Not started", "No tasks yet"]]);

  const fair = bar("Spring fair", `${written(-10)} to ${written(9)}, 50% done, Posters are up misses its deadline, ${written(5)}`);
  const funRun = bar("Fun run", `${written(20)} to ${written(24)}, 0% done, Starts on ${written(20)}`);
  expect((await fair.boundingBox())!.width).toBe(20 * 6);
  expect((await funRun.boundingBox())!.width).toBe(5 * 6);
  expect(await countDaysBetween(fair, funRun)).toBe(30);
  // The line is in the middle of the day.
  expect(await countDaysBetween(fair, ada.getByRole("img", { name: `Today, ${written(0)}` }))).toBeCloseTo(10.5, 0);
});

test("milestones are on the day they are planned for or were reached, and one that will miss its deadline is marked", async () => {
  await ada.goto("/projects/roadmap");
  const late = row("Spring fair").getByTitle(`Posters are up, planned for ${written(9)}, misses its deadline, ${written(5)}`);
  // The two of one day are one diamond that names both. That the gate was late doesn't matter anymore.
  const reached = row("Spring fair").getByTitle(`Gate is agreed, reached on ${written(-4)}\nHall is agreed, reached on ${written(-4)}`);
  expect(await countDaysBetween(reached, late)).toBe(13);
  expect([await late.getAttribute("data-late"), await reached.getAttribute("data-late")]).toEqual(["true", "false"]);
  expect(await row("Spring fair").getByTitle("Never mind").count()).toBe(0);
});

test("the time line shows weeks, months or quarters, and a link opens it the same way", async () => {
  await ada.goto("/projects/roadmap");
  const zoom = ada.getByRole("group", { name: "Show the time line in" });
  const chosen = () => zoom.locator("[aria-pressed=true]").innerText();
  const width = async () => (await bar("Fun run", written(20)).boundingBox())!.width;
  expect(await zoom.getByRole("button").allInnerTexts()).toEqual(["Weeks", "Months", "Quarters"]);
  expect([await chosen(), await width()]).toEqual(["Months", 30]);
  await zoom.getByRole("button", { name: "Quarters" }).click();
  await expect.poll(width).toBe(10);
  expect(ada.url()).toContain("/projects/roadmap?zoom=quarter");
  await ada.reload();
  expect([await chosen(), await width()]).toEqual(["Quarters", 10]);
  await zoom.getByRole("button", { name: "Weeks" }).click();
  await expect.poll(width).toBe(90);

  // Signing in comes back to it too.
  const stranger = await chrome.newContext({ baseURL: app.url });
  const answer = await stranger.request.get("/projects/roadmap?zoom=week", { maxRedirects: 0 });
  expect(answer.headers()["location"]).toBe(`/login?next=${encodeURIComponent("/projects/roadmap?zoom=week")}`);
  await stranger.close();
});

test("a click on a bar opens the project", async () => {
  await ada.goto("/projects/roadmap");
  await bar("Fun run", written(20)).click();
  await ada.getByRole("heading", { name: `The project finishes on ${written(24)}` }).waitFor();
  expect(await ada.getByRole("heading", { level: 1 }).textContent()).toBe("Fun run");
});

test("on a phone the roadmap scrolls sideways inside itself and the page doesn't", async () => {
  await ada.setViewportSize(phone);
  await ada.goto("/projects/roadmap");
  await row("Spring fair").getByText("Off track").waitFor();
  const scrolling = await findSidewaysScrolling(ada);
  expect(scrolling).toHaveLength(1);
  expect(scrolling[0]).toMatch(/^<div class="[^"]*chart/);
});

test("the accent can be replaced in one place", async () => {
  await ada.goto("/projects/roadmap");
  await row("Spring fair").waitFor();
  await expectAccentToBeReplaceable(ada);
});
