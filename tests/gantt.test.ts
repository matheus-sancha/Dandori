import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* The Gantt, in a project that starts far enough ahead to know its dates. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let session: Awaited<ReturnType<typeof signIn>>;
let page: Page;
let project: string;
let gantt: string;

beforeAll(async () => {
  database = await createDatabase();
  await migrate(database.url);
  app = await startApp({ ...inject("appSettings"), DATABASE_URL: database.url, ALLOWED_GITHUB_ACCOUNTS: "ada-l" });
  chrome = await launchChrome();
  session = await signIn(chrome, app.url, "ada-l");
}, 30_000);

afterAll(async () => {
  await chrome.close();
  app.stop();
  await database.drop();
});

/** The hall is June 1 to 3, the posters June 4 to 5, the food June 1 and the fair June 6. */
beforeEach(async () => {
  page = await chrome.newPage({ baseURL: app.url, storageState: session, viewport: { width: 1280, height: 800 } });
  [{ id: project }] = (await run("insert into dandori.projects (name, start_date) values ('Spring fair', '2098-06-01') returning id")) as [{ id: string }];
  await run("insert into dandori.memberships (project_id, person_id, role) select $1, id, 'Lead' from dandori.people where github_login = 'ada-l'", [project]);
  await run(
    `insert into dandori.tasks (project_id, title, duration, progress, status, created_at)
     select $1, title, duration, progress, status, now() + place * interval '1 second'
     from (values (1, 'Open the fair', 1, 0, 'Not Started'), (2, 'Book the hall', 3, 40, 'Not Started'), (3, 'Order the food', 1, 0, 'Not Started'),
                  (4, 'Print the posters', 2, 0, 'Not Started'), (5, 'Hire a clown', 9, 0, 'Cancelled')) as task (place, title, duration, progress, status)`,
    [project],
  );
  await link("Book the hall", "Print the posters");
  await link("Print the posters", "Open the fair");
  await link("Order the food", "Open the fair");
  gantt = `/projects/${project}/gantt`;
  return () => page.context().close();
});

const run = (text: string, values: unknown[] = []) => query(database.url, text, values);
const link = (first: string, second: string, type = "Finish to Start") =>
  run(
    `insert into dandori.dependencies (project_id, predecessor_id, successor_id, type)
     select $1, first.id, second.id, $4 from dandori.tasks as first, dandori.tasks as second
     where first.project_id = $1 and second.project_id = $1 and first.title = $2 and second.title = $3`,
    [project, first, second, type],
  );

const rows = () => page.locator("li").filter({ has: page.getByRole("img", { name: /\d\d\/\d\d\/\d\d/ }) });
const row = (title: string) => page.getByRole("link", { name: title });
const bar = (title: string) => row(title).getByRole("img", { name: /\d\d\/\d\d\/\d\d/ });
/** The lines between bars, as opposed to the heads of their arrows. */
const lines = (isCritical: boolean) => page.locator(`svg path[marker-end][data-critical="${isCritical}"]`);
const criticalPath = () => page.getByRole("switch", { name: "Critical path" });
const allLinks = () => page.getByRole("switch", { name: "All links" });

/** The colour of a line, and where it starts and ends in the window. */
const readLine = (line: ReturnType<Page["locator"]>) =>
  line.evaluate((line) => {
    const path = line as SVGPathElement;
    const [start, end] = [0, path.getTotalLength()].map((length) => path.getPointAtLength(length).matrixTransform(path.getScreenCTM()!));
    return { color: getComputedStyle(path).stroke, start: { x: start!.x, y: start!.y }, end: { x: end!.x, y: end!.y } };
  });

const colorOf = (locator: ReturnType<Page["locator"]>) => locator.evaluate((element) => getComputedStyle(element).backgroundColor);

/** Where something starts, from the left of the window, and how wide it is. */
async function measure(locator: ReturnType<Page["locator"]>) {
  const { x, width } = (await locator.boundingBox())!;
  return { x, width };
}

test("every task that isn't Cancelled has a bar, in the order they start, that says its dates and slack", async () => {
  await page.goto(`/projects/${project}/board`);
  await page.getByRole("navigation", { name: "Project views" }).getByRole("link", { name: "Gantt" }).click();
  await page.waitForURL(gantt);
  await bar("Book the hall").waitFor();
  const titles = await rows().evaluateAll((rows) => rows.map((row) => row.querySelector("[role=img][title*='/']")!.getAttribute("title")));
  expect(titles).toEqual([
    "01/06/98, Not Started, 4 days of slack",
    "01/06/98 to 03/06/98, Not Started, 40% done, no slack, so a delay moves the end of the project",
    "04/06/98 to 05/06/98, Not Started, no slack, so a delay moves the end of the project",
    "06/06/98, Not Started, no slack, so a delay moves the end of the project",
  ]);
  expect(await page.getByText("Hire a clown").count()).toBe(0);
  const { width } = await measure(bar("Book the hall"));
  expect((await measure(bar("Book the hall").locator("span"))).width).toBeCloseTo(width * 0.4, 0);
});

test("bars start and end on their dates, in days, weeks and months", async () => {
  await page.goto(gantt);
  const zoom = (name: string) => page.getByRole("button", { name });
  // June 1, 2098 is a Sunday, so its week starts on May 26.
  for (const [name, column, daysToHall, columnDays] of [["Days", "01/06", 0, 1], ["Weeks", "26/05/98", 6, 7], ["Months", "June 2098", 0, 30]] as const) {
    await zoom(name).click();
    const label = page.getByText(column, { exact: true });
    await label.waitFor();
    expect(await zoom(name).getAttribute("aria-pressed")).toBe("true");
    const next = page.getByText({ Days: "02/06", Weeks: "02/06/98", Months: "July 2098" }[name], { exact: true });
    const start = (await measure(label)).x;
    const day = ((await measure(next)).x - start) / columnDays;
    const [hall, posters] = await Promise.all([measure(bar("Book the hall")), measure(bar("Print the posters"))]);
    expect(hall.x - start).toBeCloseTo(daysToHall * day, 0);
    expect(hall.width).toBeCloseTo(3 * day, 0);
    expect(posters.x - hall.x).toBeCloseTo(3 * day, 0);
    expect(posters.width).toBeCloseTo(2 * day, 0);
  }
  await page.reload();
  expect(await zoom("Months").getAttribute("aria-pressed")).toBe("true");
});

test("the critical path is marked on bars and links, and can be turned off, and all other links on", async () => {
  await page.goto(gantt);
  await expect.poll(() => lines(true).count()).toBe(2);
  expect(await lines(false).count()).toBe(0);
  const marked = () => page.locator('[role="img"][data-critical="true"]').count();
  expect(await marked()).toBe(3);
  expect(await bar("Order the food").getAttribute("data-critical")).toBe("false");
  const critical = await colorOf(bar("Print the posters"));
  const meaning = page.getByText("Critical path: a delay here moves the end of the project");
  await meaning.waitFor();

  await allLinks().click();
  await expect.poll(() => lines(false).count()).toBe(1);
  expect(await lines(true).count()).toBe(2);
  expect((await readLine(lines(true).first())).color).not.toBe((await readLine(lines(false).first())).color);

  await criticalPath().click();
  await expect.poll(() => lines(false).count()).toBe(3);
  expect([await lines(true).count(), await marked()]).toEqual([0, 0]);
  expect(await colorOf(bar("Print the posters"))).not.toBe(critical);
  expect(await meaning.count()).toBe(0);
  await allLinks().click();
  await expect.poll(() => lines(false).count()).toBe(0);
});

test("a link leads from one bar to the other, also between the first bars of the time line", async () => {
  await run("delete from dandori.dependencies where project_id = $1", [project]);
  await link("Book the hall", "Print the posters");
  await link("Order the food", "Book the hall", "Start to Start");
  await page.goto(`${gantt}?zoom=day&links=all`);
  await expect.poll(() => page.locator("svg path[marker-end]").count()).toBe(2);
  const box = async (title: string) => (await bar(title).boundingBox())!;
  const [food, hall, posters] = [await box("Order the food"), await box("Book the hall"), await box("Print the posters")];
  const near = ({ x, y }: { x: number; y: number }) => ({ x: expect.closeTo(x, 0), y: expect.closeTo(y, 0) });
  const middle = ({ y, height }: { y: number; height: number }) => y + height / 2;

  const found = await Promise.all((await page.locator("svg path[marker-end]").all()).map(readLine));
  expect(found).toContainEqual(expect.objectContaining({ start: near({ x: hall.x + hall.width, y: middle(hall) }), end: near({ x: posters.x + 6, y: posters.y }) }));
  expect(found).toContainEqual(expect.objectContaining({ start: near({ x: food.x, y: middle(food) }), end: near({ x: hall.x, y: middle(hall) }) }));
  // It goes around the start of the first bar, and stays on the time line.
  const names = (await page.getByText("Book the hall").locator("..").boundingBox())!;
  const [left] = await page.locator("svg path[marker-end]").evaluateAll((lines) => lines.map((line) => line.getBoundingClientRect().left).sort((a, b) => a - b));
  expect(left).toBeGreaterThan(names.x + names.width);
});

test("a milestone is a diamond in the middle of its day, after the tasks of that day, and can be on the critical path", async () => {
  await run("delete from dandori.dependencies where project_id = $1", [project]);
  await run("update dandori.tasks set earliest_start = '2098-06-03' where project_id = $1 and title = 'Order the food'", [project]);
  // Added before every task, so only the rule puts it after them.
  await run(
    `insert into dandori.tasks (project_id, title, duration, deadline, created_at)
     values ($1, 'Hall is ready', 0, '2098-06-02', '2026-01-01')`,
    [project],
  );
  await link("Book the hall", "Hall is ready");
  await link("Hall is ready", "Print the posters");
  await page.goto(`${gantt}?zoom=day`);
  await bar("Hall is ready").waitFor();
  expect(await bar("Hall is ready").getAttribute("title")).toBe(
    "03/06/98, milestone not reached yet, late, deadline 02/06/98, no slack, so a delay moves the end of the project",
  );
  const starts = await rows().evaluateAll((rows) => rows.map((row) => row.querySelector("[role=img][title*='/']")!.getAttribute("title")!.slice(0, 20)));
  expect(starts).toEqual(["01/06/98, Not Starte", "01/06/98 to 03/06/98", "03/06/98, Not Starte", "03/06/98, milestone ", "04/06/98 to 05/06/98"]);

  const [hall, diamond] = [await measure(bar("Book the hall")), await measure(bar("Hall is ready"))];
  expect(diamond.x + diamond.width / 2).toBeCloseTo(hall.x + (hall.width * 5) / 6, 0);
  expect(await bar("Hall is ready").evaluate((diamond) => getComputedStyle(diamond).transform)).toContain("matrix(0.707");
  expect(await bar("Hall is ready").getAttribute("data-critical")).toBe("true");
  expect(await lines(true).count()).toBe(2);
});

test("clicking a bar opens the task, a change to it moves the bars, and closing it keeps what the Gantt shows", async () => {
  await page.goto(`${gantt}?zoom=day`);
  await bar("Book the hall").click();
  const details = page.getByRole("dialog", { name: "Book the hall" });
  // The priority leaves room for its icon, in whatever order the styles of this view load.
  expect(await details.getByLabel("Priority").evaluate((select) => getComputedStyle(select).paddingLeft)).toBe("30px");
  await details.getByLabel("Duration in days").fill("5");
  await page.keyboard.press("Enter");
  await expect.poll(() => bar("Print the posters").getAttribute("title")).toMatch(/^06\/06\/98 to 07\/06\/98/);
  await details.getByRole("button", { name: "Close" }).click();
  await details.waitFor({ state: "detached" });
  // The address that Playwright knows is a moment behind.
  await expect.poll(() => new URL(page.url()).search).toBe("?zoom=day");

  await row("Order the food").click();
  await page.getByRole("dialog", { name: "Order the food" }).waitFor();
  await page.reload();
  await page.getByRole("dialog", { name: "Order the food" }).waitFor();
});

test("today has a line, and the Gantt opens on it", async () => {
  await run("update dandori.projects set start_date = current_date - 300 where id = $1", [project]);
  await run(
    `update dandori.tasks set status = 'Completed', progress = 100, actual_start = current_date - 300, actual_finish = current_date - 290
     where project_id = $1 and title = 'Order the food'`,
    [project],
  );
  // Long enough to leave room to scroll after today.
  await run("update dandori.tasks set duration = 90 where project_id = $1 and title = 'Open the fair'", [project]);
  await page.goto(gantt);
  const today = page.getByRole("img", { name: /^Today, / });
  await expect.poll(async () => (await measure(today)).x).toBeGreaterThan(348);
  expect((await measure(today)).x).toBeLessThan(700);
  // A Completed task is never on the critical path.
  expect(await bar("Order the food").getAttribute("title")).toMatch(/, Completed$/);
  // The hall starts today, and the line is in the middle of the day.
  expect((await measure(bar("Book the hall"))).x).toBeCloseTo((await measure(today)).x - 8, 0);
  // Another zoom brings it back to today.
  await page.getByRole("button", { name: "Days" }).click();
  await expect.poll(async () => (await measure(bar("Book the hall"))).width).toBe(120);
  const { x } = await measure(today);
  expect(x).toBeGreaterThan(348);
  expect(x).toBeLessThan(700);
  // Without the critical path every open bar has the same colour, and a Completed one another.
  await criticalPath().click();
  await expect.poll(() => bar("Open the fair").getAttribute("data-critical")).toBe("false");
  expect(await colorOf(bar("Order the food"))).not.toBe(await colorOf(bar("Open the fair")));
});

test("signing in leads back to the Gantt as it was", async () => {
  const visitor = await chrome.newPage({ baseURL: app.url });
  await visitor.goto(`${gantt}?zoom=day&critical=off&links=all`);
  await visitor.getByRole("button", { name: "Sign in with GitHub" }).click();
  await visitor.getByRole("button", { name: "Continue as ada-l" }).click();
  await visitor.waitForURL(`${gantt}?zoom=day&critical=off&links=all`);
  await visitor.context().close();
});

test("on a phone only the Gantt scrolls sideways, and the names stay in sight", async () => {
  await page.setViewportSize(phone);
  await page.goto(gantt);
  await bar("Book the hall").waitFor();
  const scrolling = await findSidewaysScrolling(page);
  expect(scrolling).toHaveLength(1);
  expect(scrolling[0]).toContain("chart");
  await bar("Book the hall").evaluate((bar) => bar.closest("[class*=chart]")!.scrollBy(500, 0));
  expect((await measure(page.getByText("Book the hall"))).x).toBeLessThan(phone.width / 2);
});

test("a long plan keeps half of a small phone's screen", async () => {
  await run("insert into dandori.tasks (project_id, title) select $1, 'Put up stall ' || place from generate_series(1, 20) as place", [project]);
  await page.setViewportSize({ width: phone.width, height: 640 });
  await page.goto(gantt);
  const chart = page.locator("[class*=chart]").filter({ has: bar("Book the hall") });
  expect((await chart.boundingBox())!.height).toBe(320);
  // What is under it can be scrolled to.
  await page.getByText("Milestone", { exact: true }).scrollIntoViewIfNeeded();
  const { y, height } = (await chart.boundingBox())!;
  const bottomBar = (await page.getByRole("navigation", { name: "Main" }).boundingBox())!;
  expect(y + height).toBeLessThan(bottomBar.y);
});

const end = (title: string) => row(title).getByTitle("Drag to change the duration");
const undoButton = () => page.getByRole("button", { name: "Undo" });
const datesOf = (title: string) => bar(title).getAttribute("title").then((text) => text!.split(",")[0]);
/** What is saved of a task's plan. */
const readPlan = async (title: string) =>
  (await run('select duration, earliest_start::text as "earliestStart" from dandori.tasks where project_id = $1 and title = $2', [project, title]))[0];

/** Holds something in its middle and takes it over some days, without letting go. In days a day is 40 pixels wide. */
async function hold(grip: ReturnType<Page["locator"]>, days: number) {
  const { x, y, width, height } = (await grip.boundingBox())!;
  const [fromX, atY] = [x + width / 2, y + height / 2];
  await page.mouse.move(fromX, atY);
  await page.mouse.down();
  await page.mouse.move(fromX + days * 40, atY, { steps: 5 });
}

async function drag(grip: ReturnType<Page["locator"]>, days: number) {
  await hold(grip, days);
  await page.mouse.up();
}

test("dropping a bar later sets its earliest start and moves what depends on it, and undo puts both back once", async () => {
  await page.goto(`${gantt}?zoom=day`);
  await bar("Print the posters").waitFor();
  expect(await undoButton().count()).toBe(0);
  const before = await measure(bar("Print the posters"));
  await hold(bar("Print the posters"), 3);
  // The new dates show while the bar is held, and nothing else moves yet.
  await page.getByText("07/06/98 to 08/06/98", { exact: true }).waitFor();
  expect((await measure(bar("Print the posters"))).x).toBeCloseTo(before.x + 120, 0);
  expect(await datesOf("Open the fair")).toBe("06/06/98");
  await page.mouse.up();
  await expect.poll(() => datesOf("Open the fair")).toBe("09/06/98");
  expect(await datesOf("Print the posters")).toBe("07/06/98 to 08/06/98");
  await undoButton().waitFor();
  expect(await readPlan("Print the posters")).toEqual({ duration: 2, earliestStart: "2098-06-07" });
  // Letting go of it isn't a click.
  expect(await page.getByRole("dialog").count()).toBe(0);

  await undoButton().click();
  await expect.poll(() => datesOf("Open the fair")).toBe("06/06/98");
  await expect.poll(() => readPlan("Print the posters")).toEqual({ duration: 2, earliestStart: null });
  expect(await datesOf("Print the posters")).toBe("04/06/98 to 05/06/98");
  expect(await undoButton().count()).toBe(0);
});

test("a bar that is dropped earlier than it can start goes back and says why, and nothing is saved", async () => {
  await run("update dandori.tasks set earliest_start = '2098-06-08' where project_id = $1 and title = 'Print the posters'", [project]);
  await page.goto(`${gantt}?zoom=day`);
  await drag(bar("Print the posters"), -5);
  await page.getByText("Print the posters: It can’t start before 04/06/98, because it waits on “Book the hall”.").waitFor();
  expect(await datesOf("Print the posters")).toBe("08/06/98 to 09/06/98");
  expect(await readPlan("Print the posters")).toEqual({ duration: 2, earliestStart: "2098-06-08" });
  expect(await undoButton().count()).toBe(0);

  // As early as its link allows is fine.
  await drag(bar("Print the posters"), -4);
  await expect.poll(() => datesOf("Print the posters")).toBe("04/06/98 to 05/06/98");
  await expect.poll(() => page.getByRole("alert").filter({ hasText: "Print the posters" }).count()).toBe(0);

  await drag(bar("Order the food"), -1);
  await page.getByText("Order the food: It can’t start before 01/06/98, when the project starts.").waitFor();

  await run(
    `with sprint as (insert into dandori.sprints (project_id, name, starts_on, ends_on) values ($1, 'Sprint 1', '2098-06-03', '2098-06-14') returning id)
     update dandori.tasks set sprint_id = (select id from sprint) where project_id = $1 and title = 'Order the food'`,
    [project],
  );
  await page.reload();
  expect(await datesOf("Order the food")).toBe("03/06/98");
  await drag(bar("Order the food"), -1);
  await page.getByText("Order the food: It can’t start before 03/06/98, when its sprint “Sprint 1” starts.").waitFor();
});

test("dragging the end changes the duration in whole days, never below 1, and Ctrl+Z undoes it", async () => {
  await page.goto(`${gantt}?zoom=day`);
  await drag(end("Print the posters"), 2.3);
  await expect.poll(() => datesOf("Open the fair")).toBe("08/06/98");
  await expect.poll(() => readPlan("Print the posters")).toEqual({ duration: 4, earliestStart: null });
  await drag(end("Print the posters"), -9);
  await expect.poll(() => datesOf("Print the posters")).toBe("04/06/98");
  await expect.poll(() => readPlan("Print the posters")).toEqual({ duration: 1, earliestStart: null });
  await undoButton().waitFor();
  await page.keyboard.press("Control+z");
  await expect.poll(() => datesOf("Print the posters")).toBe("04/06/98 to 07/06/98");
  await expect.poll(() => readPlan("Print the posters")).toEqual({ duration: 4, earliestStart: null });
  // Only the last drag can be undone.
  await page.keyboard.press("Control+z");
  expect(await undoButton().count()).toBe(0);
  expect(await readPlan("Print the posters")).toEqual({ duration: 4, earliestStart: null });
});

test("while a change is being saved, the one before it can't be undone in its place", async () => {
  await page.goto(`${gantt}?zoom=day`);
  await drag(end("Print the posters"), 2);
  await undoButton().waitFor();
  let answer = () => {};
  const isAnswered = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/gantt*", async (route) => {
    const response = await route.fetch();
    await isAnswered;
    await route.fulfill({ response });
  });
  await drag(end("Print the posters"), -3);
  await expect.poll(() => readPlan("Print the posters")).toEqual({ duration: 1, earliestStart: null });
  expect(await undoButton().count()).toBe(0);
  await page.keyboard.press("Control+z");
  answer();
  await undoButton().click();
  await expect.poll(() => readPlan("Print the posters")).toEqual({ duration: 4, earliestStart: null });
  // The undo is saved before its answer is here, and closing the page while the route still reads that fails the run.
  await page.unrouteAll({ behavior: "wait" });
});

test("undo is refused when someone else has changed the task since", async () => {
  await page.goto(`${gantt}?zoom=day`);
  await drag(bar("Order the food"), 2);
  await undoButton().waitFor();
  await run("insert into dandori.people (id, github_login, name) values ('7c1d2f43-2b9e-4c58-8d17-9e2a4b6c8d02', 'grace-h', 'Grace Hopper') on conflict do nothing");
  await run(
    `insert into dandori.activity_entries (project_id, task_id, author_id, action, changes)
     select project_id, id, '7c1d2f43-2b9e-4c58-8d17-9e2a4b6c8d02', 'changed the task', '{"notes": {"from": "", "to": "Ask twice"}}'
     from dandori.tasks where project_id = $1 and title = 'Order the food'`,
    [project],
  );
  await undoButton().click();
  await page.getByText("Order the food: Grace Hopper has changed this task since, so that can't be undone any more.").waitFor();
  await expect.poll(() => datesOf("Order the food")).toBe("03/06/98");
  expect(await undoButton().count()).toBe(0);
});

test("a task that has started can only be resized, and a Completed one and a milestone can't be dragged at all", async () => {
  await run(
    `update dandori.tasks set status = 'On Going', actual_start = current_date - 2, duration = 5 where project_id = $1 and title = 'Book the hall'`,
    [project],
  );
  await run(
    `update dandori.tasks set status = 'Completed', actual_start = current_date - 2, actual_finish = current_date where project_id = $1 and title = 'Order the food'`,
    [project],
  );
  await run("insert into dandori.tasks (project_id, title, duration) values ($1, 'Hall is ready', 0)", [project]);
  await run("update dandori.projects set start_date = current_date - 2 where id = $1", [project]);
  await page.goto(`${gantt}?zoom=day`);
  await bar("Book the hall").waitFor();
  const before = await datesOf("Book the hall");
  for (const title of ["Book the hall", "Order the food", "Hall is ready"]) {
    await drag(bar(title), 2);
    // Where there is nothing to drag, it is a click on the row.
    await page.getByRole("dialog", { name: title }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" });
  }
  expect(await datesOf("Book the hall")).toBe(before);
  expect([await end("Order the food").count(), await end("Hall is ready").count()]).toEqual([0, 0]);
  await drag(end("Book the hall"), 1);
  await expect.poll(() => readPlan("Book the hall")).toEqual({ duration: 6, earliestStart: null });
});

test("a member drags only the bars of their own tasks", async () => {
  await run("update dandori.memberships set role = 'Member' where project_id = $1", [project]);
  await run(
    `insert into dandori.task_assignees (task_id, project_id, person_id)
     select tasks.id, project_id, people.id from dandori.tasks, dandori.people where project_id = $1 and title = 'Print the posters' and github_login = 'ada-l'`,
    [project],
  );
  await page.goto(`${gantt}?zoom=day`);
  await bar("Order the food").waitFor();
  expect(await page.getByTitle("Drag to change the duration").count()).toBe(1);
  const before = await measure(bar("Order the food"));
  await hold(bar("Order the food"), 3);
  expect(await measure(bar("Order the food"))).toEqual(before);
  await page.mouse.up();
  // For a bar that can't be dragged this is a click on its row.
  await page.getByRole("dialog", { name: "Order the food" }).waitFor();
  await page.keyboard.press("Escape");
  await drag(bar("Print the posters"), 1);
  await expect.poll(() => readPlan("Print the posters")).toEqual({ duration: 2, earliestStart: "2098-06-05" });
  expect(await readPlan("Order the food")).toEqual({ duration: 1, earliestStart: null });
});

test("at phone width nothing on the Gantt can be dragged", async () => {
  await page.setViewportSize(phone);
  await page.goto(`${gantt}?zoom=day`);
  await bar("Book the hall").waitFor();
  expect(await end("Book the hall").isVisible()).toBe(false);
  const before = await measure(bar("Book the hall"));
  await hold(bar("Book the hall"), 1);
  expect(await measure(bar("Book the hall"))).toEqual(before);
  await page.mouse.up();
  expect(await undoButton().count()).toBe(0);
  expect(await readPlan("Book the hall")).toEqual({ duration: 3, earliestStart: null });
});

/** What a link is drawn from: the dot beside the start or the end of a bar. */
const startDot = (title: string) => row(title).getByTitle("Drag to a task that can start once this one starts");
const endDot = (title: string) => row(title).getByTitle("Drag to a task that waits until this one finishes");
const linkGrips = () => page.locator("svg path", { has: page.locator("title") });
/** What is saved of the project's links, by the titles of their tasks. */
const readLinks = () =>
  run(
    `select first.title as first, second.title as second, type, delay from dandori.dependencies
     join dandori.tasks as first on first.id = predecessor_id join dandori.tasks as second on second.id = successor_id
     where dependencies.project_id = $1 order by first.title, second.title`,
    [project],
  );

/** Holds the dot and takes it to a bar, without letting go. */
async function draw(dot: ReturnType<Page["locator"]>, to: string) {
  await dot.hover();
  await page.mouse.down();
  await bar(to).hover({ force: true });
}

test("dragging from the end of a bar to another links them Finish to Start, and undo takes the link away", async () => {
  await run("delete from dandori.dependencies where project_id = $1", [project]);
  await page.goto(`${gantt}?zoom=day`);
  await draw(endDot("Book the hall"), "Order the food");
  await page.locator('[data-target="true"]').waitFor();
  await page.mouse.up();
  await expect.poll(() => datesOf("Order the food")).toBe("04/06/98");
  expect(await readLinks()).toEqual([{ first: "Book the hall", second: "Order the food", type: "Finish to Start", delay: 0 }]);
  expect(await page.getByRole("dialog").count()).toBe(0);
  await undoButton().click();
  await expect.poll(() => datesOf("Order the food")).toBe("01/06/98");
  await expect.poll(readLinks).toEqual([]);

  // Nothing comes of letting go beside the bars.
  await endDot("Book the hall").hover();
  await page.mouse.down();
  await page.mouse.move(1200, 700, { steps: 3 });
  await page.mouse.up();
  expect(await readLinks()).toEqual([]);
});

test("dragging from the start of a bar links Start to Start, and shows the link when it isn't on the critical path", async () => {
  await run("delete from dandori.dependencies where project_id = $1", [project]);
  await page.goto(`${gantt}?zoom=day`);
  await draw(startDot("Book the hall"), "Order the food");
  await page.mouse.up();
  await expect.poll(readLinks).toEqual([{ first: "Book the hall", second: "Order the food", type: "Start to Start", delay: 0 }]);
  await expect.poll(() => linkGrips().count()).toBe(1);
  expect(await allLinks().isChecked()).toBe(true);
  expect(await datesOf("Order the food")).toBe("01/06/98");
});

test("a link that would close a loop or repeat one is refused with the reason, and the last drag can still be undone", async () => {
  await page.goto(`${gantt}?zoom=day`);
  const before = await readLinks();
  await drag(bar("Order the food"), 2);
  await undoButton().waitFor();
  await draw(endDot("Open the fair"), "Book the hall");
  await page.mouse.up();
  await page.getByText('Book the hall: That would close a loop, because "Open the fair" already waits on "Book the hall" through other tasks.').waitFor();
  await draw(startDot("Book the hall"), "Print the posters");
  await page.mouse.up();
  await page.getByText("Print the posters: These two tasks are already linked. Change that link instead.").waitFor();
  expect(await readLinks()).toEqual(before);
  await undoButton().click();
  await expect.poll(() => readPlan("Order the food")).toEqual({ duration: 1, earliestStart: null });
});

test("clicking a link changes its delay or removes it, and both can be undone", async () => {
  await run("delete from dandori.dependencies where project_id = $1", [project]);
  await link("Book the hall", "Print the posters");
  await page.goto(`${gantt}?zoom=day&links=all`);
  const dialog = page.getByRole("dialog", { name: "Link" });
  /** On the line itself, halfway down from one bar to the next. */
  const openLink = async () => {
    const { start, end } = await readLine(page.locator("svg path[marker-end]"));
    await page.mouse.click(end.x, (start.y + end.y) / 2);
    await dialog.getByRole("heading", { name: "“Print the posters” waits on “Book the hall”" }).waitFor();
  };
  await linkGrips().waitFor({ state: "attached" });
  await openLink();
  await dialog.getByLabel("Delay in days").fill("2.5");
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.getByText("The delay has to be a whole number of days, such as 2, 0 or -1.").waitFor();
  await dialog.getByLabel("Delay in days").fill("2");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => datesOf("Print the posters")).toBe("06/06/98 to 07/06/98");
  await dialog.waitFor({ state: "detached" });
  await page.keyboard.press("Control+z");
  await expect.poll(() => datesOf("Print the posters")).toBe("04/06/98 to 05/06/98");

  await openLink();
  await dialog.getByRole("button", { name: "Remove the link" }).click();
  await expect.poll(() => datesOf("Print the posters")).toBe("01/06/98 to 02/06/98");
  await dialog.waitFor({ state: "detached" });
  await undoButton().click();
  await expect.poll(() => datesOf("Print the posters")).toBe("04/06/98 to 05/06/98");
  await expect.poll(readLinks).toEqual([{ first: "Book the hall", second: "Print the posters", type: "Finish to Start", delay: 0 }]);
});

test("only the Lead is offered to draw or open links, and not at phone width", async () => {
  await page.goto(`${gantt}?zoom=day`);
  await expect.poll(() => linkGrips().count()).toBe(2);
  expect([await startDot("Order the food").count(), await endDot("Order the food").count()]).toEqual([1, 1]);
  await page.setViewportSize(phone);
  expect(await endDot("Order the food").isVisible()).toBe(false);
  expect(await linkGrips().first().evaluate((grip) => getComputedStyle(grip).pointerEvents)).toBe("none");

  await run("update dandori.memberships set role = 'Member' where project_id = $1", [project]);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.reload();
  await bar("Order the food").waitFor();
  expect([await startDot("Order the food").count(), await endDot("Order the food").count(), await linkGrips().count()]).toEqual([0, 0, 0]);
});

test("a project with nothing to draw says what to do instead", async () => {
  await run("update dandori.tasks set status = 'Cancelled' where project_id = $1", [project]);
  await page.goto(gantt);
  await page.getByRole("heading", { name: "Nothing to draw yet" }).waitFor();
  await page.getByText("Cancelled tasks aren’t drawn.").waitFor();
  expect(await page.getByRole("switch").count()).toBe(0);
  await page.getByRole("link", { name: "Go to the Board" }).click();
  await page.waitForURL(`/projects/${project}/board`);
});

test("the accent can be replaced in one place", async () => {
  await page.goto(gantt);
  await bar("Book the hall").waitFor();
  await expectAccentToBeReplaceable(page);
});
