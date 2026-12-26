import type { Browser, Locator, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, onTestFinished, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { taskStatuses } from "../src/model.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let adasSession: Awaited<ReturnType<typeof signIn>>;
let page: Page;

beforeAll(async () => {
  database = await createDatabase();
  await migrate(database.url);
  app = await startApp({ ...inject("appSettings"), DATABASE_URL: database.url, ALLOWED_GITHUB_ACCOUNTS: "ada-l,grace-h" });
  chrome = await launchChrome();
  adasSession = await signIn(chrome, app.url, "ada-l");
}, 30_000);

afterAll(async () => {
  await chrome.close();
  app.stop();
  await database.drop();
});

/** Each test starts on the empty Board of a new project of Ada's. */
beforeEach(async () => {
  page = await chrome.newPage({ baseURL: app.url, storageState: adasSession });
  await page.goto("/projects/new");
  await page.getByLabel("Name").fill("Spring fair");
  await page.getByLabel("Start date").fill("2026-03-01");
  await page.getByRole("button", { name: "Create the project" }).click();
  await page.getByRole("link", { name: "Go to the Board" }).click();
  await page.waitForURL("**/board");
  return () => page.context().close();
});

const column = (status: string) => page.getByRole("region", { name: status, exact: true });
const card = (title: string) => page.getByRole("link", { name: title });
const newTitle = () => page.getByLabel("Title of the new task");
const details = () => page.getByRole("dialog");
const reasonIn = (place: Page | Locator) => place.locator("[role=alert]:not(#__next-route-announcer__)").textContent();

async function addTask(title: string) {
  if (!(await newTitle().isVisible())) await page.getByRole("button", { name: "Add task" }).click();
  await newTitle().fill(title);
  await page.keyboard.press("Enter");
  await column("Not Started").getByRole("link", { name: title }).waitFor();
}

/** Does something that sends a change to the server, and waits until it is there. */
async function saved(doIt: () => Promise<void>) {
  const answer = page.waitForResponse((response) => response.request().method() === "POST");
  await doIt();
  await (await answer).finished();
}

test("a project is listed under its name, and both its name and start date can change later", async () => {
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Name").fill("Summer fair");
  await page.getByLabel("Start date").fill("2026-06-01");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByText("Saved").waitFor();
  expect(await page.getByRole("heading", { level: 1 }).textContent()).toBe("Summer fair");

  await page.getByRole("link", { name: "Projects" }).click();
  await page.getByRole("link", { name: "Summer fair" }).click();
  await page.getByRole("heading", { name: "Nothing planned yet" }).waitFor();
});

test("the Board has a column per status, and dragging a card to another one changes its status", async () => {
  expect(await page.locator("section h2").allTextContents()).toEqual([...taskStatuses]);
  await addTask("Book the hall");
  await addTask("Print the posters");

  await saved(() => card("Book the hall").dragTo(column("On Going")));
  await page.reload();
  expect(await column("On Going").getByRole("link").allTextContents()).toEqual([expect.stringContaining("Book the hall")]);
  expect(await column("Not Started").getByRole("link").count()).toBe(1);
});

test("Add task turns into a field that stays open for the next title, and closes when it is left empty", async () => {
  const button = page.getByRole("button", { name: "Add task" });
  await button.click();
  await newTitle().click();
  await page.keyboard.type("Book the hall");
  await page.keyboard.press("Enter");
  await card("Book the hall Unplaced 1 day").waitFor();
  await page.keyboard.type("Print the posters");
  await page.keyboard.press("Enter");
  await card("Print the posters Unplaced 1 day").waitFor();

  await page.getByRole("heading", { name: "Paused" }).click();
  await newTitle().waitFor({ state: "detached" });
  await button.waitFor();
});

test("a title that isn't added yet stays when something else is clicked, and Escape gives it up", async () => {
  const button = page.getByRole("button", { name: "Add task" });
  await button.click();
  await page.keyboard.type("Book the hall");
  await page.getByRole("heading", { name: "Paused" }).click();
  expect(await newTitle().inputValue()).toBe("Book the hall");

  await newTitle().press("Escape");
  await newTitle().waitFor({ state: "detached" });
  expect(await button.evaluate((element) => element === document.activeElement)).toBe(true);
  await page.keyboard.press("Enter");
  expect(await newTitle().inputValue()).toBe("");
});

test("a new task that can't be saved comes back with the reason, also when its field is closed by then", async () => {
  let fail = () => {};
  const isTimeToFail = new Promise<void>((resolve) => (fail = resolve));
  await page.route("**/board*", async (route) => {
    await isTimeToFail;
    await route.abort();
  });
  await page.getByRole("button", { name: "Add task" }).click();
  await page.keyboard.type("Book the hall");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Paused" }).click();
  await newTitle().waitFor({ state: "detached" });

  fail();
  await newTitle().waitFor();
  expect(await newTitle().inputValue()).toBe("Book the hall");
  expect(await reasonIn(column("Not Started"))).toContain("wasn’t saved");

  await newTitle().press("Escape");
  await page.keyboard.press("Enter");
  await newTitle().waitFor();
  expect(await column("Not Started").getByRole("alert").count()).toBe(0);
});

test("a card says how long the task takes, how far it is and when it is due or finished", async () => {
  await addTask("Book the hall");
  const today = await card("Book the hall").textContent().then((text) => text!.match(/\d\d\/\d\d\/\d\d$/)![0]);
  const [day, month, year] = today.split("/").map(Number) as [number, number, number];
  const later = new Date(2000 + year, month - 1, day + 2);
  const inTwoDays = later.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "2-digit" });

  await card("Book the hall").click();
  await saved(async () => {
    await details().getByLabel("Duration in days").fill("3");
    await page.keyboard.press("Enter");
  });
  await saved(async () => {
    await details().getByLabel("Progress in %").fill("40");
    await page.keyboard.press("Enter");
  });
  await saved(async () => void (await details().getByLabel("Status").selectOption("On Going")));
  await details().locator("dl > div", { hasText: `Due${inTwoDays}` }).waitFor();
  await details().getByRole("button", { name: "Close" }).click();
  await column("On Going").getByRole("link", { name: `Book the hall Unplaced 3 days 40% Due ${inTwoDays} Not assigned`, exact: true }).waitFor();

  await saved(() => card("Book the hall").dragTo(column("Completed")));
  await column("Completed").getByText("Completed tasks").click();
  await column("Completed").getByRole("link", { name: `Book the hall Unplaced 3 days Finished ${today} Not assigned`, exact: true }).waitFor();
});

test("a card's date is called due until the finish is saved", async () => {
  await addTask("Book the hall");
  let answer = () => {};
  const isTimeToAnswer = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/board*", async (route) => {
    await isTimeToAnswer;
    await route.continue();
  }, { times: 1 });

  await card("Book the hall").dragTo(column("Completed"));
  await column("Completed").getByText("Completed tasks").click();
  await column("Completed").getByRole("img", { name: "Due" }).waitFor();
  answer();
  await column("Completed").getByRole("img", { name: "Finished" }).waitFor();
});

test("a task of a project that starts later is due counting from that start", async () => {
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Start date").fill("2098-03-31");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByText("Saved").waitFor();
  await page.getByRole("link", { name: "Board" }).click();
  await addTask("Book the hall");
  await card("Book the hall Unplaced 1 day Due 31/03/98").waitFor();
});

test("dropping something else on the Board moves nothing", async () => {
  await addTask("Book the hall");
  await saved(() => card("Book the hall").dragTo(column("On Going")));
  // After a move, a column only takes something else if it still thinks that card is being dragged.
  const isTaken = await column("Paused").evaluate((element) => {
    const event = new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() });
    return !element.dispatchEvent(event);
  });
  expect(isTaken).toBe(false);
});

test("the details change a task field by field, and close with Back", async () => {
  await addTask("Book the hall");
  await card("Book the hall").click();
  expect(await details().getByLabel("Duration in days").inputValue()).toBe("1");

  await saved(async () => {
    await details().getByLabel("Title").fill("Book the town hall");
    await page.keyboard.press("Enter");
  });
  await saved(async () => {
    await details().getByLabel("Duration in days").fill("3");
    await details().getByLabel("Notes").focus();
  });
  await saved(async () => void (await details().getByLabel("Status").selectOption("On Going")));
  await details().getByText("Started", { exact: true }).waitFor();

  // Leaving with Back while still typing keeps what was typed.
  await details().getByLabel("Notes").fill("Ask for the big room.");
  await saved(async () => void (await page.goBack()));
  await details().waitFor({ state: "detached" });
  await column("On Going").getByRole("link", { name: "Book the town hall Unplaced 3 days" }).waitFor();

  await card("Book the town hall").click();
  await page.reload();
  expect(await details().getByLabel("Notes").inputValue()).toBe("Ask for the big room.");
});

test("a refused change says why, also when the details are already closed", async () => {
  await addTask("Book the hall");
  await card("Book the hall").click();
  const duration = details().getByLabel("Duration in days");
  await duration.fill("0");
  await details().getByLabel("Notes").focus();
  expect(await reasonIn(details())).toBe("The duration has to be a whole number of days, 1 or more.");
  expect(await duration.inputValue()).toBe("0");

  await duration.fill("1.5");
  await details().getByRole("button", { name: "Close" }).click();
  await page.getByText("Book the hall: The duration has to be a whole number of days, 1 or more.").waitFor();
  await card("Book the hall Unplaced 1 day").waitFor();

  // It was about that task, so another one doesn't repeat it.
  await addTask("Print the posters");
  await card("Print the posters").click();
  await details().waitFor();
  expect(await details().getByRole("alert").count()).toBe(0);
});

test("the message about a refused change can be closed, and isn't repeated on the Board behind the details", async () => {
  await addTask("Book the hall");
  await card("Book the hall").click();
  await details().getByLabel("New subtask").fill("Ask for the key");
  await page.keyboard.press("Enter");
  await details().getByRole("button", { name: "Complete Ask for the key" }).waitFor();
  const openSubtask = 'Complete or cancel what is still open first: "Ask for the key".';
  const closeMessage = (place: Page | Locator) => place.getByRole("button", { name: "Dismiss this message" });

  await details().getByLabel("Status").first().selectOption("Completed");
  await details().getByText(openSubtask).waitFor();
  await closeMessage(details()).click();
  expect(await page.getByText(openSubtask).count()).toBe(0);

  const duration = details().getByLabel("Duration in days");
  const wrongDuration = page.getByText("The duration has to be");
  let changes = 0;
  page.on("request", (request) => request.method() === "POST" && changes++);
  await duration.fill("0");
  await page.keyboard.press("Enter");
  await wrongDuration.waitFor();
  await closeMessage(details()).click();
  await page.keyboard.press("Enter");
  await wrongDuration.waitFor();
  await closeMessage(details()).click();
  await details().getByLabel("Notes").focus();
  await details().getByRole("button", { name: "Close" }).click();
  await details().waitFor({ state: "detached" });
  // Nothing asks for the refused change again, so nothing refuses it again.
  await saved(() => addTask("Print the posters"));
  expect(changes).toBe(3);
  expect(await wrongDuration.count()).toBe(0);

  await card("Book the hall").click();
  await details().getByLabel("Status").first().selectOption("Completed");
  await details().getByText(openSubtask).waitFor();
  await page.goBack();
  await details().waitFor({ state: "detached" });
  expect(await page.getByText(openSubtask).count()).toBe(0);

  await card("Book the hall").dragTo(column("Completed"));
  await page.getByText(`Book the hall: ${openSubtask}`).waitFor();
  // Another change to the task that is saved answers it.
  await card("Book the hall").click();
  await details().getByText(openSubtask).waitFor();
  await duration.fill("2");
  await page.keyboard.press("Enter");
  await details().getByText(openSubtask).waitFor({ state: "detached" });
  await details().getByRole("button", { name: "Close" }).click();

  await card("Book the hall").dragTo(column("Completed"));
  await closeMessage(page).click();
  expect(await page.getByText(openSubtask).count()).toBe(0);
});

test.each([
  ["a move", "the button"],
  ["a move", "Back"],
  ["a field", "the button"],
  ["a field", "Back"],
])("%s that is refused after %s closed the details says why on the Board", async (change, way) => {
  await addTask("Book the hall");
  await card("Book the hall").click();
  await details().getByLabel("New subtask").fill("Ask for the key");
  await page.keyboard.press("Enter");
  await details().getByRole("button", { name: "Complete Ask for the key" }).waitFor();
  await page.route("**/board*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.continue();
  }, { times: 1 });
  if (change === "a move") await details().getByLabel("Status").first().selectOption("Completed");
  else {
    await details().getByLabel("Duration in days").fill("0");
    await page.keyboard.press("Enter");
  }
  if (way === "Back") await page.goBack();
  else await details().getByRole("button", { name: "Close" }).click();
  await details().waitFor({ state: "detached" });
  const reason = change === "a move" ? "Complete or cancel what is still open first" : "The duration has to be a whole number of days";
  await page.getByText(`Book the hall: ${reason}`).waitFor();
});

test("the message about refused project settings can be closed, and shows again when they are refused again", async () => {
  await page.goto(page.url().replace("board", "settings"));
  const refusal = page.getByText("Give the project a name.");
  for (const name of [" ", "  "]) {
    await page.getByLabel("Name").fill(name);
    await page.getByRole("button", { name: "Save" }).click();
    await refusal.waitFor();
    await page.getByRole("button", { name: "Dismiss this message" }).click();
    expect(await refusal.count()).toBe(0);
  }
});

test("a change from a page that is older than Dandori asks to reload it", async () => {
  await addTask("Book the hall");
  // What Next.js answers when an update has replaced the code behind a page.
  await page.route("**/board*", (route) => route.fulfill({ status: 404, headers: { "x-nextjs-action-not-found": "1" } }), { times: 1 });
  await card("Book the hall").dragTo(column("Paused"));
  expect(await reasonIn(page)).toBe("Book the hall: Dandori was updated since you opened this page. Reload it and try again.");
});

test("a change that can't reach Dandori says so, and the card goes back", async () => {
  await addTask("Book the hall");
  await page.context().setOffline(true);
  await card("Book the hall").dragTo(column("Paused"));
  expect(await reasonIn(page)).toBe("Book the hall: That wasn’t saved. Check your connection and try again.");
  await column("Not Started").getByRole("link", { name: "Book the hall" }).waitFor();

  await newTitle().fill("Print the posters");
  await page.keyboard.press("Enter");
  await column("Not Started").getByText("That wasn’t saved.").waitFor();
  expect(await newTitle().inputValue()).toBe("Print the posters");

  // Notes typed without a connection are sent again when the task is closed.
  await card("Book the hall").click();
  await details().getByLabel("Notes").fill("Ask for the big room.");
  await details().getByLabel("Title").focus();
  await details().getByRole("alert").nth(1).waitFor();
  await page.context().setOffline(false);
  await saved(() => details().getByRole("button", { name: "Close" }).click());
  await page.reload();
  await card("Book the hall").click();
  expect(await details().getByLabel("Notes").inputValue()).toBe("Ask for the big room.");

  // Closing the message under a field doesn't try again.
  await page.context().setOffline(true);
  await details().getByLabel("Duration in days").fill("2");
  await page.keyboard.press("Enter");
  await details().getByRole("alert").waitFor();
  await details().getByRole("button", { name: "Dismiss this message" }).click();
  await details().getByLabel("Status").selectOption("Paused");
  await details().getByRole("alert").waitFor();
  expect(await details().getByRole("alert").count()).toBe(1);
});

test.for(Array.from({ length: 40 }, () => 1))("x%i a save that fails late doesn't bring older text back", async (rate) => {
  const log: string[] = []; const t0 = Date.now(); const L = (t: string) => log.push(`${Date.now() - t0} ${t}`);
  let done = false; onTestFinished(() => { clearTimeout(snapshot); if (!done) console.log(`LOG x${rate}\n${log.join("\n")}`); });
  page.on("request", (r) => r.url().includes("/projects") && L(`> ${r.method()} ${r.url().slice(21)}`));
  page.on("response", (r) => r.url().includes("/projects") && L(`< ${r.status()} ${r.request().method()}`));
  page.on("framenavigated", (r) => L(`nav ${r.url().slice(21)}`));
  page.on("requestfailed", (r) => L(`x ${r.method()} ${r.url().slice(21)}`));
  const snapshot = setTimeout(async () => {
    L(`STUCK at ${page.url()}`);
    L(await page.evaluate(() => JSON.stringify({ dialogs: [...document.querySelectorAll("dialog")].map((d) => [d.open, d.innerText.slice(0, 200)]), focus: document.activeElement?.outerHTML.slice(0, 200), notes: [...document.querySelectorAll("textarea")].map((t) => t.value), alerts: [...document.querySelectorAll("[role=alert]")].map((t) => t.textContent), body: document.body.innerText.slice(0, 400) })).catch(String));
  }, 9_000);
  L("step 1");
  await addTask("Book the hall");
  L("step 2");
  await card("Book the hall").click();
  const notes = details().getByLabel("Notes");
  await page.route("**/board*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.abort();
  }, { times: 1 });

  L("step 3");
  await notes.fill("Older text");
  L("step 4");
  await details().getByLabel("Title").focus();
  L("step 5");
  await saved(async () => {
    await notes.fill("Newer text");
    await details().getByLabel("Title").focus();
  });
  L("step 6");
  await details().getByRole("button", { name: "Close" }).click();
  L("step 7");
  await details().waitFor({ state: "detached" });
  // Were the older text sent now, it would arrive before this task.
  L("step 8");
  await addTask("Print the posters");
  L("step 9");
  await page.reload();
  L("step 10");
  await card("Book the hall").click();
  L("step 11");
  expect(await notes.inputValue()).toBe("Newer text");
  done = true;
});

test("Completed tasks are folded away", async () => {
  await addTask("Book the hall");
  await saved(() => card("Book the hall").dragTo(column("Completed")));
  const fold = column("Completed").getByText("Completed tasks");
  await fold.waitFor();
  expect(await card("Book the hall").isVisible()).toBe(false);

  await fold.click();
  await card("Book the hall").click();
  await details().getByText("100%").waitFor();
  await details().getByText("Finished").waitFor();
});

test("on a phone only the Board scrolls sideways, and a task fills the screen", async () => {
  await addTask("Book the hall");
  await page.setViewportSize(phone);
  const board = page.url();
  for (const address of ["/projects", board.replace("board", "members"), board.replace("board", "settings")]) {
    await page.goto(address);
    expect(await findSidewaysScrolling(page)).toEqual([]);
  }
  await page.goto(board);
  expect(await findSidewaysScrolling(page)).toEqual([expect.stringContaining("board")]);
  // The last column can be reached by scrolling the Board itself.
  await column("Cancelled").scrollIntoViewIfNeeded();
  expect((await column("Cancelled").boundingBox())!.x).toBeGreaterThanOrEqual(0);

  await card("Book the hall").click();
  // Once it has finished sliding in.
  await expect.poll(() => details().boundingBox()).toEqual({ x: 0, y: 0, ...phone });
  expect(await findSidewaysScrolling(page)).toEqual([expect.stringContaining("board")]);
});

test.each(["light", "dark"] as const)("replacing the accent leaves none of the old %s one on the Board", async (colorScheme) => {
  await page.emulateMedia({ colorScheme });
  await addTask("Book the hall");
  await saved(() => card("Book the hall").dragTo(column("On Going")));
  await card("Book the hall").click();
  await expectAccentToBeReplaceable(page);
});

test("someone who isn't a member doesn't see the project", async () => {
  await addTask("Book the hall");
  const board = page.url();
  const gracesPage = await chrome.newPage({ baseURL: app.url, storageState: await signIn(chrome, app.url, "grace-h") });
  const others = ["members", "settings"].map((view) => board.replace("board", view));
  for (const address of [board, ...others, "/projects/not-an-id/board", "/projects/not-an-id/members", "/projects/not-an-id/settings"]) {
    expect((await gracesPage.goto(address))!.status()).toBe(404);
    await gracesPage.getByRole("heading", { name: "There is no such project" }).waitFor();
  }
  expect(await gracesPage.content()).not.toContain("Spring fair");
  await gracesPage.goto("/projects");
  await gracesPage.getByRole("heading", { name: "No projects yet" }).waitFor();
});
