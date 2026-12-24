import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* Milestones, goals and deadlines on the screens, in a project that starts far enough ahead to know its dates. */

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
}, 30_000);

afterAll(async () => {
  await chrome.close();
  app.stop();
  await database.drop();
});

/** The hall is June 1 to 3. */
beforeEach(async () => {
  [ada, grace] = (await Promise.all(sessions.map((storageState) => chrome.newPage({ baseURL: app.url, storageState })))) as [Page, Page];
  [{ id: project }] = (await run("insert into dandori.projects (name, start_date) values ('Spring fair', '2098-06-01') returning id")) as [{ id: string }];
  await run(
    `insert into dandori.memberships (project_id, person_id, role)
     select $1, id, case github_login when 'ada-l' then 'Lead' else 'Member' end from dandori.people`,
    [project],
  );
  await run("insert into dandori.tasks (project_id, title, duration) values ($1, 'Book the hall', 3)", [project]);
  screen = `/projects/${project}/milestones`;
  return () => Promise.all([ada, grace].map((page) => page.context().close()));
});

const run = (text: string, values: unknown[] = []) => query(database.url, text, values);

/** Adds a milestone that waits on the hall, with a goal. */
async function addReachableMilestone() {
  await run("insert into dandori.tasks (project_id, title, duration) values ($1, 'Doors open', 0)", [project]);
  await run(
    `insert into dandori.dependencies (project_id, predecessor_id, successor_id, type)
     select $1, hall.id, doors.id, 'Finish to Start' from dandori.tasks as hall, dandori.tasks as doors
     where hall.project_id = $1 and doors.project_id = $1 and hall.title = 'Book the hall' and doors.title = 'Doors open'`,
    [project],
  );
  await run(
    `insert into dandori.goals (project_id, milestone_id, statement)
     select $1, id, 'Raise enough for the playground' from dandori.tasks where project_id = $1 and title = 'Doors open'`,
    [project],
  );
}

type List = "Goals" | "Milestones";
const row = (page: Page, list: List, text: string) =>
  page.getByRole("region", { name: list, exact: true }).getByRole("listitem").filter({ hasText: text });
const details = (page: Page, title = "") => page.getByRole("dialog", { name: title });
const section = (page: Page, name: string) => details(page).getByRole("region", { name });
const fact = (page: Page, name: string) => details(page).locator("dl > div").filter({ hasText: name }).locator("dd");
const close = (page: Page) => details(page).getByRole("button", { name: "Close" }).click();

test("the Lead adds a milestone and a goal, and both show the day it falls on and then that it is reached", async () => {
  await ada.goto(`/projects/${project}/board`);
  await ada.getByRole("navigation", { name: "Project views" }).getByRole("link", { name: "Milestones" }).click();
  await ada.getByRole("heading", { name: "Nothing to work toward yet" }).waitFor();
  await ada.getByLabel("Title").fill("Doors open");
  await ada.getByRole("button", { name: "Add milestone" }).click();
  await row(ada, "Milestones", "Doors open").filter({ hasText: "01/06/98" }).waitFor();
  await expect.poll(() => ada.getByLabel("Title").inputValue()).toBe("");
  await ada.getByLabel("New goal").fill("Raise enough for the playground");
  await ada.getByRole("button", { name: "Add goal" }).click();
  await row(ada, "Goals", "Raise enough for the playground").waitFor();

  await row(ada, "Milestones", "Doors open").getByRole("link").click();
  await section(ada, "Goals").getByText("Raise enough for the playground").waitFor();
  await section(ada, "Waits on").getByLabel("Add a task it waits on").selectOption("Book the hall");
  await expect.poll(() => fact(ada, "Falls on").textContent()).toBe("03/06/98");
  await section(ada, "Waits on").getByRole("button", { name: "Change the link with Book the hall" }).click();
  // It always waits for the hall to finish, so only the delay can change.
  expect(await section(ada, "Waits on").getByLabel("Type").count()).toBe(0);
  await section(ada, "Waits on").getByLabel("Delay in days").fill("1");
  await section(ada, "Waits on").getByRole("button", { name: "Save" }).click();
  await expect.poll(() => fact(ada, "Falls on").textContent()).toBe("04/06/98");
  await section(ada, "Waits on").getByRole("link", { name: "Book the hall" }).click();
  await details(ada, "Book the hall").waitFor();
  await close(ada);
  for (const list of ["Milestones", "Goals"] as const) await row(ada, list, "Doors open").filter({ hasText: "04/06/98" }).waitFor();

  await row(ada, "Milestones", "Doors open").getByRole("link").click();
  await section(ada, "Waits on").getByRole("link", { name: "Book the hall" }).click();
  await details(ada, "Book the hall").getByLabel("Status").selectOption("Completed");
  await close(ada);
  for (const list of ["Milestones", "Goals"] as const) await row(ada, list, "Doors open").filter({ hasText: "Reached" }).waitFor();
});

test("the Lead changes and removes a goal, and its milestone stays", async () => {
  await addReachableMilestone();
  await run("insert into dandori.tasks (project_id, title, duration, earliest_start) values ($1, 'Lights out', 0, '2098-06-20')", [project]);
  await ada.goto(screen);
  await ada.getByRole("button", { name: "Change the goal Raise enough" }).click();
  const form = ada.getByRole("form", { name: "Change the goal" });
  await form.getByLabel("Goal", { exact: true }).fill("  ");
  await form.getByRole("button", { name: "Save" }).click();
  await form.getByRole("alert").waitFor();
  await form.getByLabel("Goal", { exact: true }).fill("Meet the neighbours");
  await form.getByLabel("Reached at").selectOption("Lights out");
  await form.getByRole("button", { name: "Save" }).click();
  await row(ada, "Goals", "Meet the neighbours").filter({ hasText: "20/06/98" }).waitFor();
  await form.waitFor({ state: "detached" });

  await ada.getByRole("button", { name: "Change the goal Meet" }).click();
  await form.getByRole("button", { name: "Remove the goal" }).click();
  await details(ada, "Remove the goal").getByRole("button", { name: "Remove" }).click();
  await row(ada, "Goals", "Meet the neighbours").waitFor({ state: "detached" });
  await row(ada, "Milestones", "Lights out").waitFor();
});

test("a Member reads the milestones and goals and can't change them", async () => {
  await grace.goto(screen);
  await grace.getByText("The project’s Lead adds the milestones and goals.").waitFor();
  const controls = (within: ReturnType<Page["locator"]>) => within.locator("input, select, textarea").count();
  expect(await controls(grace.locator("main"))).toBe(0);
  await addReachableMilestone();
  await grace.reload();
  await row(grace, "Goals", "Raise enough for the playground").filter({ hasText: "03/06/98" }).waitFor();
  expect(await controls(grace.locator("main"))).toBe(0);
  expect(await grace.getByRole("button", { name: "Change the goal" }).count()).toBe(0);
  await row(grace, "Milestones", "Doors open").getByRole("link").click();
  await expect.poll(() => fact(grace, "Falls on").textContent()).toBe("03/06/98");
  expect(await controls(details(grace))).toBe(0);
});

test("an open milestone asks nothing that only a task has, and isn't on the Board", async () => {
  await addReachableMilestone();
  await ada.goto(screen);
  await row(ada, "Milestones", "Doors open").getByRole("link").click();
  await details(ada).getByLabel("Deadline").waitFor();
  for (const label of ["Duration in days", "Progress", "Priority"]) expect(await details(ada).getByLabel(label).count()).toBe(0);
  for (const words of [/assign/i, /subtask/i]) expect(await details(ada).getByText(words).count()).toBe(0);
  expect(await details(ada).getByLabel("Status").locator("option").allTextContents()).toEqual(["Not Started", "Cancelled"]);

  await ada.goto(`/projects/${project}/board`);
  await ada.getByRole("link", { name: "Book the hall" }).waitFor();
  expect(await ada.getByRole("link", { name: "Doors open" }).count()).toBe(0);
});

test("a deadline before the planned finish shows Late, and moves no date", async () => {
  await addReachableMilestone();
  await ada.goto(`/projects/${project}/board`);
  const card = ada.getByRole("link", { name: "Book the hall" });
  await card.click();
  const setDeadline = async (day: string) => {
    await details(ada).getByLabel("Deadline").fill(day);
    await ada.keyboard.press("Enter");
  };
  await setDeadline("2098-06-02");
  await details(ada).getByText("Late, deadline 02/06/98").waitFor();
  expect(await fact(ada, "Due").textContent()).toBe("03/06/98");
  await close(ada);
  await card.getByText("Late, deadline 02/06/98").waitFor();
  await card.getByText("03/06/98").waitFor();

  await card.click();
  await setDeadline("2098-06-03");
  await details(ada).getByText("Late, deadline").waitFor({ state: "detached" });

  await run("update dandori.tasks set deadline = '2098-06-02' where project_id = $1 and duration = 0", [project]);
  await ada.goto(screen);
  for (const list of ["Milestones", "Goals"] as const) {
    await row(ada, list, "Doors open").filter({ hasText: "03/06/98" }).getByText("Late, deadline 02/06/98").waitFor();
  }
});

test("on a phone nothing scrolls sideways, and each goal has its pencil beside it", async () => {
  await addReachableMilestone();
  await run("update dandori.tasks set status = 'Completed', actual_finish = '2026-06-01' where project_id = $1 and duration = 0", [project]);
  await ada.setViewportSize(phone);
  await ada.goto(screen);
  const pencil = ada.getByRole("button", { name: "Change the goal" });
  const reached = (await row(ada, "Goals", "Doors open").getByText("Reached 01/06/26").boundingBox())!;
  const { x, y } = (await pencil.boundingBox())!;
  expect(x).toBeGreaterThan(reached.x + reached.width);
  expect(y).toBeLessThan(reached.y + reached.height);
  await pencil.click();
  await ada.getByRole("form", { name: "Change the goal" }).waitFor();
  expect(await findSidewaysScrolling(ada)).toEqual([]);
});

test("the accent can be replaced in one place", async () => {
  await addReachableMilestone();
  await ada.goto(screen);
  await ada.getByRole("button", { name: "Change the goal" }).click();
  await expectAccentToBeReplaceable(ada);
});
