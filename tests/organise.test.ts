import type { Browser, Locator, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* Buckets, tags and file links, and the Board grouped by each field. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let sessions: Awaited<ReturnType<typeof signIn>>[];
let ada: Page;
let grace: Page;
/** The address of the Board of a new project that Ada leads and Grace is in. */
let board: string;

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
  await ada.goto("/projects/new");
  await ada.getByLabel("Name").fill("Spring fair");
  await ada.getByRole("button", { name: "Create the project" }).click();
  await ada.waitForURL("**/board");
  board = new URL(ada.url()).pathname;
  await ada.goto(board.replace("board", "members"));
  await ada.getByRole("button", { name: "Add", exact: true }).click();
  await ada.getByRole("button", { name: "Remove Grace Hopper" }).waitFor();
  await ada.goto(board);
  return () => Promise.all([ada.context().close(), grace.context().close()]);
});

const column = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const columnNames = (page: Page) => page.locator("section > header > h2").allTextContents();
const cardIn = (page: Page, name: string, title: string) => column(page, name).getByRole("link", { name: title });
const details = (page: Page) => page.getByRole("dialog");
const groupBy = (page: Page, grouping: string) => page.getByLabel("Group by").selectOption(grouping);

/** Does something that sends a change to the server, and waits until it is there. */
async function saved(page: Page, doIt: () => Promise<unknown>) {
  const answer = page.waitForResponse((response) => response.request().method() === "POST");
  await doIt();
  await (await answer).finished();
}

async function addTask(name: string, title: string) {
  await column(ada, name).getByRole("button", { name: "Add task" }).click();
  await ada.getByLabel("Title of the new task").fill(title);
  await ada.keyboard.press("Enter");
  await cardIn(ada, name, title).waitFor();
  await ada.keyboard.press("Escape");
}

async function addBuckets(...names: string[]) {
  await groupBy(ada, "Bucket");
  await ada.getByRole("button", { name: "Add bucket" }).click();
  for (const name of names) {
    await ada.getByLabel("Name of the new bucket").fill(name);
    await ada.keyboard.press("Enter");
    await column(ada, name).waitFor();
  }
  await ada.keyboard.press("Escape");
}

test("the Lead adds buckets on the Board, renames, moves and removes them", async () => {
  await addBuckets("Food", "Stage");
  await addTask("Food", "Plan the menu");
  expect(await columnNames(ada)).toEqual(["No bucket", "Food", "Stage"]);

  await ada.getByRole("button", { name: "Change the bucket Food" }).click();
  expect(await details(ada).getByRole("button", { name: "Move left" }).isDisabled()).toBe(true);
  await details(ada).getByRole("button", { name: "Move right" }).click();
  await expect.poll(() => columnNames(ada)).toEqual(["No bucket", "Stage", "Food"]);
  await ada.keyboard.press("Escape");
  await details(ada).waitFor({ state: "detached" });
  await ada.getByRole("button", { name: "Change the bucket Food" }).click();
  expect(await details(ada).getByRole("button", { name: "Move right" }).isDisabled()).toBe(true);
  await details(ada).getByLabel("Name of the bucket").fill("Food and drinks");
  await ada.keyboard.press("Enter");
  await cardIn(ada, "Food and drinks", "Plan the menu").waitFor();

  await ada.getByRole("button", { name: "Change the bucket Food and drinks" }).click();
  await ada.getByRole("button", { name: "Remove the bucket Food and drinks" }).click();
  await ada.getByRole("button", { name: "Cancel" }).click();
  await ada.getByRole("button", { name: "Remove the bucket Food and drinks" }).click();
  await ada.getByRole("dialog", { name: "Remove the bucket Food and drinks" }).getByRole("button", { name: "Remove" }).click();
  await cardIn(ada, "No bucket", "Plan the menu").waitFor();
  expect(await columnNames(ada)).toEqual(["No bucket", "Stage"]);
});

test("a card moves between buckets, also from its details, and the address keeps the grouping", async () => {
  await addBuckets("Food", "Stage");
  await addTask("No bucket", "Plan the menu");
  await saved(ada, () => cardIn(ada, "No bucket", "Plan the menu").dragTo(column(ada, "Food")));
  await cardIn(ada, "Food", "Plan the menu").click();
  await saved(ada, () => details(ada).getByRole("combobox", { name: "Bucket", exact: true }).selectOption("Stage"));
  await details(ada).getByRole("button", { name: "Close" }).click();
  await ada.waitForURL(/\?group=bucket$/);

  await ada.reload();
  await cardIn(ada, "Stage", "Plan the menu").click();
  await details(ada).waitFor();
  await ada.goBack();
  await details(ada).waitFor({ state: "detached" });
  expect(await columnNames(ada)).toEqual(["No bucket", "Food", "Stage"]);
});

test("a link to a grouped Board with a task open still leads there after signing in", async () => {
  await addTask("Not Started", "Plan the menu");
  await groupBy(ada, "Member");
  await cardIn(ada, "Not assigned", "Plan the menu").click();
  await ada.waitForURL(/task=/);
  const visitor = await chrome.newPage({ baseURL: app.url });
  await visitor.goto(ada.url());
  await visitor.getByRole("button", { name: "Sign in with GitHub" }).click();
  await visitor.getByRole("button", { name: "Continue as ada-l" }).click();
  await visitor.waitForURL(ada.url());
  await visitor.context().close();
});

test("completed tasks are folded away in every column", async () => {
  await addTask("Not Started", "Plan the menu");
  await cardIn(ada, "Not Started", "Plan the menu").dragTo(column(ada, "Completed"));
  await groupBy(ada, "Member");
  await column(ada, "Not assigned").getByText("Completed tasks").click();
  await cardIn(ada, "Not assigned", "Plan the menu").waitFor();
});

test("a card moves between members, unless several hold its task", async () => {
  await groupBy(ada, "Member");
  expect(await columnNames(ada)).toEqual(["Not assigned", "Ada Lovelace", "Grace Hopper"]);
  await addTask("Ada Lovelace", "Plan the menu");
  await saved(ada, () => cardIn(ada, "Ada Lovelace", "Plan the menu").dragTo(column(ada, "Grace Hopper")));
  await expect.poll(() => cardIn(ada, "Ada Lovelace", "Plan the menu").count()).toBe(0);

  await cardIn(ada, "Grace Hopper", "Plan the menu").click();
  await details(ada).getByRole("combobox", { name: "Assign to", exact: true }).selectOption("Ada Lovelace");
  await details(ada).getByRole("button", { name: "Take Ada Lovelace off this task" }).waitFor();
  await details(ada).getByRole("button", { name: "Close" }).click();
  await cardIn(ada, "Ada Lovelace", "Plan the menu").dragTo(column(ada, "Not assigned"));
  await ada.getByText("Plan the menu: Several people hold this task").waitFor();
  await ada.reload();
  await cardIn(ada, "Ada Lovelace", "Plan the menu").dragTo(column(ada, "Grace Hopper"));
  await ada.getByText("Plan the menu: Several people hold this task").waitFor();
  await cardIn(ada, "Ada Lovelace", "Plan the menu").waitFor();
  await cardIn(ada, "Grace Hopper", "Plan the menu").waitFor();
  expect(await cardIn(ada, "Not assigned", "Plan the menu").count()).toBe(0);
});

test("a Member drags a free task to themselves, and is refused to give it to someone else", async () => {
  await addTask("Not Started", "Plan the menu");
  await grace.goto(`${board}?group=member`);
  await cardIn(grace, "Not assigned", "Plan the menu").dragTo(column(grace, "Ada Lovelace"));
  await grace.getByText("Plan the menu: Only the Lead and whoever a task is assigned to can change it.").waitFor();
  await saved(grace, () => cardIn(grace, "Not assigned", "Plan the menu").dragTo(column(grace, "Grace Hopper")));
  await grace.reload();
  await cardIn(grace, "Grace Hopper", "Plan the menu").waitFor();
});

test("tags are typed in the details, shown on the card, and offered in other tasks", async () => {
  await addTask("Not Started", "Plan the menu");
  await addTask("Not Started", "Book the hall");
  await cardIn(ada, "Not Started", "Plan the menu").click();
  const newTag = details(ada).getByLabel("New tag");
  await newTag.fill("Catering");
  await ada.keyboard.press("Enter");
  await details(ada).getByRole("button", { name: "Remove the tag Catering" }).waitFor();
  await expect.poll(() => newTag.inputValue()).toBe("");
  await newTag.fill("Outdoors");
  await ada.keyboard.press("Enter");
  await details(ada).getByRole("button", { name: "Remove the tag Outdoors" }).waitFor();
  const colorOf = (tag: Locator) => tag.evaluate((element) => getComputedStyle(element).backgroundColor);
  const catering = await colorOf(details(ada).getByRole("listitem").filter({ hasText: "Catering" }));
  expect(await colorOf(details(ada).getByRole("listitem").filter({ hasText: "Outdoors" }))).not.toBe(catering);
  await details(ada).getByRole("button", { name: "Remove the tag Outdoors" }).click();
  await details(ada).getByRole("button", { name: "Remove the tag Outdoors" }).waitFor({ state: "detached" });
  await details(ada).getByRole("button", { name: "Close" }).click();
  const card = cardIn(ada, "Not Started", "Catering Plan the menu 1 day");
  await card.waitFor();
  expect(await colorOf(card.getByText("Catering", { exact: true }))).toBe(catering);

  await cardIn(ada, "Not Started", "Book the hall").click();
  const offered = await details(ada).locator("datalist option").evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value));
  expect(offered).toEqual(expect.arrayContaining(["Catering", "Outdoors"]));
});

test("a file is linked by name and address, and the card counts them", async () => {
  await addTask("Not Started", "Plan the menu");
  await cardIn(ada, "Not Started", "Plan the menu").click();
  await details(ada).getByRole("button", { name: "Link a file" }).click();
  await details(ada).getByLabel("Name of the file").fill("Menu");
  await details(ada).getByLabel("Its address").fill("files.example.com/menu");
  await ada.keyboard.press("Enter");
  await details(ada).getByText("Give the file's address, starting with https:// or http://.").waitFor();
  await details(ada).getByLabel("Its address").fill("https://files.example.com/menu");
  await ada.keyboard.press("Enter");
  const link = details(ada).getByRole("link", { name: "Menu" });
  await link.waitFor();
  expect(await link.getAttribute("href")).toBe("https://files.example.com/menu");
  expect(await details(ada).getByRole("alert").count()).toBe(0);
  await details(ada).getByRole("button", { name: "Close" }).click();
  await cardIn(ada, "Not Started", "Plan the menu 1 day 1 file").click();

  await details(ada).getByRole("button", { name: "Remove the link to Menu" }).click();
  await link.waitFor({ state: "detached" });
});

test("whoever may not change a task reads its bucket, tags and files, and can't change the buckets", async () => {
  await addBuckets("Food");
  await addTask("Food", "Plan the menu");
  await cardIn(ada, "Food", "Plan the menu").click();
  await details(ada).getByLabel("New tag").fill("Catering");
  await ada.keyboard.press("Enter");
  await details(ada).getByRole("button", { name: "Remove the tag Catering" }).waitFor();
  await details(ada).getByRole("button", { name: "Link a file" }).click();
  await details(ada).getByLabel("Name of the file").fill("Menu");
  await details(ada).getByLabel("Its address").fill("https://files.example.com/menu");
  await ada.keyboard.press("Enter");
  await details(ada).getByRole("link", { name: "Menu" }).waitFor();

  await grace.goto(`${board}?group=bucket`);
  expect(await grace.getByRole("button", { name: /bucket/ }).count()).toBe(0);
  await cardIn(grace, "Food", "Plan the menu").click();
  await details(grace).getByText("Food", { exact: true }).waitFor();
  await details(grace).getByText("Catering").waitFor();
  await details(grace).getByRole("link", { name: "Menu" }).waitFor();
  expect(await details(grace).getByRole("button").allTextContents()).toEqual(["", "Take this task", "Add subtask"]);
  expect(await details(grace).getByRole("textbox").count()).toBe(1);
});

test.each(["light", "dark"] as const)("with buckets, a phone only scrolls the Board sideways, and the %s accent can be replaced", async (colorScheme) => {
  await ada.emulateMedia({ colorScheme });
  await addBuckets("Food");
  await ada.setViewportSize(phone);
  expect(await findSidewaysScrolling(ada)).toEqual([expect.stringContaining("board")]);
  await ada.getByRole("button", { name: "Change the bucket Food" }).click();
  await expectAccentToBeReplaceable(ada);
});

test("the form for a new bucket opens without the last refusal", async () => {
  await groupBy(ada, "Bucket");
  await ada.getByRole("button", { name: "Add bucket" }).click();
  await ada.getByLabel("Name of the new bucket").fill("  ");
  await ada.keyboard.press("Enter");
  await ada.getByText("Give the bucket a name.").waitFor();
  await ada.keyboard.press("Escape");
  await ada.getByRole("button", { name: "Add bucket" }).click();
  await ada.getByLabel("Name of the new bucket").waitFor();
  expect(await ada.getByText("Give the bucket a name.").count()).toBe(0);
});
