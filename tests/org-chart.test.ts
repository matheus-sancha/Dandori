import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* The Agents screen as an org chart. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let session: Awaited<ReturnType<typeof signIn>>;
let graces: Awaited<ReturnType<typeof signIn>>;
let ada: Page;
let fair: string;

beforeAll(async () => {
  database = await createDatabase();
  await migrate(database.url);
  app = await startApp({ ...inject("appSettings"), DATABASE_URL: database.url, ALLOWED_GITHUB_ACCOUNTS: "ada-l,grace-h" });
  chrome = await launchChrome();
  session = await signIn(chrome, app.url, "ada-l");
  graces = await signIn(chrome, app.url, "grace-h");
}, 30_000);

afterAll(async () => {
  await chrome.close();
  app.stop();
  await database.drop();
});

beforeEach(async () => {
  await run("truncate dandori.projects cascade");
  await run("delete from dandori.people where kind = 'agent'");
  await run("update dandori.people set team_repos = '{}'");
  for (const [name, owner, boss] of [
    ["Lead", "ada-l"], ["Engineer", "ada-l", "Lead"], ["Designer", "ada-l", "Lead"], ["Reviewer", "ada-l", "Engineer"], ["Professor", "ada-l"],
    ["Mole", "grace-h"], ["Scout", "grace-h", "Mole"],
  ]) {
    await run(
      `insert into dandori.people (id, kind, name, icon, owner_id, reports_to)
       select gen_random_uuid(), 'agent', $1, 'Assistant', id, (select id from dandori.people where name = $3)
       from dandori.people where github_login = $2`,
      [name, owner, boss],
    );
  }
  // Ada shares no project with Mole.
  fair = await addProject("Spring fair", ["Ada Lovelace", "Lead", "Engineer", "Designer", "Reviewer", "Professor", "Scout"]);
  await addProject("Secret garden", ["Grace Hopper", "Mole", "Scout"]);
  ada = await openAs(session);
  return () => ada.context().close();
});

const run = (text: string, values: unknown[] = []) => query(database.url, text, values);
const openAs = (storageState: typeof session, screen = {}) =>
  chrome.newPage({ baseURL: app.url, storageState, viewport: { width: 1280, height: 900 }, ...screen });

async function addProject(name: string, [lead, ...members]: string[]): Promise<string> {
  const [{ id }] = (await run("insert into dandori.projects (name, start_date) values ($1, '2026-01-05') returning id", [name])) as [{ id: string }];
  const add = "insert into dandori.memberships (project_id, person_id, role) select $1, id, $3 from dandori.people where name = any($2)";
  await run(add, [id, [lead], "Lead"]);
  await run(add, [id, members, "Member"]);
  return id;
}

async function addTask(title: string, holder: string, question?: string) {
  await run("insert into dandori.tasks (project_id, title, duration, status) values ($1, $2, 2, 'On Going')", [fair, title]);
  await run(
    `insert into dandori.task_assignees (task_id, project_id, person_id)
     select tasks.id, project_id, people.id from dandori.tasks, dandori.people where title = $1 and people.name = $2`,
    [title, holder],
  );
  if (!question) return;
  await run(
    `insert into dandori.activity_entries (project_id, task_id, author_id, action, changes, note, is_blocked)
     select project_id, tasks.id, people.id, 'posted a note', '{}', $3, true from dandori.tasks, dandori.people where title = $1 and people.name = $2`,
    [title, holder, question],
  );
}

const chart = (page = ada) => page.getByRole("region", { name: "Org chart" });
const card = (name: string, page = ada) => chart(page).getByRole("button", { name: new RegExp(`^${name}`) });
/** The cards from top to bottom, each with all that it says. */
const cards = async (page = ada) => (await chart(page).getByRole("button").allInnerTexts()).map((text) => text.split("\n").filter(Boolean).join(", "));
const reportsTo = (name: string) => chart().getByRole("list", { name: `Reports to ${name}`, exact: true });
test("the chart shows who reports to whom, each with one status, and a card opens to its tasks", async () => {
  await addTask("Sell tickets", "Engineer");
  await addTask("Show the hours", "Engineer");
  await addTask("Draw the map", "Designer", "Which side is the entrance?");
  await ada.goto("/agents");
  await ada.getByRole("link", { name: "Org chart" }).click();
  expect(await cards()).toEqual([
    "Lead, No task On Going", "Designer, Blocked", "Engineer, 2 On Going", "Reviewer, No task On Going",
    "Professor, No task On Going", "Scout, Agent of Grace Hopper, No task On Going",
  ]);
  expect(await reportsTo("Lead").locator("> li > div > button strong").allInnerTexts()).toEqual(["Designer", "Engineer"]);
  expect(await reportsTo("Engineer").locator("strong").allInnerTexts()).toContain("Reviewer");

  expect(await chart().getByRole("link").count()).toBe(0);
  await card("Designer").click();
  await card("Engineer").click();
  expect(await chart().getByRole("link").locator("strong").allInnerTexts()).toEqual(["Draw the map", "Sell tickets", "Show the hours"]);
  await card("Engineer").click();
  await chart().getByRole("link", { name: "Draw the map" }).click();
  await ada.getByRole("dialog").getByRole("log", { name: "Activity" }).getByText("Which side is the entrance?").waitFor();
});

test("nothing tells that an agent reports to one that you can't see", async () => {
  const answer = await ada.request.get("/agents/work");
  const [mole] = (await run("select id from dandori.people where name = 'Mole'")) as [{ id: string }];
  const text = await answer.text();
  expect(text).toContain("Scout");
  expect(text).not.toContain("Mole");
  expect(text).not.toContain(mole.id);

  // Grace is in a project with both.
  const grace = await openAs(graces);
  await grace.goto("/agents?view=chart");
  expect(await cards(grace)).toEqual(["Mole, No task On Going", "Scout, No task On Going"]);
  await grace.context().close();
});

test("the screen opens in the view that was open last", async () => {
  await ada.goto("/agents");
  await ada.getByRole("heading", { name: "Reviewer" }).waitFor();
  expect(await chart().count()).toBe(0);
  await ada.getByRole("link", { name: "Org chart" }).click();
  await chart().waitFor();
  await ada.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Projects" }).click();
  await ada.waitForURL("**/projects");
  await ada.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Agents" }).click();
  await chart().waitFor();
  // In a new window the server already draws it.
  expect(await (await ada.request.get("/agents")).text()).toContain("Reports to Lead");

  await ada.getByRole("link", { name: "Cards" }).click();
  await ada.getByRole("heading", { name: "Reviewer" }).waitFor();
  await ada.goto("/agents");
  await ada.getByRole("heading", { name: "Reviewer" }).waitFor();
  expect(await chart().count()).toBe(0);

  await ada.getByRole("link", { name: "Office" }).click();
  await ada.getByRole("region", { name: "Office" }).waitFor();
  await ada.goto("/agents");
  await ada.getByRole("region", { name: "Office" }).waitFor();
});

test("the open chart follows what happens within a minute, and an open card stays open", async () => {
  await addTask("Sell tickets", "Engineer");
  await ada.clock.install();
  await ada.goto("/agents?view=chart");
  await card("Engineer").click();
  await chart().getByText("Sell tickets").waitFor();
  await addTask("Draw the map", "Designer", "Which side?");
  await run("update dandori.people set reports_to = (select id from dandori.people where name = 'Professor') where name = 'Reviewer'");
  await ada.clock.runFor(50_000);
  await card("Designer").getByText("Blocked").waitFor();
  await reportsTo("Professor").getByText("Reviewer").waitFor();
  expect(await chart().getByRole("link", { name: "Sell tickets" }).isVisible()).toBe(true);
  await ada.context().setOffline(true);
  await ada.clock.runFor(50_000);
  await ada.getByText("so this may be out of date").waitFor();
});

test("the chart works with only a keyboard", async () => {
  await addTask("Sell tickets", "Engineer");
  await ada.goto("/agents?view=chart");
  await chart().focus();
  const focused = () => ada.evaluate(() => document.activeElement?.querySelector("strong")?.textContent);
  const seen = [];
  for (const key of ["Tab", "Tab", "Tab", "Enter", "Tab", "Tab"]) {
    await ada.keyboard.press(key);
    seen.push(await focused());
  }
  expect(seen).toEqual(["Lead", "Designer", "Engineer", "Engineer", "Sell tickets", "Reviewer"]);
  expect(await card("Engineer").getAttribute("aria-expanded")).toBe("true");
});

/** One agent leaves a note on a task of the other. */
async function getInTouch(from: string, to: string) {
  await addTask(`From ${from} to ${to}`, to);
  await run(
    `insert into dandori.activity_entries (project_id, task_id, author_id, action, changes, note)
     select project_id, tasks.id, people.id, 'posted a note', '{}', 'Look at this.' from dandori.tasks, dandori.people where title = $1 and people.name = $2`,
    [`From ${from} to ${to}`, from],
  );
}

/** Between which cards the pulses run, by what is at both ends of each. */
const pulses = () =>
  chart().evaluate((chart) => {
    const names = (x: number, y: number) =>
      [...chart.querySelectorAll("button")]
        .filter((button) => {
          const { left, right, top, bottom } = button.parentElement!.getBoundingClientRect();
          return x > left - 2 && x < right + 2 && y > top - 2 && y < bottom + 2;
        })
        .map((button) => button.querySelector("strong")!.textContent);
    return [...chart.querySelectorAll<SVGPathElement>("svg path[style]")].map((path) => {
      const { left, top } = path.ownerSVGElement!.getBoundingClientRect();
      return [0, path.getTotalLength()].map((at) => path.getPointAtLength(at)).map(({ x, y }) => names(x + left, y + top).join()).join(" to ");
    });
  });

test.each([
  ["a computer", { width: 1280, height: 900 }],
  ["a phone", phone],
])("on %s a pulse runs along the lines between agents that are in touch, also after a card opens", async (_, viewport) => {
  await getInTouch("Reviewer", "Designer");
  await getInTouch("Engineer", "Lead");
  await getInTouch("Lead", "Reviewer");
  // No line goes there.
  await getInTouch("Professor", "Lead");
  await ada.setViewportSize(viewport);
  await ada.goto("/agents?view=chart");
  const expected = ["Engineer to Lead", "Lead to Reviewer", "Reviewer to Designer"];
  await expect.poll(async () => (await pulses()).sort()).toEqual(expected);
  await card("Lead").getByText("Worked with Reviewer · Just now").waitFor();
  await card("Professor").getByText("Worked with Lead · Just now").waitFor();
  const before = (await card("Reviewer").boundingBox())!.y;
  await card("Lead").click();
  await card("Designer").click();
  await expect.poll(async () => (await card("Reviewer").boundingBox())!.y).toBeGreaterThan(before);
  await expect.poll(async () => (await pulses()).sort()).toEqual(expected);
});

test("nothing moves for someone who wants less motion, and the words are still there", async () => {
  await getInTouch("Engineer", "Designer");
  await addTask("Sell tickets", "Engineer");
  const moving = () => ada.evaluate(() => document.getAnimations().length);
  await ada.goto("/agents?view=chart");
  await expect.poll(moving).toBeGreaterThan(0);
  await ada.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(moving).toBe(0);
  await card("Engineer").getByText("Worked with Designer").waitFor();
});

test("without reports the chart says where to choose them, and without agents it says how to get one", async () => {
  await run("update dandori.people set reports_to = null");
  await ada.goto("/agents?view=chart");
  await ada.getByText("Nobody reports to anyone yet.").getByRole("link", { name: "Settings" }).click();
  await ada.getByRole("heading", { name: "Other repos your agents work in" }).waitFor();
  await run("delete from dandori.memberships where role = 'Member'");
  await ada.goto("/agents?view=chart");
  await ada.getByRole("heading", { name: "No agents yet" }).waitFor();
});

test("in Settings someone chooses who an agent reports to, and the repos of their team", async () => {
  await ada.goto("/settings");
  const list = ada.getByRole("list", { name: "Your agents" });
  const row = (name: string) => list.getByRole("listitem").filter({ hasText: name }).first();
  await row("Designer").getByText("Reports to Lead").waitFor();

  await ada.getByRole("button", { name: "Change Lead" }).click();
  const form = ada.getByRole("form", { name: "Change Lead" });
  const choice = form.getByLabel("Reports to");
  expect(await choice.locator("option").allInnerTexts()).toEqual(["Nobody", "Designer", "Engineer", "Professor", "Reviewer"]);
  await choice.selectOption("Reviewer");
  await form.getByRole("button", { name: "Save" }).click();
  await form.getByText("Lead can't report to Reviewer, because Reviewer reports to Engineer, who reports to Lead.").waitFor();
  await choice.selectOption("Professor");
  await form.getByRole("button", { name: "Save" }).click();
  await ada.getByText("Reports to Professor").waitFor();

  const create = ada.getByRole("form", { name: "Create an agent" });
  await create.getByLabel("New agent").fill("Tester");
  await create.getByLabel("Reports to").selectOption("Engineer");
  await create.getByRole("button", { name: "Create agent" }).click();
  await list.getByText("Reports to Engineer").nth(1).waitFor();
  expect(await create.getByLabel("Reports to").inputValue()).toBe("");

  const team = ada.getByRole("region", { name: "Other repos your agents work in" });
  const add = async (repo: string) => {
    await team.getByLabel("New repo").fill(repo);
    await team.getByRole("button", { name: "Add repo" }).click();
  };
  await add("https://github.com/ada-l/website");
  await team.getByRole("link", { name: "ada-l/website" }).waitFor();
  await add("Ada-L/Website");
  await team.getByText("ada-l/website is already in the list.").waitFor();
  await add("not a repo");
  await team.getByText("Give the repo as owner/repo, or its address on GitHub.").waitFor();
  await team.getByRole("button", { name: "Take ada-l/website off the list" }).click();
  await team.getByRole("link", { name: "ada-l/website" }).waitFor({ state: "detached" });
});

test("on a phone the chart hangs and nothing scrolls sideways, also with long words and many levels", async () => {
  await addTask("https://example.com/" + "a-long-address/".repeat(10), "Reviewer", "Why/".repeat(60));
  let boss = "Reviewer";
  for (const name of ["Extraordinarily-long-name-of-an-agent-that-tests", "Six", "Seven", "Eight"]) {
    await run(
      `insert into dandori.people (id, kind, name, icon, owner_id, reports_to)
       select gen_random_uuid(), 'agent', $1, 'Assistant', owner_id, id from dandori.people where name = $2`,
      [name, boss],
    );
    boss = name;
  }
  await run("insert into dandori.memberships (project_id, person_id, role) select $1, id, 'Member' from dandori.people where kind = 'agent' and name <> 'Mole' on conflict do nothing", [fair]);
  await ada.setViewportSize(phone);
  await ada.goto("/agents?view=chart");
  await card("Lead").waitFor();
  for (const name of ["Reviewer", "Extra", "Eight"]) await card(name).click();
  expect(await findSidewaysScrolling(ada)).toEqual([]);
  const { x, width } = (await card("Eight").boundingBox())!;
  expect(x).toBeGreaterThan(0);
  expect(x + width).toBeLessThanOrEqual(phone.width);
  // Each card takes the width that is left, at the right of the one it hangs under.
  const boxes = await Promise.all(["Lead", "Designer", "Reviewer"].map(async (name) => (await card(name).boundingBox())!));
  expect(boxes.map(({ x }) => Math.round(x))).toEqual([13, 33, 53]);
  expect(new Set(boxes.map(({ x, width }) => Math.round(x + width))).size).toBe(1);
});

test.each(["light", "dark"] as const)("replacing the accent leaves none of the old %s one on the org chart", async (colorScheme) => {
  await addTask("Sell tickets", "Engineer");
  await ada.emulateMedia({ colorScheme });
  await ada.goto("/agents?view=chart");
  await card("Lead").waitFor();
  await expectAccentToBeReplaceable(ada);
});
