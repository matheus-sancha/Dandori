import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* Subtasks in a task's details and on its card. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let sessions: Awaited<ReturnType<typeof signIn>>[];
let ada: Page;
let grace: Page;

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

/** Each test starts with the details open of a task in a new project that Ada leads and Grace is in. */
beforeEach(async () => {
  [ada, grace] = (await Promise.all(sessions.map((storageState) => chrome.newPage({ baseURL: app.url, storageState })))) as [Page, Page];
  await ada.goto("/projects/new");
  await ada.getByLabel("Name").fill("Spring fair");
  await ada.getByRole("button", { name: "Create the project" }).click();
  await ada.getByRole("link", { name: "Go to the Board" }).click();
  await ada.waitForURL("**/board");
  const board = new URL(ada.url()).pathname;
  await ada.goto(board.replace("board", "members"));
  await ada.getByRole("button", { name: "Add", exact: true }).click();
  await ada.getByRole("button", { name: "Remove Grace Hopper" }).waitFor();
  await ada.goto(board);
  await ada.getByRole("button", { name: "Add task" }).click();
  await ada.getByLabel("Title of the new task").fill("Plan the menu");
  await ada.keyboard.press("Enter");
  await card(ada).click();
  await details(ada).waitFor();
  return () => Promise.all([ada.context().close(), grace.context().close()]);
});

const card = (page: Page) => page.getByRole("link", { name: "Plan the menu" });
const details = (page: Page) => page.getByRole("dialog");
const subtask = (page: Page, title: string) => details(page).getByRole("listitem").filter({ hasText: title });
/** The one of the task comes before those of its subtasks. */
const taskStatus = () => details(ada).getByLabel("Status").first();
const progress = (page: Page) => details(page).locator("dl > div").filter({ hasText: "Progress" }).locator("dd");

async function split(...titles: string[]) {
  for (const title of titles) {
    await details(ada).getByLabel("New subtask").fill(title);
    await ada.keyboard.press("Enter");
    await subtask(ada, title).waitFor();
    await expect.poll(() => details(ada).getByLabel("New subtask").inputValue()).toBe("");
  }
}

test("a card names three open subtasks and says how many more there are", async () => {
  await split("Choose the soup", "Choose the cake", "Order drinks", "Rent plates", "Print the menu");
  await details(ada).getByRole("button", { name: "Complete Choose the cake" }).click();
  await subtask(ada, "Choose the cake").getByText("Completed").first().waitFor();
  await details(ada).getByRole("button", { name: "Close" }).click();

  await card(ada).getByText("+1 more").waitFor();
  await card(ada).getByRole("img", { name: "1 of 5 subtasks completed" }).waitFor();
  for (const title of ["Choose the soup", "Order drinks", "Rent plates"]) await card(ada).getByText(title).waitFor();
  for (const title of ["Choose the cake", "Print the menu"]) expect(await card(ada).getByText(title).count()).toBe(0);
});

test("the circle of a completed subtask reopens it, unless its task is Completed", async () => {
  await split("Choose the soup");
  await details(ada).getByRole("button", { name: "Complete Choose the soup" }).click();
  await details(ada).getByRole("button", { name: "Reopen Choose the soup" }).click();
  await subtask(ada, "Choose the soup").locator("summary").getByText("Not Started").waitFor();
  await details(ada).getByRole("button", { name: "Complete Choose the soup" }).click();
  await expect.poll(() => progress(ada).textContent()).toBe("100%");
  await details(ada).getByRole("button", { name: "Complete this task" }).click();
  await details(ada).getByText("Finished", { exact: true }).waitFor();
  await details(ada).getByRole("button", { name: "Reopen Choose the soup" }).click();
  await details(ada).getByText("A task that is Completed can't have open subtasks.").waitFor();
  await details(ada).getByRole("button", { name: "Reopen this task" }).click();
  await expect.poll(() => taskStatus().inputValue()).toBe("Not Started");
});

test("a subtask changes in the details, and its task follows", async () => {
  await details(ada).getByRole("spinbutton", { name: "Progress in %" }).waitFor();
  await split("Choose the soup", "Choose the cake");
  await details(ada).getByRole("spinbutton", { name: "Progress in %" }).waitFor({ state: "detached" });

  const soup = subtask(ada, "Choose the soup");
  await soup.getByText("Choose the soup").first().click();
  await soup.getByLabel("Progress in %").fill("50");
  await ada.keyboard.press("Enter");
  await expect.poll(() => progress(ada).textContent()).toBe("25%");
  await soup.getByLabel("Due date").fill("2026-03-05");
  await ada.keyboard.press("Enter");
  await soup.getByLabel("Status").selectOption("On Going");
  await soup.getByText("05/03/26").waitFor();
  await expect.poll(() => taskStatus().inputValue()).toBe("On Going");
  await soup.getByLabel("Assign the subtask to").selectOption("Grace Hopper");
  await soup.getByRole("button", { name: "Take Grace Hopper off this subtask" }).waitFor();
  await soup.getByLabel("Title").fill("Choose two soups");
  await ada.keyboard.press("Enter");
  await subtask(ada, "Choose two soups").getByRole("img", { name: "Assigned to Grace Hopper" }).waitFor();
});

test("completing a task with open subtasks names them, and the task stays as it was", async () => {
  await split("Choose the soup", "Choose the cake");
  await taskStatus().selectOption("Completed");
  await details(ada).getByText('Complete or cancel what is still open first: "Choose the soup" and "Choose the cake".').waitFor();
  expect(await taskStatus().inputValue()).toBe("Not Started");

  for (const title of ["Choose the soup", "Choose the cake"]) {
    await details(ada).getByRole("button", { name: `Complete ${title}` }).click();
    await subtask(ada, title).getByText("Completed").first().waitFor();
  }
  await expect.poll(() => progress(ada).textContent()).toBe("100%");
  await taskStatus().selectOption("Completed");
  await details(ada).getByText("Finished", { exact: true }).waitFor();

  await details(ada).getByLabel("New subtask").fill("Wash up");
  await ada.keyboard.press("Enter");
  await details(ada).getByText("A task that is Completed can't have open subtasks.").waitFor();
});

test("a Member changes the subtask they hold, reads the others, and can add one", async () => {
  await split("Choose the soup", "Choose the cake");
  await subtask(ada, "Choose the soup").getByText("Choose the soup").first().click();
  await subtask(ada, "Choose the soup").getByLabel("Assign the subtask to").selectOption("Grace Hopper");
  await subtask(ada, "Choose the soup").getByRole("button", { name: "Take Grace Hopper off this subtask" }).waitFor();

  await grace.goto(ada.url());
  await details(grace).getByRole("button", { name: "Complete Choose the soup" }).click();
  await subtask(grace, "Choose the soup").getByText("Completed").first().waitFor();
  expect(await subtask(grace, "Choose the cake").getByRole("button").count()).toBe(0);
  expect(await subtask(grace, "Choose the cake").locator("details").count()).toBe(0);
  // She can't change the new one afterwards unless it is hers, so she says so now.
  await details(grace).getByRole("textbox", { name: "New subtask" }).fill("Order drinks");
  await details(grace).getByLabel("Assign the new subtask to").selectOption("Grace Hopper");
  await details(grace).getByRole("button", { name: "Add subtask" }).click();
  await details(grace).getByRole("button", { name: "Complete Order drinks" }).waitFor();
});

test.each(["light", "dark"] as const)("with subtasks, a phone scrolls only down, and the %s accent can be replaced", async (colorScheme) => {
  await split("Choose the soup with the long name that needs more than one line on a phone");
  await ada.emulateMedia({ colorScheme });
  await ada.setViewportSize(phone);
  await subtask(ada, "Choose the soup").getByText("Choose the soup").first().click();
  await subtask(ada, "Choose the soup").getByLabel("Status").selectOption("On Going");
  await subtask(ada, "Choose the soup").getByText("On Going").first().waitFor();
  const fits = await subtask(ada, "Choose the soup").evaluate((item) =>
    [...item.querySelectorAll("*")].every((part) => part.getBoundingClientRect().right <= item.getBoundingClientRect().right),
  );
  expect(fits).toBe(true);
  // Only the Board behind the details does.
  expect(await findSidewaysScrolling(ada)).toEqual([expect.stringContaining("board")]);
  await expectAccentToBeReplaceable(ada);
});
