import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, onTestFinished, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { chooseColours } from "@/app/(app)/agents/office/colours";
import { atDesk, atLeadsDesk, cornerOf, findWay, inLounge, widthOf } from "@/app/(app)/agents/office/plan";
import { giveRooms } from "@/app/(app)/agents/office/rooms";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { githubAppSettings, startFakeGithub } from "./support/fake-github.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* The Agents screen as an office, with what Ada's team does on a stand-in for GitHub. */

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
const pull = (body: string, comments: Items[number]["comments"] = [], more = {}) =>
  issue("A pull request", comments, { assignees: [], pull: { draft: true, body, ...more } });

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
  for (const [name, icon, boss] of [
    ["Planner", "Planner"], ["Engineer", "Engineer", "Planner"], ["Designer", "Writer", "Planner"], ["Reviewer", "Reviewer", "Planner"],
    ["Security Reviewer", "Reviewer", "Planner"], ["Researcher", "Researcher", "Planner"],
  ]) {
    await run(
      `insert into dandori.people (id, kind, name, icon, owner_id, reports_to)
       select gen_random_uuid(), 'agent', $1, $2, id, (select id from dandori.people where name = $3)
       from dandori.people where github_login = 'ada-l'`,
      [name, icon, boss],
    );
  }
  fair = await addProject("Spring fair");
  ada = await openAs(session);
  return () => ada.context().close();
});

const run = (text: string, values: unknown[] = []) => query(database.url, text, values);
/** In 3D only where a test is about that, because it takes long on a computer without a graphics card. The words are the same. */
async function openAs(storageState: typeof session, screen?: object) {
  const page = await chrome.newPage({ baseURL: app.url, storageState, viewport: { width: 1280, height: 900 }, ...screen });
  if (!screen) await page.addInitScript(() => (HTMLCanvasElement.prototype.getContext = () => null));
  return page;
}
const chooseRepos = (...names: string[]) => run("update dandori.people set team_repos = $1 where github_login = 'ada-l'", [names]);

/** A project that all of Ada's agents are in. */
async function addProject(name: string): Promise<string> {
  const [{ id }] = (await run("insert into dandori.projects (name, start_date) values ($1, '2026-01-05') returning id", [name])) as [{ id: string }];
  await run(
    `insert into dandori.memberships (project_id, person_id, role)
     select $1, id, case kind when 'agent' then 'Member' else 'Lead' end from dandori.people where name <> 'Grace Hopper'`,
    [id],
  );
  return id;
}

/** Puts an agent on a task, with a note from a while ago, which can say that it is blocked. */
async function addTask(title: string, holder: string, minutes: number, isBlocked = false, project = fair) {
  await run("insert into dandori.tasks (project_id, title, duration, status) values ($1, $2, 2, 'On Going')", [project, title]);
  const holding = "dandori.tasks, dandori.people where title = $1 and people.name = $2";
  await run(`insert into dandori.task_assignees (task_id, project_id, person_id) select tasks.id, project_id, people.id from ${holding}`, [title, holder]);
  await run(
    `insert into dandori.activity_entries (project_id, task_id, author_id, action, changes, note, is_blocked, at)
     select project_id, tasks.id, people.id, 'posted a note', '{}', 'A note.', $3, $4 from ${holding}`,
    [title, holder, isBlocked, minutesAgo(minutes)],
  );
}

const office = (page = ada) => page.getByRole("region", { name: "Office" });
const rooms = (page = ada) => office(page).getByRole("list", { name: "Projects at work" });
const works = (page = ada) => rooms(page).getByRole("link");
/** Each room in which someone is, with all that it says: the project, what is worked on there and by whom. */
const readRooms = (page = ada) =>
  rooms(page).locator("> li:not([aria-hidden])").evaluateAll((items) =>
    items.map((item) => {
      const works = [...item.querySelectorAll("a")].map((link) => [...link.children].map(({ textContent }) => textContent).join(", "));
      return [item.querySelector("strong")!.textContent, ...works, item.querySelector("strong")!.parentElement!.lastElementChild!.textContent];
    }),
  );
async function openOffice(page = ada) {
  await page.goto("/agents?view=office");
  await office(page).getByText("Lounge").waitFor();
}

test("each project has a room that says what is worked on, how far that is, and who is there", async () => {
  await chooseRepos("ada-l/website", "ada-l/budget");
  put("ada-l/website", {
    1: issue("Send the ticket", [claim("cse_1", 25)]),
    2: issue("Show the map", [claim("cse_0", 200), release("cse_0", 190), claim("cse_2", 120), claim("cse_3", 110)]),
    3: pull("Closes #2"),
    4: issue("Fix the date", [claim("cse_4", 90)]),
    5: pull("Fixes #4", [say("Verdict: back to Designer\nSpec: fail", 30)], { commits: [minutesAgo(80)] }),
    6: issue("Sort the stalls", [claim("cse_5", 80)]),
    7: pull("Closes ada-l/website#6", [say("Verdict: back to Engineer", 30)], { commits: [minutesAgo(70), minutesAgo(10)] }),
    8: issue("Change the colours", [say("Verdict: ready for Ada", 300), claim("cse_6", 70)], { pull: { commits: [minutesAgo(310)] } }),
    9: issue("Draw the poster", [claim("cse_8", 65)], { labels: ["design"] }),
  });
  put("ada-l/budget", { 1: issue("Pay the band", [claim("cse_7", 60)]) });
  await openOffice();
  // What was sent back comes first, and then what was begun first.
  expect(await readRooms()).toEqual([
    [
      "website",
      "Fix the date, Sent back, being fixed, Started 1 hour ago",
      "Show the map, Being reviewed, round 1, Started 2 hours ago",
      "Sort the stalls, Being reviewed, round 2, Started 1 hour ago",
      "Change the colours, Being built, Started 1 hour ago",
      "Draw the poster, Being designed, Started 1 hour ago",
      "Send the ticket, Being built, Started 25 minutes ago",
      "Engineer, Designer, Reviewer and Security Reviewer",
    ],
    ["budget", "Pay the band, Being built, Started 1 hour ago", "Engineer"],
  ]);
  expect(await works().filter({ hasText: "Pay the band" }).getAttribute("href")).toBe("https://github.com/ada-l/budget/issues/1");
  // The Lead goes to the one that was sent back, and who does nothing is in the lounge.
  await office().getByText("Planner With website: sent back").waitFor();
  await office().getByText("Lounge 1 without work").waitFor();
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
  await openOffice();
  expect(await readRooms()).toEqual([
    [
      "website",
      "Mine, Being built, Started 25 minutes ago",
      "Many comments, Being built, Started 9 minutes ago",
      "Someone else's pull request, Being built, Started 8 minutes ago",
      "Engineer",
    ],
  ]);
});

test("what agents do in Dandori is in the rooms too, and the Lead goes to one that is blocked first", async () => {
  await addTask("Find a tent", "Researcher", 10);
  await addTask("Sell tickets", "Engineer", 200);
  await openOffice();
  expect(await readRooms()).toEqual([["Spring fair", "Find a tent, At work", "Researcher"]]);
  await office().getByText("Planner Watches over 1 project").waitFor();
  await office().getByText("add the repos of a project in its Settings").waitFor();

  await chooseRepos("ada-l/website");
  put("ada-l/website", {
    1: issue("Fix the date", [claim("cse_1", 90)]),
    2: pull("Fixes #1", [say("Verdict: back to Engineer", 30)], { commits: [minutesAgo(80)] }),
  });
  await addTask("Draw the map", "Designer", 300, true);
  await openOffice();
  expect(await readRooms()).toEqual([
    ["website", "Fix the date, Sent back, being fixed, Started 1 hour ago", "Engineer"],
    ["Spring fair", "Draw the map, Blocked, waits for an answer", "Find a tent, At work", "Designer and Researcher"],
  ]);
  await office().getByText("Planner With Spring fair: blocked").waitFor();
  await works().filter({ hasText: "Draw the map" }).click();
  await ada.getByRole("dialog").getByRole("log", { name: "Activity" }).getByText("A note.").waitFor();
});

test("a project's repos are found by themselves, and what is done there is in the room of that project", async () => {
  put("ada-l/website", { 1: issue("Send the ticket", [claim("cse_1", 25)]), 2: pull("", [say("Verdict: ready for Ada", 50)], { draft: false }) });
  put("ada-l/budget", { 1: issue("Pay the band", [claim("cse_2", 20)]) });
  await run("update dandori.projects set repos = '{Ada-L/Website}' where id = $1", [fair]);
  // Another project lists no repos, but its tasks link to one of its own and to that of the fair.
  const party = await addProject("Party");
  await addTask("Plan the party", "Designer", 10, false, party);
  for (const [repo, number] of [["ada-l/budget", 1], ["ada-l/website", 1]])
    await run("insert into dandori.github_links (task_id, repo, number) select id, $1, $2 from dandori.tasks where title = 'Plan the party'", [repo, number]);
  // The Engineer's task is what it builds on GitHub, and the Researcher has something else.
  await addTask("Send tickets", "Engineer", 10);
  await addTask("Find a tent", "Researcher", 10);
  await openOffice();
  expect(await readRooms()).toEqual([
    ["Spring fair", "Send the ticket, Being built, Started 25 minutes ago", "Find a tent, At work", "Engineer and Researcher"],
    ["Party", "Pay the band, Being built, Started 20 minutes ago", "Plan the party, At work", "Engineer and Designer"],
  ]);
  await office().getByText("1 waiting for you").waitFor();

  // Who isn't in a project gets nothing from its repos.
  await run("delete from dandori.memberships where person_id in (select id from dandori.people where name = 'Ada Lovelace')");
  expect((await (await ada.request.get("/agents/team")).json()).items).toEqual([]);
});

test("pull requests that the reviewers are done with lie on the person's desk", async () => {
  await chooseRepos("ada-l/website");
  put("ada-l/website", {
    1: pull("", [say("Verdict: ready for Ada", 50)], { draft: false }),
    2: pull("", [say("Verdict: ready for Ada", 50)], { draft: true }),
    3: pull("", [say("Verdict: back to Engineer", 50)], { draft: false }),
    4: pull("", [], { draft: false }),
    5: pull("", [say("Verdict: ready for Ada", 50), claim("cse_1", 5)], { draft: false }),
    6: pull("", [say("Verdict: ready for Ada", 50, "mallory")], { draft: false }),
    7: pull("", [say("Verdict: ready for Ada", 50)], { draft: false, by: "mallory" }),
  });
  await openOffice();
  await office().getByText("1 waiting for you").waitFor();
  const link = office().getByRole("link", { name: "#1" });
  expect(await link.getAttribute("href")).toBe("https://github.com/ada-l/website/issues/1");
  expect(await works().count()).toBe(0);
});

test("the open office follows what happens within a minute", async () => {
  await chooseRepos("ada-l/website");
  await ada.clock.install();
  await openOffice();
  await office().getByText("Nobody is at work").waitFor();
  put("ada-l/website", { 1: issue("Send the ticket", [claim("cse_1", 5)]) });
  await ada.clock.fastForward(50_000);
  await works().getByText("Send the ticket").waitFor();
  put("ada-l/website", { 1: issue("Send the ticket", [claim("cse_1", 6)]), 2: pull("Closes #1") });
  await ada.clock.fastForward(50_000);
  await works().getByText("Being reviewed, round 1").waitFor();
});

test("the office says what it can't read on GitHub, and the rest still shows", async () => {
  const incomplete = office().getByText("GitHub can’t be read completely");
  await chooseRepos("ada-l/website", "ada-l/surprise");
  put("ada-l/website", {
    1: issue("Send the ticket", [claim("cse_1", 25)]),
    2: issue("Buried", [claim("cse_2", 20), ...Array.from({ length: 1_100 }, () => say("Hello", 10, "mallory"))]),
  });
  await openOffice();
  expect(await readRooms()).toEqual([["website", "Send the ticket, Being built, Started 25 minutes ago", "Engineer"]]);
  await incomplete.waitFor();
  await office().getByText("Dandori can’t find ada-l/surprise.").waitFor();

  github.isDown = true;
  await addTask("Find a tent", "Researcher", 10);
  await openOffice();
  expect(await readRooms()).toEqual([["Spring fair", "Find a tent, At work", "Researcher"]]);
  await incomplete.waitFor();
});

test("only the person whose team it is gets an answer about it", async () => {
  await chooseRepos("ada-l/website");
  put("ada-l/website", { 1: issue("Send the ticket", [claim("cse_1", 25)]) });
  expect(await (await ada.request.get("/agents/team")).text()).toContain("Send the ticket");
  const grace = await openAs(graces);
  expect(await (await grace.request.get("/agents/team")).json()).toEqual({ items: [], waiting: [], missing: [], isIncomplete: false });
  // Also when she looks in the same repo.
  await run("update dandori.people set team_repos = '{ada-l/website}' where github_login = 'grace-h'");
  expect((await (await grace.request.get("/agents/team")).json()).items).toEqual([]);
  await grace.context().close();
  expect((await fetch(`${app.url}/agents/team`)).status).toBe(401);
});

test.each([
  ["a computer", { reducedMotion: "no-preference" }],
  ["a phone that wants less motion", { viewport: phone, reducedMotion: "reduce" }],
  ["a computer in the dark that wants less motion", { colorScheme: "dark", reducedMotion: "reduce" }],
])("on %s the office is drawn without trouble, and its words fit", async (_, screen) => {
  await chooseRepos("ada-l/website");
  put("ada-l/website", Object.fromEntries([1, 2, 3].map((number) => [number, issue(`Item ${number}`, [claim(`cse_${number}`, 30 - number)])])));
  for (const number of [1, 2, 3, 4]) await addTask(`Task ${number}`, "Researcher", 10, false, await addProject(`Project ${number}`));
  const page = await openAs(session, screen);
  // Also when this test fails, because an open office takes time from the tests after it.
  onTestFinished(() => page.context().close());
  const errors: string[] = [];
  page.on("pageerror", ({ message }) => errors.push(message));
  await openOffice(page);
  await works(page).last().waitFor();
  expect((await readRooms(page)).map(([name]) => name).sort()).toEqual(["Project 1", "Project 2", "Project 3", "Project 4", "website"]);
  expect(await findSidewaysScrolling(page)).toEqual([]);
  await expectAccentToBeReplaceable(page);
  expect(errors).toEqual([]);
}, 45_000);

test("a computer that is too slow for it gets an office that stands still", async () => {
  await addTask("Find a tent", "Researcher", 10);
  const page = await openAs(session, { reducedMotion: "no-preference" });
  onTestFinished(() => page.context().close());
  await page.addInitScript(() => {
    window.requestAnimationFrame = (draw) => {
      document.documentElement.dataset.pictures = String(Number(document.documentElement.dataset.pictures ?? 0) + 1);
      return window.setTimeout(() => draw(performance.now()), 500);
    };
  });
  await openOffice(page);
  await works(page).first().waitFor();
  const countPictures = () => page.evaluate(() => Number(document.documentElement.dataset.pictures));
  await expect.poll(async () => {
    const before = await countPictures();
    await page.waitForTimeout(1_200);
    return (await countPictures()) - before;
  }, { timeout: 10_000 }).toBe(0);
  expect(await countPictures()).toBeGreaterThan(3);
  expect(await works(page).count()).toBe(1);
});

test("where it can't be drawn in 3D the office is a list", async () => {
  await addTask("Find a tent", "Researcher", 10);
  await openOffice();
  await works().getByText("Find a tent").waitFor();
  await office().getByText("Lounge 4 without work").waitFor();
  expect(await office().locator("canvas").isVisible()).toBe(false);
});

const named = (...ids: string[]) => ids.map((id) => ({ id }));

test("a project keeps its room, and the office only grows when all rooms are taken", () => {
  expect(giveRooms([], [])).toEqual([null, null, null]);
  expect(giveRooms([], named("a", "b"))).toEqual(["a", "b", null]);
  expect(giveRooms(["a", "b", null], named("c", "b"))).toEqual(["c", "b", null]);
  expect(giveRooms(["a", "b", "c"], named("a", "b", "c", "d", "e"))).toEqual(["a", "b", "c", "d", "e"]);
  // An empty room stays while there is someone in one behind it.
  expect(giveRooms(["a", "b", "c", "d", "e"], named("a", "e"))).toEqual(["a", null, null, null, "e"]);
  expect(giveRooms(["a", "b", "c", "d", "e"], named("a", "d"))).toEqual(["a", null, null, "d"]);
  expect(giveRooms([], named(..."abcdefghij"))).toEqual([..."abcdefgh"]);
});

test("a place keeps its colour while others come and go", () => {
  const places = [..."abcdefgh"].map((letter) => `place ${letter}`);
  const first = chooseColours({}, places);
  expect(new Set(Object.values(first)).size).toBe(8);
  const second = chooseColours(first, [...places.slice(3), "another"]);
  for (const place of places.slice(3)) expect(second[place]).toBe(first[place]);
  expect(Object.keys(second)).not.toContain(places[0]);
});

test("to the upper floor the way goes over the stairs", () => {
  const rooms = 6;
  const isStep = ({ x }: { x: number }) => x > widthOf(rooms);
  expect(findWay(inLounge(0), atDesk(1, false), rooms).some(isStep)).toBe(false);
  const up = findWay(inLounge(0), atDesk(5, false), rooms);
  expect(up.filter(isStep).map(({ y }) => y)).toEqual([0, cornerOf(5).y]);
  expect(findWay(atDesk(5, false), atLeadsDesk, rooms).filter(isStep).map(({ y }) => y)).toEqual([cornerOf(5).y, 0]);
});
