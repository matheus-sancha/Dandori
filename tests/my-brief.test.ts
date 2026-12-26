import type { Browser, Locator, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* My brief of Ada, who leads the Spring fair and is a Member of the Playground. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let session: Awaited<ReturnType<typeof signIn>>;
let ada: Page;
let fair: string;
let playground: string;

beforeAll(async () => {
  database = await createDatabase();
  await migrate(database.url);
  app = await startApp({ ...inject("appSettings"), DATABASE_URL: database.url, ALLOWED_GITHUB_ACCOUNTS: "ada-l,grace-h" });
  chrome = await launchChrome();
  session = await signIn(chrome, app.url, "ada-l");
  await signIn(chrome, app.url, "grace-h");
  await run(
    `insert into dandori.people (id, kind, name, icon, owner_id, token_hash)
     select gen_random_uuid(), 'agent', 'Scout', 'Researcher', id, 'not a real one' from dandori.people where github_login = 'ada-l'`,
  );
}, 30_000);

afterAll(async () => {
  await chrome.close();
  app.stop();
  await database.drop();
});

beforeEach(async () => {
  ada = await chrome.newPage({ baseURL: app.url, storageState: session, viewport: { width: 1280, height: 900 } });
  // My brief would show the projects of the other tests too.
  await run("truncate dandori.projects cascade");
  fair = await addProject("Spring fair", { "Ada Lovelace": "Lead", "Grace Hopper": "Member", Scout: "Member" });
  playground = await addProject("Playground", { "Grace Hopper": "Lead", "Ada Lovelace": "Member" });
  return () => ada.context().close();
});

const run = (text: string, values: unknown[] = []) => query(database.url, text, values);

async function addProject(name: string, members: Record<string, string>): Promise<string> {
  const [{ id }] = (await run("insert into dandori.projects (name, start_date) values ($1, '2026-01-05') returning id", [name])) as [{ id: string }];
  for (const [person, role] of Object.entries(members)) {
    await run("insert into dandori.memberships (project_id, person_id, role) select $1, id, $3 from dandori.people where name = $2", [id, person, role]);
  }
  return id;
}

type Seed = { status?: string; holder?: string; reviewer?: string; after?: string; startsIn?: number; quietFor?: number; blockedBy?: string };

async function addTask(project: string, title: string, { status = "Not Started", holder, reviewer, after, startsIn, quietFor = 0, blockedBy }: Seed = {}) {
  const today = "(now() at time zone 'America/Sao_Paulo')::date";
  await run(
    `insert into dandori.tasks (project_id, title, duration, status, reviewer_id, earliest_start, actual_start, actual_finish, created_at)
     values ($1, $2, 2, $3, (select id from dandori.people where name = $4), ${today} + $5::integer,
       case when $3 <> 'Not Started' then ${today} end, case when $3 = 'Completed' then ${today} end,
       now() - interval '1 hour' + (select count(*) from dandori.tasks where project_id = $1) * interval '1 minute')`,
    [project, title, status, reviewer, startsIn],
  );
  await run(
    `insert into dandori.task_assignees (task_id, project_id, person_id)
     select tasks.id, project_id, people.id from dandori.tasks, dandori.people where project_id = $1 and title = $2 and people.name = $3`,
    [project, title, holder],
  );
  await run(
    `insert into dandori.dependencies (project_id, predecessor_id, successor_id, type)
     select $1, first.id, second.id, 'Finish to Start' from dandori.tasks as first, dandori.tasks as second
     where first.project_id = $1 and second.project_id = $1 and first.title = $3 and second.title = $2`,
    [project, title, after],
  );
  await run(
    `insert into dandori.activity_entries (project_id, task_id, author_id, at, action, changes, note, is_blocked)
     select project_id, tasks.id, people.id, now() - make_interval(days => $3),
       case when $4::text is null then 'added the task' else 'posted a note' end, '{}', $4, $4 is not null
     from dandori.tasks, dandori.people where project_id = $1 and title = $2 and people.name = 'Grace Hopper'`,
    [project, title, quietFor, blockedBy],
  );
}

/** Two things need Ada in the Spring fair, and one in the Playground. */
async function planBoth() {
  await addTask(fair, "Book the hall", { status: "In Review", holder: "Grace Hopper", reviewer: "Ada Lovelace" });
  await addTask(fair, "Print the posters", { holder: "Ada Lovelace", after: "Book the hall" });
  await addTask(fair, "Order the food", { holder: "Scout", after: "Print the posters" });
  await addTask(playground, "Paint the swings", { status: "On Going", holder: "Ada Lovelace", blockedBy: "Which colour?" });
  await addTask(playground, "Mow the lawn", { status: "On Going", holder: "Ada Lovelace" });
  await addTask(playground, "Test the slide", { status: "In Review", holder: "Ada Lovelace", reviewer: "Grace Hopper" });
  await addTask(playground, "Sweep the path");
  await addTask(playground, "Open the gate", { holder: "Ada Lovelace", startsIn: 40 });
  await addTask(playground, "Buy the sand", { status: "Completed", holder: "Ada Lovelace" });
}

const group = (name: string) => ada.getByRole("main").getByRole("region", { name, exact: true });
const titles = (name: string) => group(name).getByRole("listitem").locator("strong").allInnerTexts();
const link = (title: string) => ada.getByRole("main").getByRole("listitem").getByRole("link").filter({ has: ada.getByText(title, { exact: true }) });
const task = (title: string) => ada.getByRole("region", { name: title, exact: true });
const badge = () => ada.getByRole("navigation", { name: "Main" }).getByRole("img");
const expectNeeds = async (needs: string[]) => {
  await expect.poll(() => titles("Needs you")).toEqual(needs);
  if (needs.length === 0) await expect.poll(() => badge().count()).toBe(0);
  else await expect.poll(() => badge().getAttribute("aria-label")).toBe(needs.length === 1 ? "1 task needs you" : `${needs.length} tasks need you`);
};

test("My brief gathers what someone has to do in all their projects", async () => {
  await planBoth();
  await ada.goto("/brief");
  await expectNeeds(["Book the hall", "Paint the swings", "Order the food"]);
  const texts = (await group("Needs you").getByRole("listitem").allInnerTexts()).map((text) => text.split("\n").filter(Boolean));
  expect(texts.map(([title, , why, project]) => [title, why, project])).toEqual([
    ["Book the hall", "Grace Hopper is waiting for your review", "Spring fair"],
    ["Paint the swings", "Blocked: Which colour?", "Playground"],
    ["Order the food", "Pick a reviewer for the work of Scout", "Spring fair"],
  ]);
  expect(await titles("In progress")).toEqual(["Mow the lawn"]);
  await group("Up next").getByText("Waits for Book the hall").waitFor();
  await group("Waiting on others").getByText("Grace Hopper is reviewing it").waitFor();
  await group("Free to pick up").getByText("2 days, added by Grace Hopper").waitFor();
  await group("Finished lately").getByText("Finished today").waitFor();
  expect(await link("Open the gate").isVisible()).toBe(false);
  await group("Later").getByText("Later").click();
  await link("Open the gate").waitFor();
});

test("a task is approved, unblocked, given a reviewer and finished beside the list, which follows without a reload", async () => {
  await planBoth();
  await ada.goto("/brief");
  // The first one is open from the start, and stays open once it is dealt with.
  await task("Book the hall").getByRole("button", { name: "Approve" }).click();
  await expectNeeds(["Paint the swings", "Order the food"]);
  await expect.poll(() => task("Book the hall").getByLabel("Status").inputValue()).toBe("Completed");
  await group("Up next").getByText(/^Can start on/).waitFor();

  await link("Paint the swings").click();
  await task("Paint the swings").getByText("Which colour?").waitFor();
  await task("Paint the swings").getByRole("link", { name: /^Activity/ }).click();
  await task("Paint the swings").getByLabel("New note").fill("Green.");
  await task("Paint the swings").getByRole("button", { name: "Post" }).click();
  await expectNeeds(["Order the food"]);
  expect(await titles("In progress")).toEqual(["Paint the swings", "Mow the lawn"]);

  await link("Order the food").click();
  await task("Order the food").getByLabel("Reviewer").selectOption("Grace Hopper");
  await expectNeeds([]);
  await group("Needs you").getByText("Nothing needs you now.").waitFor();

  await link("Mow the lawn").click();
  await task("Mow the lawn").getByRole("button", { name: "Complete this task" }).click();
  await expect.poll(() => titles("Finished lately")).toContain("Mow the lawn");
  expect(await titles("In progress")).toEqual(["Paint the swings"]);
  // The next one opens where Back leads to the one before.
  await ada.goBack();
  await task("Order the food").waitFor();
});

/**
 * Clicks an element at the moment that the answer to the next change arrives. The browser is slowed down, so that it is
 * still working on that answer.
 */
async function clickOnAnswer(element: Locator) {
  const browser = await ada.context().newCDPSession(ada);
  await browser.send("Emulation.setCPUThrottlingRate", { rate: 20 });
  await element.evaluate((element: HTMLElement) => {
    const { fetch } = window;
    window.fetch = async (...request) => {
      const answer = await fetch(...request);
      if (request[1]?.method === "POST") {
        window.fetch = fetch;
        void answer.clone().text().then(() => setTimeout(() => element.click()));
      }
      return answer;
    };
  });
}

test("Back leads to the task before, also when the next one was opened just as a change was saved", async () => {
  await planBoth();
  await ada.goto("/brief");
  await link("Order the food").click();
  await clickOnAnswer(link("Mow the lawn"));
  await task("Order the food").getByLabel("Reviewer").selectOption("Grace Hopper");
  await task("Mow the lawn").waitFor();
  await expectNeeds(["Book the hall", "Paint the swings"]);
  await ada.goBack();
  await task("Order the food").waitFor();
});

test("the circle in the list finishes a task, which leaves the open one as it is", async () => {
  await planBoth();
  await ada.goto("/brief");
  await task("Book the hall").waitFor();
  await group("In progress").getByRole("button", { name: "Complete Mow the lawn" }).click();
  await expect.poll(() => titles("Finished lately")).toContain("Mow the lawn");
  await task("Book the hall").waitFor();
  // Someone else reviews this one, so a click can't complete it.
  expect(await group("Waiting on others").getByRole("button").count()).toBe(0);
  // It did start, so it goes on.
  await group("Finished lately").getByRole("button", { name: "Reopen Mow the lawn" }).click();
  await expect.poll(() => titles("In progress")).toContain("Mow the lawn");
});

test("taking a free task makes it the person's own", async () => {
  await planBoth();
  await ada.goto("/brief");
  await link("Sweep the path").click();
  await task("Sweep the path").getByRole("button", { name: "Take this task" }).click();
  await expect.poll(() => group("Free to pick up").count()).toBe(0);
  expect(await titles("Up next")).toContain("Sweep the path");
});

test("a task that is clicked while the page is starting opens too", async () => {
  await planBoth();
  const [{ id }] = (await run("select id from dandori.tasks where title = 'Sweep the path'")) as [{ id: string }];
  // Next.js writes to the history once before it watches the address. A click can come in between, and this does what it does.
  await ada.addInitScript((address) => {
    const { pushState, replaceState } = History.prototype;
    History.prototype.replaceState = function (...change) {
      replaceState.apply(this, change);
      History.prototype.replaceState = replaceState;
      pushState.call(this, null, "", address);
    };
  }, `/brief?task=${id}`);
  await ada.goto("/brief");
  await task("Sweep the path").waitFor({ timeout: 5_000 });
  await ada.goBack();
  await task("Book the hall").waitFor({ timeout: 5_000 });
});

test("the project filter limits every group, and not the count", async () => {
  await planBoth();
  await ada.goto("/brief");
  await ada.getByRole("combobox", { name: "Project" }).selectOption("Playground");
  await expect.poll(() => titles("Needs you")).toEqual(["Paint the swings"]);
  await task("Paint the swings").waitFor();
  expect(await group("Up next").count()).toBe(0);
  expect(await badge().getAttribute("aria-label")).toBe("3 tasks need you");
  await link("Mow the lawn").click();
  await ada.reload();
  await task("Mow the lawn").waitFor();
  expect(await titles("Needs you")).toEqual(["Paint the swings"]);
});

test("the count is on every screen, and never older than what My brief shows", async () => {
  await addTask(playground, "Paint the swings", { status: "On Going", holder: "Ada Lovelace", quietFor: 4 });
  await ada.goto("/projects");
  await expect.poll(() => badge().textContent()).toBe("1");
  // Nothing on the open screen tells it about this one.
  await addTask(fair, "Book the hall", { status: "In Review", holder: "Grace Hopper", reviewer: "Ada Lovelace" });
  await ada.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "My brief" }).click();
  await expectNeeds(["Book the hall", "Paint the swings"]);
  await group("Needs you").getByText("Quiet for 4 days, post a note").waitFor();
  await ada.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Projects" }).click();
  await ada.waitForURL("**/projects");
  expect(await badge().textContent()).toBe("2");
});

test("a change that is refused after another task was opened says so above that one", async () => {
  await planBoth();
  await ada.goto("/brief");
  await run("update dandori.tasks set reviewer_id = null, status = 'On Going' where title = 'Book the hall' and project_id = $1", [fair]);
  await ada.route("**/brief*", async (route) => {
    if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  await task("Book the hall").getByRole("button", { name: "Approve" }).click();
  await link("Mow the lawn").click();
  await task("Mow the lawn").waitFor();
  const refusal = ada.getByRole("alert").filter({ hasText: "Book the hall:" });
  await refusal.waitFor();
  await task("Mow the lawn").waitFor();
});

test("someone with nothing to do reads that", async () => {
  await addTask(playground, "Paint the swings", { holder: "Grace Hopper" });
  await ada.goto("/brief");
  await ada.getByRole("heading", { name: "Nothing needs you" }).waitFor();
  expect(await badge().count()).toBe(0);
});

test("on a phone the list is alone and a task opens full screen", async () => {
  await planBoth();
  await addTask(fair, "Ask everyone who helped last year whether they can help again", { status: "In Review", holder: "Grace Hopper", reviewer: "Ada Lovelace" });
  await ada.setViewportSize(phone);
  await ada.goto("/brief");
  await expectNeeds(["Book the hall", "Ask everyone who helped last year whether they can help again", "Paint the swings", "Order the food"]);
  expect(await ada.getByRole("dialog").count()).toBe(0);
  expect(await findSidewaysScrolling(ada)).toEqual([]);

  await link("Book the hall").click();
  const window = ada.getByRole("dialog", { name: "Book the hall" });
  expect(await window.evaluate((element) => [element.clientWidth, element.clientHeight])).toEqual([phone.width, phone.height]);
  expect(await findSidewaysScrolling(ada)).toEqual([]);
  await window.getByRole("button", { name: "Approve" }).click();
  await window.getByRole("button", { name: "Close" }).click();
  await expectNeeds(["Ask everyone who helped last year whether they can help again", "Paint the swings", "Order the food"]);
  // The address lets go of the task a moment after its window closes.
  await ada.waitForURL("**/brief");
  await ada.reload();
  expect(await ada.getByRole("dialog").count()).toBe(0);
});

test("replacing the accent leaves none of the old one in the brief", async () => {
  await planBoth();
  await ada.goto("/brief");
  await task("Book the hall").waitFor();
  await expectAccentToBeReplaceable(ada);
});
