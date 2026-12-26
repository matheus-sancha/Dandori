import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { addDays } from "../src/schedule.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* The search box in the header. Ada is in the Spring fair and the Playground, and not in the Garden, which is Grace's. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let session: Awaited<ReturnType<typeof signIn>>;
let ada: Page;
let fair: string;
let playground: string;
let garden: string;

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
  ada = await chrome.newPage({ baseURL: app.url, storageState: session, viewport: { width: 1280, height: 900 } });
  await run("truncate dandori.projects cascade");
  fair = await addProject("Spring fair", "ada-l");
  playground = await addProject("Playground", "grace-h", "ada-l");
  garden = await addProject("Garden", "grace-h");
  return () => ada.context().close();
});

const run = (text: string, values: unknown[] = []) => query(database.url, text, values);

async function addProject(name: string, lead: string, member?: string): Promise<string> {
  const [{ id }] = (await run("insert into dandori.projects (name, start_date) values ($1, '2026-01-05') returning id", [name])) as [{ id: string }];
  await run(
    `insert into dandori.memberships (project_id, person_id, role)
     select $1, id, case github_login when $2 then 'Lead' else 'Member' end from dandori.people where github_login in ($2, $3)`,
    [id, lead, member],
  );
  return id;
}

async function addTask(project: string, title: string, status = "Not Started", duration = 1): Promise<string> {
  const [{ id }] = (await run(
    `insert into dandori.tasks (project_id, title, status, duration, actual_start, actual_finish)
     values ($1, $2, $3, $4, case when $3 in ('On Going', 'Completed') then date '2026-01-05' end, case when $3 = 'Completed' then date '2026-01-05' end)
     returning id`,
    [project, title, status, duration],
  )) as [{ id: string }];
  return id;
}

const box = (page = ada) => page.getByRole("searchbox", { name: "Search tasks" });
const results = (page = ada) => page.getByRole("list", { name: "Tasks found" }).getByRole("link");
/** The titles that a search finds, in order. */
async function search(text: string): Promise<string[]> {
  const answer = await ada.request.get(`/search?${new URLSearchParams({ title: text })}`);
  return ((await answer.json()) as { tasks: { title: string }[] }).tasks.map(({ title }) => title);
}

test("part of a title finds the task, in any case and with or without accents", async () => {
  await addTask(fair, "Reservar o salão São João");
  await addTask(playground, "Book the café");
  await addTask(fair, "Give 100% of the prizes");
  for (const text of ["SALÃO", "salao", "sao joao", "São", " o sal "]) expect(await search(text), text).toEqual(["Reservar o salão São João"]);
  // The same letter can also be written as a letter and an accent that are two characters.
  for (const text of ["café", "CAFE", "cafe\u0301", "ok the"]) expect(await search(text), text).toEqual(["Book the café"]);
  expect(await search("100%")).toEqual(["Give 100% of the prizes"]);
  for (const text of ["%", "_"]) expect(await search(text), text).toEqual(text === "%" ? ["Give 100% of the prizes"] : []);
  for (const text of ["", "  "]) expect(await search(text), text).toEqual([]);
});

test("open tasks come before Completed and Cancelled ones, and of those the ones that start with the text", async () => {
  await addTask(fair, "Posters: pick the colours", "Completed");
  await addTask(fair, "Posters: ask for a loan", "Cancelled");
  await addTask(fair, "Print the posters", "On Going");
  await addTask(playground, "Posters on the gate", "Paused");
  await addTask(playground, "Hang the posters");
  expect(await search("poster")).toEqual([
    "Posters on the gate",
    "Hang the posters",
    "Print the posters",
    "Posters: ask for a loan",
    "Posters: pick the colours",
  ]);
});

test("nobody finds tasks of a project they aren't in, or without signing in", async () => {
  await addTask(garden, "Plant the roses");
  expect(await search("roses")).toEqual([]);
  const stranger = await chrome.newContext({ baseURL: app.url });
  expect((await stranger.request.get("/search?title=roses")).status()).toBe(401);
  await stranger.close();
});

test("a repeat is found from its date on, also when nobody opened its project yet", async () => {
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  await run(
    `with recurrence as (
       insert into dandori.recurrences (project_id, every, unit, weekdays, starts_on, next_on, created_by)
       select $1, 1, 'day', '{}', $2, $3, id from dandori.people where github_login = 'ada-l' returning id)
     insert into dandori.tasks (project_id, title, status, actual_start, actual_finish, recurrence_id, repeats_on)
     select $1, 'Water the plants', 'Completed', $2, $2, id, $2 from recurrence`,
    [fair, addDays(today, -1), today],
  );
  expect(await search("plants")).toEqual(["Water the plants", "Water the plants"]);
});

test("the box finds tasks while someone types, and a click opens one's details from any page", async () => {
  await addTask(fair, "Print the posters", "On Going");
  const opening = await addTask(playground, "Opening day", "Not Started", 0);
  await addTask(playground, "Hang the posters", "Completed");
  await ada.goto("/activity");
  await box().pressSequentially("post");
  await expect.poll(() => results().allInnerTexts()).toEqual(["Print the posters\nSpring fair · On Going", "Hang the posters\nPlayground · Completed"]);
  await results().first().click();
  await ada.getByRole("dialog", { name: "Print the posters" }).waitFor();
  expect(new URL(ada.url()).pathname).toBe(`/projects/${fair}/board`);
  expect(await results().count()).toBe(0);
  expect(await box().inputValue()).toBe("");
  await ada.getByRole("dialog").getByRole("button", { name: "Close" }).click();

  // A milestone isn't on the Board, but opens over it too.
  await box().fill("opening");
  await results().getByText("Opening day").click();
  await ada.getByRole("dialog", { name: "Opening day" }).waitFor();
  expect(ada.url()).toContain(`/projects/${playground}/board?task=${opening}`);
});

test("the keyboard moves through the results and opens one", async () => {
  await addTask(fair, "Posters for the gate");
  await addTask(fair, "Posters for the hall");
  await ada.goto("/projects");
  await box().focus();
  await ada.keyboard.type("posters");
  await expect.poll(() => results().count()).toBe(2);
  const focused = () => ada.evaluate(() => (document.activeElement as HTMLElement).innerText || document.activeElement!.tagName);
  const steps = [["ArrowDown", "gate"], ["ArrowDown", "hall"], ["ArrowDown", "hall"], ["ArrowUp", "gate"], ["ArrowUp", "INPUT"], ["ArrowUp", "INPUT"]] as const;
  for (const [key, place] of steps) {
    await ada.keyboard.press(key);
    expect(await focused(), key).toContain(place);
  }
  await ada.keyboard.press("ArrowDown");
  await ada.keyboard.press("ArrowDown");
  await ada.keyboard.press("Enter");
  await ada.getByRole("dialog", { name: "Posters for the hall" }).waitFor();
  await ada.getByRole("dialog").getByRole("button", { name: "Close" }).click();

  // Enter in the box opens the first one, and Escape closes the results.
  await box().fill("posters");
  await expect.poll(() => results().count()).toBe(2);
  await ada.keyboard.press("Escape");
  expect(await results().count()).toBe(0);
  expect(await box().inputValue()).toBe("");
  await box().fill("posters");
  await expect.poll(() => results().count()).toBe(2);
  await ada.keyboard.press("Enter");
  await ada.getByRole("dialog", { name: "Posters for the gate" }).waitFor();
});

test("the box says when nothing matches, when there is more, and when the search failed", async () => {
  await run("insert into dandori.tasks (project_id, title) select $1, 'Stand ' || lpad(number::text, 2, '0') from generate_series(1, 21) as number", [fair]);
  await ada.goto("/projects");
  await box().fill("lemonade");
  await ada.getByText("No task has “lemonade” in its title.").waitFor();
  await box().fill("stand");
  await expect.poll(() => results().count()).toBe(20);
  await ada.getByText("There are more. Type more of the title to find them.").waitFor();
  await ada.getByRole("heading", { level: 1, name: "Projects" }).click();
  expect(await results().count()).toBe(0);
  expect(await box().inputValue()).toBe("stand");

  await ada.route("**/search?*", (route) => route.abort());
  await box().fill("stand 0");
  await ada.getByText("The search didn’t work. Reload the page and try again.").waitFor();
});

test("on a phone the search opens from an icon and fills the screen", async () => {
  await addTask(fair, "Posters for the gate and for every other place that people walk past on their way in");
  await ada.setViewportSize(phone);
  await ada.goto("/projects");
  expect(await box().isVisible()).toBe(false);
  const opener = ada.getByRole("button", { name: "Search tasks" });
  await opener.click();
  expect(await box().evaluate((input) => input === document.activeElement)).toBe(true);
  await ada.keyboard.type("posters");
  await results().first().waitFor();
  // Nothing of the page is left to tap, in any corner.
  const corners = [[1, 1], [399, 1], [1, 799], [399, 799]] as const;
  for (const [x, y] of corners) {
    expect(await ada.evaluate(([x, y]) => document.elementFromPoint(x, y)!.closest("[role=search]") !== null, [x, y] as const)).toBe(true);
  }
  expect(await findSidewaysScrolling(ada)).toEqual([]);

  await ada.getByRole("button", { name: "Close the search" }).click();
  expect(await box().isVisible()).toBe(false);
  expect(await opener.evaluate((button) => button === document.activeElement)).toBe(true);
  await opener.click();
  await ada.keyboard.type("posters");
  await results().first().click();
  await ada.getByRole("dialog", { name: /^Posters for the gate/ }).waitFor();
  expect(await box().isVisible()).toBe(false);
});

test("replacing the accent leaves none of the old one in the results", async () => {
  await addTask(fair, "Print the posters", "On Going");
  await ada.goto("/projects");
  await box().fill("posters");
  await results().first().waitFor();
  await expectAccentToBeReplaceable(ada);
});
