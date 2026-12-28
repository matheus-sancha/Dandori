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

/** A milestone with its goals. */
const card = (page: Page, title: string) => page.getByRole("region", { name: title, exact: true });
const list = (page: Page, name: string) => page.getByRole("list", { name, exact: true }).getByRole("listitem");
const goal = (page: Page, milestone: string, statement: string) => list(page, `Goals of ${milestone}`).filter({ hasText: statement });
const task = (page: Page, milestone: string, title: string) => list(page, `Tasks of ${milestone}`).filter({ hasText: title });
const openMilestone = (page: Page, title: string) => card(page, title).getByRole("link", { name: title }).click();
const details = (page: Page, title = "") => page.getByRole("dialog", { name: title });
const section = (page: Page, name: string) => details(page).getByRole("region", { name });
const fact = (page: Page, name: string) => details(page).locator("dl > div").filter({ hasText: name }).locator("dd");
const close = (page: Page) => details(page).getByRole("button", { name: "Close" }).click();

test("the Lead adds a milestone with its goals, and it shows the day it falls on and then that it is reached", async () => {
  await ada.goto(`/projects/${project}/board`);
  await ada.getByRole("navigation", { name: "Project views" }).getByRole("link", { name: "Milestones" }).click();
  await ada.getByRole("heading", { name: "Nothing to work toward yet" }).waitFor();
  await ada.getByRole("button", { name: "Add a milestone" }).click();
  const form = details(ada, "Add a milestone");
  await form.getByLabel("Title").fill("Doors open");
  await form.getByLabel("Goal 1").fill("Raise enough for the playground");
  await form.getByRole("button", { name: "Another goal" }).click();
  await form.getByLabel("Goal 2").fill("Meet the neighbours");
  await form.getByRole("button", { name: "Another goal" }).click();
  await form.getByRole("button", { name: "Add milestone" }).click();
  await form.waitFor({ state: "detached" });
  for (const statement of ["Raise enough for the playground", "Meet the neighbours"]) await goal(ada, "Doors open", statement).waitFor();
  expect(await card(ada, "Doors open").getByRole("listitem").count()).toBe(2);
  await card(ada, "Doors open").getByText("No date yet").waitFor();

  await openMilestone(ada, "Doors open");
  await section(ada, "Goals").getByText("Raise enough for the playground").waitFor();
  await details(ada).getByText("No task leads to it yet.").waitFor();
  expect(await fact(ada, "Falls on").count()).toBe(0);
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
  await card(ada, "Doors open").getByText("Planned for 04/06/98").waitFor();

  await openMilestone(ada, "Doors open");
  await section(ada, "Waits on").getByRole("link", { name: "Book the hall" }).click();
  await details(ada, "Book the hall").getByLabel("Status").selectOption("Completed");
  await close(ada);
  await card(ada, "Doors open").getByText("Reached").waitFor();
});

test("a milestone that nothing leads to yet shows its deadline, and never today", async () => {
  await run("insert into dandori.tasks (project_id, title, duration, deadline) values ($1, 'Doors open', 0, '2098-07-07')", [project]);
  await ada.goto(screen);
  await card(ada, "Doors open").getByText("Deadline 07/07/98").waitFor();
  await card(ada, "Doors open").getByText("No task leads to it yet").waitFor();
  await openMilestone(ada, "Doors open");
  await details(ada).getByText("so it falls on its deadline").waitFor();
  expect(await fact(ada, "Falls on").textContent()).toBe("07/07/98");
  await section(ada, "Waits on").getByLabel("Add a task it waits on").selectOption("Book the hall");
  await expect.poll(() => fact(ada, "Falls on").textContent()).toBe("03/06/98");
  await close(ada);
  await card(ada, "Doors open").getByText("Planned for 03/06/98").waitFor();
  await card(ada, "Doors open").getByText("Deadline 07/07/98").waitFor();
});

test("the Lead adds tasks on a milestone's card and links one that exists, and it is reached when they are done", async () => {
  await run("insert into dandori.tasks (project_id, title, duration) values ($1, 'Doors open', 0)", [project]);
  await ada.goto(screen);
  await card(ada, "Doors open").getByText("No date yet").waitFor();
  await ada.getByRole("button", { name: "Add a task to Doors open" }).click();
  const form = ada.getByRole("form", { name: "Add a task to Doors open" });
  await form.getByRole("button", { name: "Add task" }).click();
  await form.getByRole("alert").waitFor();
  await form.getByLabel("Task", { exact: true }).fill("Print the posters");
  await form.getByLabel("Days").fill("5");
  await form.getByLabel("Assign to").selectOption("Grace Hopper");
  await form.getByRole("button", { name: "Add task" }).click();
  await task(ada, "Doors open", "Print the posters").getByText("05/06/98").waitFor();
  await task(ada, "Doors open", "Print the posters").getByRole("img", { name: "Assigned to Grace Hopper" }).waitFor();
  await card(ada, "Doors open").getByText("Planned for 05/06/98").waitFor();
  // Open and empty, for the next one.
  await expect.poll(() => form.getByLabel("Task", { exact: true }).inputValue()).toBe("");

  await form.getByLabel("Link a task that exists").selectOption("Book the hall");
  await task(ada, "Doors open", "Book the hall").waitFor();
  // Nobody holds it, and nothing there looks like a button to change that.
  expect(await task(ada, "Doors open", "Book the hall").getByRole("img").count()).toBe(0);
  await form.getByRole("button", { name: "Close" }).click();
  await card(ada, "Doors open").getByText("0 of 2 done").waitFor();
  await ada.getByRole("button", { name: "Complete Print the posters" }).click();
  await card(ada, "Doors open").getByText("1 of 2 done").waitFor();
  await ada.getByRole("button", { name: "Complete Book the hall" }).click();
  await card(ada, "Doors open").getByText("Reached").waitFor();

  await task(ada, "Doors open", "Book the hall").getByRole("link").click();
  await details(ada, "Book the hall").waitFor();
});

test("the Lead adds a goal to a milestone, moves it to another one and removes it, and its milestone stays", async () => {
  await addReachableMilestone();
  await run("insert into dandori.tasks (project_id, title, duration, deadline) values ($1, 'Lights out', 0, '2098-06-20')", [project]);
  await ada.goto(screen);
  await ada.getByRole("button", { name: "Add a goal to Doors open" }).click();
  const added = ada.getByRole("form", { name: "Add a goal to Doors open" });
  await added.getByLabel("Goal").fill("Sell every cake");
  await added.getByRole("button", { name: "Add goal" }).click();
  await goal(ada, "Doors open", "Sell every cake").waitFor();
  await added.waitFor({ state: "detached" });

  await ada.getByRole("button", { name: "Change the goal Raise enough" }).click();
  const form = ada.getByRole("form", { name: "Change the goal" });
  await form.getByLabel("Goal", { exact: true }).fill("  ");
  await form.getByRole("button", { name: "Save" }).click();
  await form.getByRole("alert").waitFor();
  await form.getByLabel("Goal", { exact: true }).fill("Meet the neighbours");
  await form.getByLabel("Reached at").selectOption("Lights out");
  await form.getByRole("button", { name: "Save" }).click();
  await goal(ada, "Lights out", "Meet the neighbours").waitFor();
  await form.waitFor({ state: "detached" });

  await ada.getByRole("button", { name: "Change the goal Meet" }).click();
  await form.getByRole("button", { name: "Remove the goal" }).click();
  await details(ada, "Remove the goal").getByRole("button", { name: "Remove" }).click();
  await ada.getByText("Meet the neighbours").waitFor({ state: "detached" });
  await card(ada, "Lights out").waitFor();
});

test("a Member reads the milestones and goals and can't change them", async () => {
  await grace.goto(screen);
  await grace.getByText("The project’s Lead adds the milestones and goals.").waitFor();
  const controls = (within: ReturnType<Page["locator"]>) => within.locator("input, select, textarea").count();
  expect(await grace.locator("main").getByRole("button").count()).toBe(0);
  await addReachableMilestone();
  await grace.reload();
  await goal(grace, "Doors open", "Raise enough for the playground").waitFor();
  await task(grace, "Doors open", "Book the hall").waitFor();
  await card(grace, "Doors open").getByText("Planned for 03/06/98").waitFor();
  expect(await grace.locator("main").getByRole("button").count()).toBe(0);
  await openMilestone(grace, "Doors open");
  await expect.poll(() => fact(grace, "Falls on").textContent()).toBe("03/06/98");
  expect(await controls(details(grace))).toBe(0);
});

test("an open milestone asks nothing that only a task has, and isn't on the Board", async () => {
  await addReachableMilestone();
  await ada.goto(screen);
  await openMilestone(ada, "Doors open");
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
  const hall = ada.getByRole("link", { name: "Book the hall" });
  await hall.click();
  const setDeadline = async (day: string) => {
    await details(ada).getByLabel("Deadline").fill(day);
    await ada.keyboard.press("Enter");
  };
  await setDeadline("2098-06-02");
  await details(ada).getByText("Late, deadline 02/06/98").waitFor();
  expect(await fact(ada, "Due").textContent()).toBe("03/06/98");
  await close(ada);
  await hall.getByText("Late, deadline 02/06/98").waitFor();
  await hall.getByRole("img", { name: "Deadline" }).waitFor();

  await hall.click();
  await setDeadline("2098-06-03");
  await details(ada).getByText("Late, deadline").waitFor({ state: "detached" });

  await run("update dandori.tasks set deadline = '2098-06-02' where project_id = $1 and duration = 0", [project]);
  await ada.goto(screen);
  await card(ada, "Doors open").getByText("Planned for 03/06/98").waitFor();
  await card(ada, "Doors open").getByText("Late, deadline 02/06/98").waitFor();
});

test("on a phone nothing scrolls sideways, and each goal has its pencil beside it", async () => {
  await addReachableMilestone();
  await ada.setViewportSize(phone);
  await ada.goto(screen);
  const pencil = ada.getByRole("button", { name: "Change the goal" });
  const statement = (await card(ada, "Doors open").getByText("Raise enough for the playground").boundingBox())!;
  const { x, y } = (await pencil.boundingBox())!;
  expect(x).toBeGreaterThanOrEqual(statement.x + statement.width);
  expect(y).toBeLessThan(statement.y + statement.height);
  await pencil.click();
  await ada.getByRole("form", { name: "Change the goal" }).waitFor();
  await ada.getByRole("button", { name: "Add a task" }).click();
  await ada.getByRole("form", { name: "Add a task" }).waitFor();
  expect(await findSidewaysScrolling(ada)).toEqual([]);
  await ada.getByRole("button", { name: "Add a milestone" }).click();
  await details(ada, "Add a milestone").waitFor();
  expect(await findSidewaysScrolling(ada)).toEqual([]);
});

test("the accent can be replaced in one place", async () => {
  await addReachableMilestone();
  await ada.goto(screen);
  await ada.getByRole("button", { name: "Change the goal" }).click();
  await expectAccentToBeReplaceable(ada);
});
