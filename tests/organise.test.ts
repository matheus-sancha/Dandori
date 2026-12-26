import type { Browser, Locator, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* Buckets, tags, priorities and file links, and the Board grouped by each field. */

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
  await ada.getByRole("link", { name: "Go to the Board" }).click();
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

/** Groups the Board, and waits until its columns are there. They come a moment after the choice. */
async function groupBy(page: Page, grouping: string) {
  const before = await columnNames(page);
  await page.getByLabel("Group by").selectOption(grouping);
  await expect.poll(() => columnNames(page)).not.toEqual(before);
}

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

/** Opens the list of tags and types one, which also creates it. */
async function addTags(...names: string[]) {
  await details(ada).getByRole("button", { name: "Add tag" }).click();
  for (const name of names) {
    await tagSearch(ada).fill(name);
    await ada.keyboard.press("Enter");
    await tagOnTask(name).waitFor();
    await expect.poll(() => tagSearch(ada).inputValue()).toBe("");
  }
  await ada.keyboard.press("Escape");
}

const tagSearch = (page: Page) => page.getByLabel("Find or create a tag");
const tagOnTask = (name: string) => details(ada).getByRole("button", { name: `Remove the tag ${name}`, exact: true });
const tagInList = (name: string) => details(ada).getByRole("group", { name: "All tags" }).getByRole("button", { name, exact: true });
const colorOf = (tag: Locator) => tag.evaluate((element) => getComputedStyle(element).backgroundColor);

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
  await addTags("Catering", "Outdoors");
  const catering = await colorOf(details(ada).getByRole("listitem").filter({ hasText: "Catering" }));
  expect(await colorOf(details(ada).getByRole("listitem").filter({ hasText: "Outdoors" }))).not.toBe(catering);
  await tagOnTask("Outdoors").click();
  await tagOnTask("Outdoors").waitFor({ state: "detached" });
  await details(ada).getByRole("button", { name: "Close" }).click();
  const card = cardIn(ada, "Not Started", "Catering Plan the menu Unplaced 1 day");
  await card.waitFor();
  expect(await colorOf(card.getByText("Catering", { exact: true }))).toBe(catering);

  await cardIn(ada, "Not Started", "Book the hall").click();
  await details(ada).getByRole("button", { name: "Add tag" }).click();
  expect(await colorOf(tagInList("Catering"))).toBe(catering);
  await tagInList("Outdoors").waitFor();
  await tagSearch(ada).fill("cater");
  await tagInList("Outdoors").waitFor({ state: "detached" });
  await saved(ada, () => tagInList("Catering").click());
  expect(await tagInList("Catering").getAttribute("aria-pressed")).toBe("true");
  await saved(ada, () => tagInList("Catering").click());
  await tagOnTask("Catering").waitFor({ state: "detached" });
});

test("a tag gets another name and colour with only the keyboard, on every card that has it", async () => {
  for (const title of ["Plan the menu", "Book the hall"]) {
    await addTask("Not Started", title);
    await cardIn(ada, "Not Started", title).click();
    await addTags("Venue hunt");
    if (title === "Plan the menu") await details(ada).getByRole("button", { name: "Close" }).click();
  }
  await ada.keyboard.press("Enter");
  await tagSearch(ada).fill("venue hunt");
  await ada.keyboard.press("Tab");
  await ada.keyboard.press("Tab");
  await ada.keyboard.press("Enter");
  const name = details(ada).getByLabel("Name of the tag");
  expect(await name.inputValue()).toBe("Venue hunt");
  await name.fill(" ");
  await ada.keyboard.press("Enter");
  await details(ada).getByText("Give the tag a name.").waitFor();
  await name.fill("Location");
  await ada.keyboard.press("Tab");
  await details(ada).getByRole("radio", { name: "dark green" }).focus();
  await ada.keyboard.press("Space");
  await ada.keyboard.press("Enter");
  await tagInList("Location").waitFor();

  // Escape closes the list first, and the task after that.
  await ada.keyboard.press("Escape");
  await tagSearch(ada).waitFor({ state: "detached" });
  await tagOnTask("Location").waitFor();
  await ada.keyboard.press("Escape");
  await details(ada).waitFor({ state: "detached" });
  for (const title of ["Plan the menu", "Book the hall"]) {
    const tag = cardIn(ada, "Not Started", title).getByText("Location", { exact: true });
    expect(await colorOf(tag)).toBe("rgb(11, 106, 11)");
  }
});

test("Escape closes only the list of tags, wherever the keyboard is", async () => {
  await addTask("Not Started", "Plan the menu");
  await cardIn(ada, "Not Started", "Plan the menu").click();
  const addTag = details(ada).getByRole("button", { name: "Add tag" });
  const isFocused = (element: Locator) => element.evaluate((element) => element === document.activeElement);

  // Creating with the button leaves the keyboard in the search, for the next one.
  await addTag.click();
  await tagSearch(ada).fill("Puppets");
  await ada.keyboard.press("Tab");
  await ada.keyboard.press("Enter");
  await tagOnTask("Puppets").waitFor();
  expect(await isFocused(tagSearch(ada))).toBe(true);
  // Typing one that the task has doesn't take it off.
  await expect.poll(() => tagSearch(ada).inputValue()).toBe("");
  await tagSearch(ada).fill("puppets");
  await ada.keyboard.press("Enter");
  expect(await tagInList("Puppets").getAttribute("aria-pressed")).toBe("true");

  // In a tag's form it goes back to the list, also after a click on plain text.
  await details(ada).getByRole("button", { name: "Change the tag Puppets" }).click();
  await details(ada).getByText("This changes the tag in every project.").click();
  await ada.keyboard.press("Escape");
  await tagSearch(ada).waitFor();

  // And after a refused save, which leaves the keyboard nowhere.
  await tagSearch(ada).fill("Music");
  await ada.keyboard.press("Enter");
  await tagOnTask("Music").waitFor();
  await details(ada).getByRole("button", { name: "Change the tag Puppets" }).click();
  await details(ada).getByLabel("Name of the tag").fill("Music");
  await details(ada).getByRole("button", { name: "Save" }).click();
  await details(ada).getByText('There is already a tag "Music".').waitFor();
  expect(await isFocused(ada.locator("body"))).toBe(true);
  await ada.keyboard.press("Escape");
  await tagSearch(ada).waitFor();
  await ada.keyboard.press("Escape");
  await tagSearch(ada).waitFor({ state: "detached" });
  expect(await isFocused(addTag)).toBe(true);
  await details(ada).waitFor();

  // Going on to the next field closes it too.
  await addTag.click();
  await tagSearch(ada).waitFor();
  await details(ada).getByLabel("Priority").focus();
  await tagSearch(ada).waitFor({ state: "detached" });
});

test("a click beside the list of tags closes it and leaves the task open", async () => {
  await addTask("Not Started", "Plan the menu");
  await cardIn(ada, "Not Started", "Plan the menu").click();
  await details(ada).getByRole("button", { name: "Add tag" }).click();
  await tagSearch(ada).waitFor();
  await details(ada).locator("header").click();
  await tagSearch(ada).waitFor({ state: "detached" });
  await details(ada).waitFor();
});

test.each(["light", "dark"] as const)("every tag colour can be read in %s", async (colorScheme) => {
  await ada.emulateMedia({ colorScheme });
  await addTask("Not Started", "Plan the menu");
  await cardIn(ada, "Not Started", "Plan the menu").click();
  await addTags("Venue");
  await details(ada).getByRole("button", { name: "Add tag" }).click();
  await details(ada).getByRole("button", { name: "Change the tag Venue" }).click();
  const colors = await details(ada).locator("fieldset label").evaluateAll((swatches) =>
    swatches.map((swatch) => {
      const { color, backgroundColor } = getComputedStyle(swatch);
      return [swatch.getAttribute("title")!, color, backgroundColor] as const;
    }),
  );
  expect(new Set(colors.map(([, , background]) => background)).size).toBe(25);
  for (const [name, text, background] of colors) expect(contrast(text, background), name).toBeGreaterThanOrEqual(4.5);
});

/** WCAG's contrast between two colours written as rgb(1, 2, 3). */
function contrast(...colors: [string, string]) {
  const [dark, light] = colors
    .map((color) => {
      const [red, green, blue] = color.match(/\d+/g)!.map((part) => {
        const value = Number(part) / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
    })
    .sort((a, b) => a - b);
  return (light! + 0.05) / (dark! + 0.05);
}

test("a priority is chosen in the details, shows on the card when it presses, and groups the Board", async () => {
  await addTask("Not Started", "Plan the menu");
  await cardIn(ada, "Not Started", "Plan the menu").click();
  expect(await details(ada).getByLabel("Priority").inputValue()).toBe("Medium");
  await saved(ada, () => details(ada).getByLabel("Priority").selectOption("Urgent"));
  await details(ada).getByRole("button", { name: "Close" }).click();
  await cardIn(ada, "Not Started", "Plan the menu").getByRole("img", { name: "Urgent" }).waitFor();

  await groupBy(ada, "Priority");
  expect(await columnNames(ada)).toEqual(["Urgent", "Important", "Medium", "Low"]);
  await addTask("Important", "Book the hall");
  await cardIn(ada, "Important", "Book the hall").getByRole("img", { name: "Important" }).waitFor();
  await saved(ada, () => cardIn(ada, "Urgent", "Plan the menu").dragTo(column(ada, "Low")));
  await ada.reload();
  await cardIn(ada, "Low", "Plan the menu").waitFor();
  expect(await cardIn(ada, "Low", "Plan the menu").getByRole("img", { name: "Low" }).count()).toBe(0);
});

test("the circle beside the title completes the task, unless a subtask is open", async () => {
  await addTask("Not Started", "Plan the menu");
  await cardIn(ada, "Not Started", "Plan the menu").click();
  await details(ada).getByLabel("New subtask").fill("Ask the cook");
  await ada.keyboard.press("Enter");
  await details(ada).getByRole("button", { name: "Complete Ask the cook" }).waitFor();
  await details(ada).getByRole("button", { name: "Complete this task" }).click();
  await details(ada).getByText('Complete or cancel what is still open first: "Ask the cook".').waitFor();
  await saved(ada, () => details(ada).getByRole("button", { name: "Complete Ask the cook" }).click());
  await saved(ada, () => details(ada).getByRole("button", { name: "Complete this task" }).click());
  await expect.poll(() => details(ada).getByRole("combobox", { name: "Status", exact: true }).inputValue()).toBe("Completed");
  expect(await details(ada).getByRole("button", { name: "Complete this task" }).count()).toBe(0);

  await saved(ada, () => details(ada).getByRole("combobox", { name: "Status", exact: true }).selectOption("On Going"));
  await details(ada).getByRole("button", { name: "Complete this task" }).waitFor();
  await saved(ada, () => details(ada).getByRole("combobox", { name: "Status", exact: true }).selectOption("Cancelled"));
  await details(ada).getByRole("button", { name: "Complete this task" }).waitFor({ state: "detached" });
});

test("the circles on a card complete the task and its subtasks, and reopen the task, without opening it", async () => {
  await addTask("Not Started", "Plan the menu");
  await cardIn(ada, "Not Started", "Plan the menu").click();
  await details(ada).getByLabel("New subtask").fill("Ask the cook");
  await ada.keyboard.press("Enter");
  await details(ada).getByRole("button", { name: "Complete Ask the cook" }).waitFor();
  await details(ada).getByRole("button", { name: "Close" }).click();

  const circle = (name: string) => ada.getByRole("button", { name, exact: true });
  await circle("Complete Plan the menu").click();
  await ada.getByText('Plan the menu: Complete or cancel what is still open first: "Ask the cook".').waitFor();
  await cardIn(ada, "Not Started", "Plan the menu").waitFor();
  await saved(ada, () => circle("Complete Ask the cook").click());
  await cardIn(ada, "Not Started", "Plan the menu").getByRole("img", { name: "1 of 1 subtasks completed" }).waitFor();
  await saved(ada, () => circle("Complete Plan the menu").click());
  await column(ada, "Completed").getByText("Completed tasks").click();
  await cardIn(ada, "Completed", "Plan the menu").waitFor();
  expect(await details(ada).count()).toBe(0);

  // It never started, so that is what it goes back to.
  await saved(ada, () => circle("Reopen Plan the menu").click());
  await ada.reload();
  await cardIn(ada, "Not Started", "Plan the menu").waitFor();
  // Grace may not change it, so for her the circle is part of the card.
  await grace.goto(board);
  await cardIn(grace, "Not Started", "Plan the menu").waitFor();
  expect(await grace.getByRole("button", { name: "Complete Plan the menu" }).count()).toBe(0);
});

test.each([["a computer", null], ["a phone", phone]] as const)("the circles lie where the card shows them on %s", async (_, size) => {
  await addTask("Not Started", "Plan the menu");
  await cardIn(ada, "Not Started", "Plan the menu").click();
  await addTags("Catering");
  await details(ada).getByLabel("New subtask").fill("Ask the cook");
  await ada.keyboard.press("Enter");
  await details(ada).getByRole("button", { name: "Complete Ask the cook" }).waitFor();
  await details(ada).getByRole("button", { name: "Close" }).click();
  if (size) await ada.setViewportSize(size);
  const middle = async (place: Locator) => {
    const { x, y, width, height } = (await place.boundingBox())!;
    return [x + width / 2, y + height / 2].map(Math.round);
  };
  const card = cardIn(ada, "Not Started", "Plan the menu");
  const circle = (title: string) => middle(ada.getByRole("button", { name: `Complete ${title}` }));
  expect(await circle("Plan the menu")).toEqual(await middle(card.locator("[data-status] svg").first()));
  expect(await circle("Ask the cook")).toEqual(await middle(card.getByText("Ask the cook", { exact: true }).locator("svg")));
});

test("on a phone the task fills the screen, and the list of tags fits in it", async () => {
  await addTask("Not Started", "Plan the menu");
  await ada.setViewportSize(phone);
  await cardIn(ada, "Not Started", "Plan the menu").click();
  await addTags("Catering", "Outdoors");
  await details(ada).getByRole("button", { name: "Add tag" }).click();
  expect(await details(ada).boundingBox()).toMatchObject({ x: 0, ...phone });
  expect(await details(ada).evaluate(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth)).toBe(0);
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
  await cardIn(ada, "Not Started", "Plan the menu Unplaced 1 day 1 file").click();

  await details(ada).getByRole("button", { name: "Remove the link to Menu" }).click();
  await link.waitFor({ state: "detached" });
});

test("whoever may not change a task reads its bucket, tags and files, and can't change the buckets", async () => {
  await addBuckets("Food");
  await addTask("Food", "Plan the menu");
  await cardIn(ada, "Food", "Plan the menu").click();
  await addTags("Catering");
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
  await details(grace).getByText("Medium").waitFor();
  await details(grace).getByRole("link", { name: "Menu" }).waitFor();
  expect(await details(grace).getByRole("button").allTextContents()).toEqual(["", "Take this task", "Make it repeat", "Add subtask"]);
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
