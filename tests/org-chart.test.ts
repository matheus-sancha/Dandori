import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { githubAppSettings, startFakeGithub } from "./support/fake-github.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* The Agents screen as an org chart, with what Ada's team is building on a stand-in for GitHub. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let github: Awaited<ReturnType<typeof startFakeGithub>>;
let session: Awaited<ReturnType<typeof signIn>>;
let graces: Awaited<ReturnType<typeof signIn>>;
let ada: Page;
let fair: string;

type Repos = Parameters<typeof startFakeGithub>[0];
type Items = Repos[string]["items"];
/** What is on GitHub, which each test fills. */
const repos: Repos = {
  "ada-l/website": { items: {} },
  "ada-l/budget": { isPrivate: true, hasApp: true, items: {} },
  "ada-l/surprise": { isPrivate: true, items: {} },
};
const put = (repo: string, items: Items) => (repos[repo]!.items = items);

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const say = (body: string, minutes: number, by = "ada-l") => ({ by, body, at: minutesAgo(minutes) });
/** With the line that is under everything an agent writes there. */
const claim = (session: string, minutes: number, by?: string) => say(`Claimed by session ${session}\n\n---\n_Generated_`, minutes, by);
const release = (session: string, minutes: number, by?: string) => say(`Released by session ${session}`, minutes, by);
const issue = (title: string, comments: Items[number]["comments"], more: Partial<Items[number]> = {}): Items[number] => ({
  title, state: "open", assignees: ["ada-l"], comments, ...more,
});

beforeAll(async () => {
  github = await startFakeGithub(repos);
  database = await createDatabase();
  await migrate(database.url);
  app = await startApp({
    ...inject("appSettings"), DATABASE_URL: database.url, ALLOWED_GITHUB_ACCOUNTS: "ada-l,grace-h", GITHUB_API_URL: github.url, ...githubAppSettings,
  });
  chrome = await launchChrome();
  session = await signIn(chrome, app.url, "ada-l");
  graces = await signIn(chrome, app.url, "grace-h");
}, 30_000);

afterAll(async () => {
  await chrome.close();
  app.stop();
  github.stop();
  await database.drop();
});

beforeEach(async () => {
  github.isDown = false;
  for (const repo of Object.keys(repos)) put(repo, {});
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

const chooseRepos = (...names: string[]) => run("update dandori.people set team_repos = $1 where github_login = 'ada-l'", [names]);

const chart = (page = ada) => page.getByRole("region", { name: "Org chart" });
const card = (name: string, page = ada) => chart(page).getByRole("button", { name: new RegExp(`^${name}`) });
/** The cards from top to bottom, each with all that it says. */
const cards = async (page = ada) => (await chart(page).getByRole("button").allInnerTexts()).map((text) => text.split("\n").filter(Boolean).join(", "));
const reportsTo = (name: string) => chart().getByRole("list", { name: `Reports to ${name}`, exact: true });
/** What the card of Ada's team says inside, once GitHub answered. */
async function openTeam(page = ada) {
  await page.goto("/agents?view=chart");
  await expect.poll(() => card("Team", page).innerText()).not.toContain("Looking");
  await card("Team", page).click();
  return (await chart(page).locator("div:has(> button[aria-expanded=true])").innerText()).split("\n").filter(Boolean);
}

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
});

test("the open chart follows what happens within a minute, and an open card stays open", async () => {
  await addTask("Sell tickets", "Engineer");
  await chooseRepos("ada-l/website");
  await ada.clock.install();
  await ada.goto("/agents?view=chart");
  await card("Team").getByText("Nothing being built").waitFor();
  await card("Engineer").click();
  await chart().getByText("Sell tickets").waitFor();
  await addTask("Draw the map", "Designer", "Which side?");
  await run("update dandori.people set reports_to = (select id from dandori.people where name = 'Professor') where name = 'Reviewer'");
  put("ada-l/website", { 1: issue("Send the ticket", [claim("cse_1", 5)]) });
  await ada.clock.runFor(50_000);
  await card("Designer").getByText("Blocked").waitFor();
  await reportsTo("Professor").getByText("Reviewer").waitFor();
  await card("Team").getByText("Building 1 item").waitFor();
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

test("the team's card shows what is claimed now, whether it is built or reviewed, and since when", async () => {
  await chooseRepos("ada-l/website", "ada-l/budget");
  const pull = (body: string, comments: Items[number]["comments"] = [], more = {}) =>
    issue("A pull request", comments, { assignees: [], pull: { draft: true, body, ...more } });
  put("ada-l/website", {
    1: issue("Send the ticket", [claim("cse_1", 25)]),
    2: issue("Show the map", [claim("cse_0", 200), release("cse_0", 190), claim("cse_2", 120), claim("cse_3", 110)]),
    3: pull("Closes #2"),
    4: issue("Fix the date", [claim("cse_4", 90)]),
    5: pull("Fixes #4", [say("Verdict: back to Designer\nSpec: fail", 30)], { commits: [minutesAgo(80)] }),
    6: issue("Sort the stalls", [claim("cse_5", 80)]),
    7: pull("Closes ada-l/website#6", [say("Verdict: back to Engineer", 30)], { commits: [minutesAgo(70), minutesAgo(10)] }),
    8: issue("Change the colours", [say("Verdict: ready for Ada", 300), claim("cse_6", 70)], { pull: { commits: [minutesAgo(310)] } }),
  });
  put("ada-l/budget", { 1: issue("Pay the band", [claim("cse_7", 60)]) });
  expect(await openTeam()).toEqual([
    "Team", "From GitHub", "Building 6 items",
    "Show the map", "ada-l/website", "Being reviewed · started 2 hours ago",
    "Fix the date", "ada-l/website", "Being built · started 1 hour ago",
    "Sort the stalls", "ada-l/website", "Being reviewed · started 1 hour ago",
    "Change the colours", "ada-l/website", "Being built · started 1 hour ago",
    "Pay the band", "ada-l/budget", "Being built · started 1 hour ago",
    "Send the ticket", "ada-l/website", "Being built · started 25 minutes ago",
  ]);
  expect(await chart().getByRole("link", { name: "Pay the band" }).getAttribute("href")).toBe("https://github.com/ada-l/budget/issues/1");
});

test("only an open claim by the person's own account counts", async () => {
  await chooseRepos("ada-l/website");
  put("ada-l/website", {
    1: issue("Released", [claim("cse_1", 25), release("cse_1", 5)]),
    2: issue("Claimed by someone else", [claim("cse_2", 25, "mallory")]),
    3: issue("Only assigned", [say("I'll look. > Claimed by session cse_3", 5)]),
    4: issue("Closed", [claim("cse_4", 25)], { state: "closed" }),
    5: issue("Not assigned", [claim("cse_5", 25)], { assignees: ["mallory"] }),
    6: issue("Mine", [claim("cse_6", 25), release("cse_6", 5, "mallory")]),
    7: issue("Many comments", [...Array.from({ length: 130 }, () => say("Hello", 60, "mallory")), claim("cse_7", 9)]),
    8: issue("Someone else's pull request", [claim("cse_8", 8)]),
    9: issue("A trap", [], { assignees: [], pull: { body: "Closes #8", by: "mallory" } }),
  });
  expect((await openTeam()).slice(2)).toEqual([
    "Building 3 items",
    "Mine", "ada-l/website", "Being built · started 25 minutes ago",
    "Many comments", "ada-l/website", "Being built · started 9 minutes ago",
    "Someone else's pull request", "ada-l/website", "Being built · started 8 minutes ago",
  ]);
});

test("an item with more comments than Dandori reads is left out, and the others still show", async () => {
  await chooseRepos("ada-l/website");
  put("ada-l/website", {
    1: issue("Send the ticket", [claim("cse_1", 25)]),
    2: issue("Buried", [claim("cse_2", 20), ...Array.from({ length: 1_100 }, () => say("Hello", 10, "mallory"))]),
  });
  expect((await openTeam()).slice(2)).toEqual([
    "Can’t read GitHub", "Send the ticket", "ada-l/website", "Being built · started 25 minutes ago",
    "Dandori tries again by itself. The rest of the chart still works.",
  ]);
});

test("only the person whose team it is gets that card, or an answer about it", async () => {
  await chooseRepos("ada-l/website");
  put("ada-l/website", { 1: issue("Send the ticket", [claim("cse_1", 25)]) });
  expect(await (await ada.request.get("/agents/team")).text()).toContain("Send the ticket");
  const grace = await openAs(graces);
  await grace.goto("/agents?view=chart");
  await card("Scout", grace).waitFor();
  expect(await card("Team", grace).count()).toBe(0);
  expect(await (await grace.request.get("/agents/team")).json()).toEqual({ items: [], missing: [], isIncomplete: false });

  // Also when she looks in the same repo.
  await run("update dandori.people set team_repos = '{ada-l/website}' where github_login = 'grace-h'");
  expect((await (await grace.request.get("/agents/team")).json()).items).toEqual([]);
  await grace.context().close();
  expect((await fetch(`${app.url}/agents/team`)).status).toBe(401);
});

test("the card says when nothing is claimed and when GitHub can't be read, and the rest still works", async () => {
  await ada.goto("/agents?view=chart");
  await card("Lead").waitFor();
  expect(await card("Team").count()).toBe(0);

  await chooseRepos("ada-l/website");
  expect((await openTeam()).slice(2)).toEqual(["Nothing being built", "No issue or pull request is claimed in the repo you chose."]);

  await chooseRepos("ada-l/website", "ada-l/surprise");
  put("ada-l/website", { 1: issue("Send the ticket", [claim("cse_1", 25)]) });
  expect((await openTeam()).slice(2)).toEqual([
    "Can’t read GitHub", "Send the ticket", "ada-l/website", "Being built · started 25 minutes ago",
    "Dandori can’t find ada-l/surprise. If it is private, the Dandori GitHub App has to be installed there.",
  ]);

  await chooseRepos("ada-l/website");
  github.isDown = true;
  expect((await openTeam()).slice(2)).toEqual(["Can’t read GitHub", "Dandori tries again by itself. The rest of the chart still works."]);
  await card("Lead").click();
  expect(await card("Lead").getAttribute("aria-expanded")).toBe("true");
});

test("without reports the chart says where to choose them, and without agents it says how to get one", async () => {
  await run("update dandori.people set reports_to = null");
  await ada.goto("/agents?view=chart");
  await ada.getByText("Nobody reports to anyone yet.").getByRole("link", { name: "Settings" }).click();
  await ada.getByRole("heading", { name: "Your team on GitHub" }).waitFor();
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

  const team = ada.getByRole("region", { name: "Your team on GitHub" });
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
  await chooseRepos("ada-l/surprise");
  await ada.setViewportSize(phone);
  await openTeam();
  for (const name of ["Reviewer", "Extra", "Eight"]) await card(name).click();
  expect(await findSidewaysScrolling(ada)).toEqual([]);
  const { x, width } = (await card("Eight").boundingBox())!;
  expect(x).toBeGreaterThan(0);
  expect(x + width).toBeLessThanOrEqual(phone.width);
  // Each card takes the width that is left, at the right of the one it hangs under.
  const boxes = await Promise.all(["Lead", "Designer", "Reviewer", "Team"].map(async (name) => (await card(name).boundingBox())!));
  expect(boxes.map(({ x }) => Math.round(x))).toEqual([13, 33, 53, 13]);
  expect(new Set(boxes.map(({ x, width }) => Math.round(x + width))).size).toBe(1);
});

test.each(["light", "dark"] as const)("replacing the accent leaves none of the old %s one on the org chart", async (colorScheme) => {
  await addTask("Sell tickets", "Engineer");
  await chooseRepos("ada-l/website");
  await ada.emulateMedia({ colorScheme });
  await openTeam();
  await expectAccentToBeReplaceable(ada);
});
