import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let sessions: Awaited<ReturnType<typeof signIn>>[];
/** Ada leads the project. Grace is a member of it. */
let ada: Page;
let grace: Page;
/** Where the project is, such as http://localhost:3000/projects/… */
let project: string;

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

beforeEach(async () => {
  [ada, grace] = (await Promise.all(sessions.map((storageState) => chrome.newPage({ baseURL: app.url, storageState })))) as [Page, Page];
  // The Activity screen would show the projects of the other tests too.
  await run("delete from dandori.memberships");
  project = await createProject(ada, "Spring fair");
  await run(
    "insert into dandori.memberships (project_id, person_id, role) select $1, id, 'Member' from dandori.people where github_login = 'grace-h'",
    [projectId()],
  );
  await addTask(ada, "Book the hall");
  return () => Promise.all([ada, grace].map((page) => page.context().close()));
});

const run = (text: string, values: unknown[] = []) => query(database.url, text, values);
const projectId = () => project.split("/").at(-1)!;
const card = (page: Page, title: string) => page.getByRole("link", { name: title });
const details = (page: Page) => page.getByRole("dialog");
const chat = (page: Page) => page.getByRole("log", { name: "Activity" });
const newNote = (page: Page) => details(page).getByLabel("New note");
const activityTab = (page: Page) => details(page).getByRole("link", { name: /^Activity/ });
const filter = (page: Page) => page.getByRole("combobox", { name: "Project" });

async function createProject(page: Page, name: string) {
  await page.goto("/projects/new");
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create the project" }).click();
  await page.getByRole("link", { name: "Go to the Board" }).click();
  await page.waitForURL("**/board");
  return page.url().replace("/board", "");
}

async function addTask(page: Page, title: string) {
  await page.getByRole("button", { name: "Add task" }).click();
  await page.getByLabel("Title of the new task").fill(title);
  await page.keyboard.press("Enter");
  await card(page, title).waitFor();
}

async function openChat(page: Page) {
  await page.goto(`${project}/board`);
  await card(page, "Book the hall").click();
  await activityTab(page).click();
  await chat(page).getByText("Ada Lovelace added the task").waitFor();
}

async function post(page: Page, text: string, { isBlocked = false } = {}) {
  await newNote(page).fill(text);
  if (isBlocked) await details(page).getByLabel("Mark as blocked").check();
  await details(page).getByRole("button", { name: "Post" }).click();
  await chat(page).getByText(text).waitFor();
}

/** Makes everything that happened in the project so far happen this many days earlier. */
const age = (days: number) =>
  run("update dandori.activity_entries set at = at - make_interval(days => $2) where project_id = $1", [projectId(), days]);

test("a task's activity reads like a chat, with notes as messages and changes as lines between them", async () => {
  await openChat(ada);
  await newNote(ada).fill("I called the hall.");
  // Enter only starts a new line, because a note can't be taken back.
  await ada.keyboard.press("Enter");
  await ada.keyboard.type("They are open on Monday.");
  await details(ada).getByRole("link", { name: "Details" }).click();
  await details(ada).getByLabel("Status").selectOption("On Going");
  await activityTab(ada).click();
  await chat(ada).getByText("Ada Lovelace changed the status from Not Started to On Going").waitFor();
  await ada.keyboard.press("Tab");
  expect(await newNote(ada).inputValue()).toBe("I called the hall.\nThey are open on Monday.");
  await newNote(ada).press("Control+Enter");
  await chat(ada).getByText("They are open on Monday.").waitFor();
  expect(await newNote(ada).inputValue()).toBe("");

  await openChat(grace);
  await post(grace, "Good, I'll go there.");
  const lines = (await chat(grace).getByRole("listitem").allInnerTexts()).map((line) => line.replace(/\d\d:\d\d/, "12:00"));
  expect(lines).toEqual([
    "A\nAda Lovelace added the task, 12:00",
    "A\nAda Lovelace changed the status from Not Started to On Going, 12:00",
    expect.stringMatching(/^A\s+Ada Lovelace, 12:00\s+I called the hall.\nThey are open on Monday.$/),
    expect.stringMatching(/^Grace Hopper, 12:00\s+Good, I'll go there.$/),
  ]);
  expect(await activityTab(grace).textContent()).toBe("Activity 2");
  await grace.keyboard.press("Escape");
  await card(grace, "Book the hall").getByRole("img", { name: "2 notes posted" }).waitFor();
});

test("a Blocked note flags the task until someone answers it", async () => {
  await openChat(grace);
  await post(grace, "They want a deposit.", { isBlocked: true });
  // The next note isn't blocked unless they say so again.
  expect(await details(grace).getByLabel("Mark as blocked").isChecked()).toBe(false);

  await ada.goto(`${project}/board`);
  await card(ada, "Book the hall").getByText("Blocked").click();
  await details(ada).getByText("They want a deposit.").waitFor();
  await activityTab(ada).click();
  await chat(ada).getByText("Grace Hopper, blocked").waitFor();
  await post(ada, "Paid.");
  await details(ada).getByRole("link", { name: "Details" }).click();
  await details(ada).getByLabel("Status").waitFor();
  expect(await details(ada).getByText("Blocked").count()).toBe(0);
  await ada.keyboard.press("Escape");
  expect(await card(ada, "Book the hall").getByText("Blocked").count()).toBe(0);
});

test("a card shows only its most pressing flag, and the Lead decides after how many days a task is quiet", async () => {
  await card(ada, "Book the hall").dragTo(ada.getByRole("region", { name: "Paused", exact: true }));
  await openChat(grace);
  await post(grace, "They want a deposit.", { isBlocked: true });
  await age(3);
  await ada.goto(`${project}/board`);
  await card(ada, "Book the hall").getByText("Blocked").waitFor();
  expect(await card(ada, "Book the hall").getByText("Quiet").count()).toBe(0);
  await card(ada, "Book the hall").click();
  await details(ada).getByText("Quiet for 3 days").waitFor();
  await details(ada).getByText("Blocked").waitFor();

  await ada.goto(`${project}/settings`);
  await ada.getByLabel("Days without activity until a running task shows Quiet").fill("4");
  await ada.getByRole("button", { name: "Save" }).click();
  await ada.getByText("Saved").waitFor();
  await ada.goto(`${project}/board`);
  await card(ada, "Book the hall").click();
  await details(ada).getByText("Blocked").waitFor();
  expect(await details(ada).getByText("Quiet").count()).toBe(0);
});

test("the Sponsor reads the activity, but has nowhere to write a note", async () => {
  await run("update dandori.memberships set role = 'Sponsor' where project_id = $1 and role = 'Member'", [projectId()]);
  await openChat(grace);
  expect(await newNote(grace).count()).toBe(0);
});

test("without a connection the activity can be asked for again, and a note stays where it was typed", async () => {
  await card(ada, "Book the hall").click();
  await ada.context().setOffline(true);
  await activityTab(ada).click();
  await chat(ada).getByRole("alert").waitFor();
  await newNote(ada).fill("I called the hall.");
  await details(ada).getByRole("button", { name: "Post" }).click();
  await details(ada).getByText("That wasn’t saved.").waitFor();
  expect(await newNote(ada).inputValue()).toBe("I called the hall.");

  await ada.context().setOffline(false);
  await details(ada).getByRole("button", { name: "Try again" }).click();
  await chat(ada).getByText("Ada Lovelace added the task").waitFor();
  await details(ada).getByRole("button", { name: "Post" }).click();
  await chat(ada).getByText("I called the hall.").waitFor();
  expect(await details(ada).getByRole("alert").count()).toBe(0);
});

test("a long activity opens at its end, and older entries come in above without moving what is being read", async () => {
  await run(
    `insert into dandori.activity_entries (project_id, task_id, author_id, action, changes, note)
     select project_id, task_id, author_id, 'posted a note', '{}', 'Note ' || number
     from dandori.activity_entries, generate_series(1, 60) as number where project_id = $1 and task_id is not null`,
    [projectId()],
  );
  await ada.goto(`${project}/board`);
  await card(ada, "Book the hall").click();
  await activityTab(ada).click();
  const inChat = (text: string) => chat(ada).getByText(text, { exact: true });
  await inChat("Note 60").waitFor();
  const isInView = (text: string) =>
    inChat(text).evaluate((note) => {
      const { top, bottom } = note.closest("[role=log]")!.getBoundingClientRect();
      const place = note.getBoundingClientRect();
      return place.top >= top && place.bottom <= bottom;
    });
  expect(await isInView("Note 60")).toBe(true);
  expect(await inChat("Note 10").count()).toBe(0);

  await inChat("Note 11").scrollIntoViewIfNeeded();
  await chat(ada).getByRole("button", { name: "Show older activity" }).dblclick();
  await chat(ada).getByText("Ada Lovelace added the task").waitFor({ state: "attached" });
  expect(await isInView("Note 11")).toBe(true);
  expect(await chat(ada).getByRole("button", { name: "Show older activity" }).count()).toBe(0);

  // A new note doesn't fold the older ones away again.
  await post(ada, "Note 61");
  expect(await isInView("Note 61")).toBe(true);
  expect(await inChat("Note 1").count()).toBe(1);
});

test("the Activity screen shows what happened in your projects, or in one of them, and leads to the task", async () => {
  await age(1);
  const other = await createProject(ada, "New website");
  await addTask(ada, "Write the home page");
  await openChat(grace);
  await post(grace, "They want a deposit.", { isBlocked: true });

  await ada.getByRole("link", { name: "Activity" }).click();
  await ada.getByRole("heading", { name: "Today" }).waitFor();
  const entries = (page: Page) => page.getByRole("main").getByRole("listitem");
  expect((await entries(ada).allInnerTexts()).slice(0, 3)).toEqual([
    expect.stringMatching(/Grace Hopper posted a note\s+Blocked\s+They want a deposit\.\s+Book the hall · Spring fair · /),
    expect.stringMatching(/Ada Lovelace added the task\s+Write the home page · New website · /),
    expect.stringMatching(/Ada Lovelace added the task\s+Book the hall · Spring fair · /),
  ]);
  await ada.getByRole("heading", { name: "Yesterday" }).waitFor();

  await filter(ada).selectOption({ value: other.split("/").at(-1)! });
  await ada.waitForURL("**/activity?project=*");
  await expect.poll(() => entries(ada).count()).toBe(1);
  await ada.reload();
  expect(await entries(ada).count()).toBe(1);
  await filter(ada).selectOption("All projects");
  await entries(ada).getByText("They want a deposit.").first().click();
  await chat(ada).getByText("They want a deposit.").waitFor();

  // Grace isn't in the new website, also when she asks for it.
  await grace.goto("/activity");
  await entries(grace).first().waitFor();
  expect(await grace.content()).not.toContain("home page");
  await grace.goto(`/activity?project=${other.split("/").at(-1)}`);
  await grace.getByRole("heading", { name: "No activity yet" }).waitFor();
});

test("older activity is a page further", async () => {
  await run(
    `insert into dandori.activity_entries (project_id, task_id, author_id, action, changes, note)
     select project_id, task_id, author_id, 'posted a note', '{}', 'Note ' || number
     from dandori.activity_entries, generate_series(1, 50) as number where project_id = $1 and task_id is not null`,
    [projectId()],
  );
  await ada.goto(`/activity?project=${projectId()}`);
  await ada.getByText("Note 50").waitFor();
  expect(await ada.getByText("Ada Lovelace added the task").count()).toBe(0);
  await ada.getByRole("link", { name: "Older activity" }).click();
  await ada.getByRole("main").getByText("added the task").waitFor();
  expect(await ada.getByRole("link", { name: "Older activity" }).count()).toBe(0);
});

test("on a phone neither the activity of a task nor the Activity screen scrolls sideways", async () => {
  await ada.setViewportSize(phone);
  await openChat(ada);
  await post(ada, "https://example.com/" + "a-long-address/".repeat(10), { isBlocked: true });
  await expect.poll(() => details(ada).boundingBox()).toEqual({ x: 0, y: 0, ...phone });
  // The Board behind it always does.
  expect(await findSidewaysScrolling(ada)).toEqual([expect.stringContaining("board")]);
  await ada.goto("/activity");
  await ada.getByRole("heading", { name: "Today" }).waitFor();
  expect(await findSidewaysScrolling(ada)).toEqual([]);
});

test.each(["light", "dark"] as const)("replacing the accent leaves none of the old %s one in the activity", async (colorScheme) => {
  await ada.emulateMedia({ colorScheme });
  await openChat(ada);
  await post(ada, "I called the hall.");
  await expectAccentToBeReplaceable(ada);
  await ada.goto("/activity");
  await expectAccentToBeReplaceable(ada);
});
