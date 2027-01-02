import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, onTestFinished, test } from "vitest";
import { migrate } from "../db/migrate.ts";
import { chooseLook } from "@/app/(app)/agents/office/clothes";
import { sipAt } from "@/app/(app)/agents/office/coffee";
import { chooseColours } from "@/app/(app)/agents/office/colours";
import { chooseSpot } from "@/app/(app)/agents/office/dogs";
import { ballAt, ballSize, playerAt } from "@/app/(app)/agents/office/games";
import { chooseLooks } from "@/app/(app)/agents/office/people";
import { atDesk, atLeadsDesk, cornerOf, dogHomes, findWay, findWayBetween, inLounge, listSpots, pingPong, widthOf } from "@/app/(app)/agents/office/plan";
import { giveRooms, mostRooms, type Figure } from "@/app/(app)/agents/office/rooms";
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
  await office(page).getByText(/^Lounge (\d|Everyone)/).waitFor();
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
  await office().getByText("Planner Nobody is at work").waitFor();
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
  await people(page).getByRole("button", { name: "Researcher" }).first().click();
  const doings = office(page).getByRole("region", { name: "What Researcher is doing" });
  await doings.getByText("Task 4").waitFor();
  // It is completely in the picture, or in the list on a phone.
  await expect.poll(async () => {
    const [{ x, width }, whole] = await Promise.all([doings.boundingBox().then((box) => box!), page.viewportSize()!]);
    return x >= 0 && x + width <= whole.width;
  }).toBe(true);
  expect(await findSidewaysScrolling(page)).toEqual([]);
  await expectAccentToBeReplaceable(page);
  // The names of the dogs are in the picture, and not in the list.
  for (const name of ["Brigitte", "Thor"]) await expect.poll(() => office(page).getByText(name).isVisible()).toBe(!("viewport" in screen));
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
  }, { timeout: 30_000 }).toBe(0);
  expect(await countPictures()).toBeGreaterThan(3);
  expect(await works(page).count()).toBe(1);
}, 45_000);

test("where it can't be drawn in 3D the office is a list", async () => {
  await addTask("Find a tent", "Researcher", 10);
  await openOffice();
  await works().getByText("Find a tent").waitFor();
  await office().getByText("Lounge 4 without work").waitFor();
  expect(await office().locator("canvas").isVisible()).toBe(false);
});

const people = (page = ada) => office(page).getByRole("list", { name: "Agents in the office" });

test("a click on an agent shows what it is doing, on GitHub in that room and in Dandori", async () => {
  await chooseRepos("ada-l/website", "ada-l/budget");
  put("ada-l/website", {
    1: issue("Show the map", [claim("cse_1", 120)]),
    2: pull("Closes #1"),
    3: issue("Draw the poster", [claim("cse_2", 65)], { labels: ["design"] }),
  });
  put("ada-l/budget", { 1: issue("Pay the band", [claim("cse_3", 60)]), 2: pull("Closes #1", [say("Verdict: back to Engineer", 30)]) });
  await addTask("Sell tickets", "Engineer", 200);
  await openOffice();
  const open = async (name: string) => {
    await people().getByRole("button", { name }).click();
    return office().getByRole("region", { name: /^What .* is doing$/ });
  };
  // It works in two rooms, and each shows what it does there.
  const engineer = await open("Engineer website");
  await engineer.getByRole("heading", { name: "Engineer" }).waitFor();
  expect(await engineer.getByRole("link").allInnerTexts()).toEqual([expect.stringMatching(/^Show the map\s+Being reviewed, round 1/), expect.stringMatching(/^Sell tickets\s+Spring fair[^]*A note\./)]);
  expect(await engineer.getByRole("link").first().getAttribute("href")).toBe("https://github.com/ada-l/website/issues/1");
  const other = await open("Engineer budget: sent back");
  await other.getByText("Pay the band").waitFor();
  expect(await office().getByRole("region").count()).toBe(1);

  const reviewer = await open("Security Reviewer website");
  await reviewer.getByText("Show the map").waitFor();
  await reviewer.getByText("No task On Going").waitFor();
  const lead = await open("Planner With budget: sent back");
  await lead.getByText("No report in your projects yet").waitFor();
  const resting = await open("Researcher Lounge");
  await resting.getByText("In the lounge").waitFor();

  // It closes with the keyboard, with its button, and with a click elsewhere.
  await ada.keyboard.press("Escape");
  await resting.waitFor({ state: "detached" });
  expect(await people().getByRole("button", { name: "Researcher" }).evaluate((button) => button === document.activeElement)).toBe(true);
  await ada.keyboard.press("Enter");
  await resting.getByRole("button", { name: "Close" }).click();
  await resting.waitFor({ state: "detached" });
  await open("Researcher Lounge");
  await office().getByText("Your office").click();
  await resting.waitFor({ state: "detached" });
});

test("someone who waits for an answer gets one in their panel, and then doesn't wait any more", async () => {
  const party = await addProject("Party");
  await addTask("Draw the map", "Designer", 300, true);
  await addTask("Plan the party", "Designer", 300, false, party);
  await openOffice();
  await people().getByRole("button", { name: "Designer Spring fair: blocked" }).click();
  const doings = office().getByRole("region", { name: "What Designer is doing" });
  const answer = doings.getByRole("textbox", { name: "Answer Designer" });
  await doings.getByText("This also ends Blocked.").waitFor();
  // What was written is still there when it opens again.
  await answer.fill("Use the old map.");
  await doings.getByRole("button", { name: "Close" }).click();
  await people().getByRole("button", { name: "Designer Spring fair: blocked" }).click();
  expect(await answer.inputValue()).toBe("Use the old map.");
  await ada.keyboard.press("Control+Enter");
  await doings.getByText("Posted. Designer sees it when it next reads the task.").waitFor();
  await doings.getByText("Use the old map.").waitFor();
  // It reported hours ago, so without the wait it isn't at work any more, and the panel went along to the lounge.
  await doings.getByText("In the lounge").waitFor();
  const rows = await run("select note, is_blocked, people.name from dandori.activity_entries join dandori.people on people.id = author_id where at > now() - interval '1 minute'");
  expect(rows).toEqual([{ note: "Use the old map.", is_blocked: false, name: "Ada Lovelace" }]);

  // A task that isn't blocked asks for no answer, but can get a note. In a project where she is a Sponsor she can't write any.
  await run("update dandori.memberships set role = 'Sponsor' where project_id = $1 and person_id in (select id from dandori.people where name = 'Ada Lovelace')", [fair]);
  await openOffice();
  await people().getByRole("button", { name: "Designer" }).click();
  await doings.getByText("Draw the map").waitFor();
  expect(await doings.getByRole("button", { name: "Write a note" }).count()).toBe(1);
  await doings.getByRole("button", { name: "Write a note" }).click();
  await ada.keyboard.type("Is there cake?");
  // Why it is refused is said there, and what was written stays.
  await run("delete from dandori.memberships where project_id = $1 and person_id in (select id from dandori.people where name = 'Ada Lovelace')", [party]);
  await doings.getByRole("button", { name: "Post" }).click();
  await doings.getByRole("alert").waitFor();
  expect(await doings.getByRole("textbox", { name: "Note for Designer" }).inputValue()).toBe("Is there cake?");
});

test("what an agent is doing stays open while the agent goes to work, and without that agent in Dandori it shows the rest", async () => {
  await chooseRepos("ada-l/website");
  await run("update dandori.people set name = 'Painter' where name = 'Designer'");
  await ada.clock.install();
  await openOffice();
  await people().getByRole("button", { name: "Engineer Lounge" }).click();
  await office().getByText("In the lounge").waitFor();
  put("ada-l/website", { 1: issue("Send the ticket", [claim("cse_1", 5)]), 2: issue("Draw the poster", [claim("cse_2", 5)], { labels: ["design"] }) });
  await ada.clock.fastForward(50_000);
  await office().getByRole("region", { name: "What Engineer is doing" }).getByText("Send the ticket").waitFor();
  await people().getByRole("button", { name: "Designer website" }).click();
  const standIn = office().getByRole("region", { name: "What Designer is doing" });
  await standIn.getByText("Draw the poster").waitFor();
  await standIn.getByText("None of your agents in Dandori").waitFor();
});

test("in the picture an agent can be clicked, and what it is doing is beside it", async () => {
  await addTask("Find a tent", "Researcher", 10);
  const page = await openAs(session, { reducedMotion: "reduce" });
  onTestFinished(() => page.context().close());
  await openOffice(page);
  await people(page).getByRole("button", { name: "Researcher" }).click();
  const doings = office(page).getByRole("region", { name: "What Researcher is doing" });
  await doings.getByText("Find a tent").waitFor();
  const [button, panel] = await Promise.all([people(page).getByRole("button", { name: "Researcher" }).boundingBox(), doings.boundingBox()]);
  const isBeside = panel!.x >= button!.x + button!.width / 2 || panel!.x + panel!.width <= button!.x + button!.width / 2;
  expect(isBeside).toBe(true);
  const { width, height } = page.viewportSize()!;
  expect(panel!.x >= 0 && panel!.y >= 0 && panel!.x + panel!.width <= width && panel!.y + panel!.height <= height).toBe(true);
}, 45_000);

test("everyone with the same kind of work looks different, and keeps their looks", () => {
  const [ada, bob, cleo] = ["ada", "bob", "cleo"].map((id): Figure => ({ id, name: id, icon: id === "cleo" ? "Writer" : "Engineer" })) as [Figure, Figure, Figure];
  const at = (place: string, figure: Figure) => ({ mark: `${place}/${figure.id}`, figure, room: null, trouble: null });
  const agents = [ada, bob, cleo];
  const first = chooseLooks({}, [at("one", ada), at("two", ada), at("lounge", bob), at("lounge", cleo)], agents);
  expect(first).toEqual({ "one/ada": 0, "two/ada": 2, "lounge/bob": 1, "lounge/cleo": 0 });
  // Who goes somewhere else is still the same person, and the others don't change.
  expect(chooseLooks(first, [at("two", ada), at("three", bob), at("lounge", cleo)], agents)).toEqual({ "two/ada": 2, "three/bob": 1, "lounge/cleo": 0 });
  expect(chooseLooks({ "two/ada": 2 }, [at("lounge", ada)], agents)).toEqual({ "lounge/ada": 2 });
});

test("those with the same work can be told apart, also when there are as many as there are rooms", () => {
  const jobs = ["Engineer", "Writer", "Designer", "Guard", "Reviewer", "Researcher", "Planner", "Teacher", "Analyst", "Assistant"] as const;
  for (const job of jobs) {
    const looks = Array.from({ length: mostRooms }, (_, number) => chooseLook(job, number));
    expect(new Set(looks.map(({ character, skin, hair, cloth }) => [character, skin, hair, cloth].join())).size).toBe(mostRooms);
    // Hair in the colour of the skin would look like none.
    for (const { skin, hair } of looks) expect(hair).not.toBe(skin);
  }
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
  expect(findWay(inLounge(0, 1), atDesk(1, false), rooms).some(isStep)).toBe(false);
  const up = findWay(inLounge(0, 1), atDesk(5, false), rooms);
  expect(up.filter(isStep).map(({ y }) => y)).toEqual([0, cornerOf(5).y]);
  expect(findWay(atDesk(5, false), atLeadsDesk, rooms).filter(isStep).map(({ y }) => y)).toEqual([cornerOf(5).y, 0]);
});

test("the dogs wander from any spot to any other, over the stairs when it is upstairs, and never to the same one", () => {
  for (const rooms of [3, 4, 6]) {
    const spots = listSpots(rooms);
    const names = spots.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(expect.arrayContaining(Object.values(dogHomes)));
    for (const from of spots) {
      for (const to of spots) {
        const way = [from, ...findWayBetween(from, to, rooms)];
        expect(way.at(-1)).toMatchObject({ x: to.x, y: to.y, z: to.z });
        // Between the floors they are only on the stairs.
        for (const [index, { x, y }] of way.slice(1).entries()) if (y !== way[index]!.y) expect(Math.min(x, way[index]!.x)).toBeGreaterThan(widthOf(rooms));
      }
    }
    const [here, there] = Object.values(dogHomes);
    for (const chance of [0, 0.3, 0.6, 0.999, 1]) expect([here, there]).not.toContain(chooseSpot(spots, [here!, there!], chance).name);
  }
});

test("the person at the desk works, and now and then takes a sip and puts the mug back", () => {
  const minute = Array.from({ length: 600 }, (_, tenth) => sipAt(tenth / 10));
  expect(sipAt(0)).toEqual({ hand: 0, mug: 0, tip: 0 });
  expect(minute.filter(({ mug }) => mug === 0).length).toBeGreaterThan(300);
  // The mug only moves with a hand at it, and is only tipped at the mouth.
  expect(minute.filter(({ mug, hand }) => mug > 0 && hand < 1)).toEqual([]);
  expect(minute.filter(({ tip, mug }) => tip > 0 && mug < 0.8)).toEqual([]);
  expect(minute.some(({ tip }) => tip === 1)).toBe(true);
});

test("in the lounge two play ping-pong, and who is alone plays on the television", () => {
  const places = (count: number) => Array.from({ length: count }, (_, index) => inLounge(index, count));
  expect(places(1).map(({ pose }) => pose)).toEqual(["play"]);
  expect(places(4).map(({ pose }) => pose)).toEqual(["rally", "rally", "play", "play"]);
  expect(new Set(places(12).map(({ x, z }) => `${x} ${z}`)).size).toBe(12);
  // From one game to another nobody goes out of the door.
  expect(Math.min(...findWay(inLounge(0, 2), inLounge(0, 1), 3).map(({ z }) => z))).toBeGreaterThan(9);
});

test("the ball goes over the net, bounces at the other side and is at a bat when it is hit", () => {
  const rally = Array.from({ length: 4_000 }, (_, step) => step / 250).map((moment) => ({ ...ballAt(moment), moment }));
  for (const { x, y } of rally) if (Math.abs(x) < 0.03) expect(y).toBeGreaterThan(0.16 + ballSize / 2);
  const bounces = rally.filter(({ y }, step) => step > 0 && step < rally.length - 1 && y < rally[step - 1]!.y && y <= rally[step + 1]!.y);
  expect(bounces.length).toBeGreaterThan(15);
  for (const { x, y } of bounces) {
    expect(Math.abs(x)).toBeLessThan(pingPong.long / 2);
    expect(y).toBeLessThan(0.02);
  }
  for (const hit of [0, 1, 2, 3, 4, 5]) {
    const moment = hit * 0.8 + 1e-6;
    const player = playerAt(moment, hit % 2 === 0);
    expect(player.side).toBeCloseTo(ballAt(moment).z, 3);
    expect(player.swing).toBeCloseTo(0, 3);
  }
});
