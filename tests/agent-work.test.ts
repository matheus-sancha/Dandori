import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import { agentIcons, type AgentWork } from "@/model";
import { describeAge } from "@/ui/day";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

/* The Agents screen of Ada, who is in the Spring fair and the Playground, and not in Grace's Secret garden. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let session: Awaited<ReturnType<typeof signIn>>;
let ada: Page;
let fair: string;
let playground: string;
let garden: string;

beforeAll(async () => {
  database = await createDatabase();
  await migrate(database.url);
  app = await startApp({ ...inject("appSettings"), DATABASE_URL: database.url, ALLOWED_GITHUB_ACCOUNTS: "ada-l,grace-h" });
  chrome = await launchChrome();
  session = await signIn(chrome, app.url, "ada-l");
  await signIn(chrome, app.url, "grace-h");
  for (const [name, owner] of [["Builder", "ada-l"], ["Scout", "ada-l"], ["Writer", "grace-h"], ["Mole", "grace-h"]]) {
    await run(
      `insert into dandori.people (id, kind, name, icon, owner_id, token_hash)
       select gen_random_uuid(), 'agent', $1, 'Assistant', id, 'not a real one of ' || $1 from dandori.people where github_login = $2`,
      [name, owner],
    );
  }
}, 30_000);

afterAll(async () => {
  await chrome.close();
  app.stop();
  await database.drop();
});

beforeEach(async () => {
  ada = await chrome.newPage({ baseURL: app.url, storageState: session, viewport: { width: 1280, height: 900 } });
  await run("truncate dandori.projects cascade");
  fair = await addProject("Spring fair", { "Ada Lovelace": "Lead", Builder: "Member", Scout: "Member" });
  playground = await addProject("Playground", { "Grace Hopper": "Lead", "Ada Lovelace": "Member", Scout: "Member", Writer: "Member" });
  garden = await addProject("Secret garden", { "Grace Hopper": "Lead", Scout: "Member", Mole: "Member" });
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

async function addTask(project: string, title: string, holder: string, status = "On Going") {
  await run("insert into dandori.tasks (project_id, title, duration, status) values ($1, $2, 2, $3)", [project, title, status]);
  await run(
    `insert into dandori.task_assignees (task_id, project_id, person_id)
     select tasks.id, project_id, people.id from dandori.tasks, dandori.people where title = $1 and people.name = $2`,
    [title, holder],
  );
}

async function post(title: string, author: string, note: string, { minutesAgo = 0, isBlocked = false } = {}) {
  await run(
    `insert into dandori.activity_entries (project_id, task_id, author_id, at, action, changes, note, is_blocked)
     select project_id, tasks.id, people.id, now() - make_interval(mins => $4), 'posted a note', '{}', $3, $5
     from dandori.tasks, dandori.people where title = $1 and people.name = $2`,
    [title, author, note, minutesAgo, isBlocked],
  );
}

async function addSubtasks(title: string, subtasks: [title: string, status: string][]) {
  for (const [subtask, status] of subtasks) {
    await run("insert into dandori.subtasks (task_id, project_id, title, status) select id, project_id, $2, $3 from dandori.tasks where title = $1", [
      title, subtask, status,
    ]);
  }
}

/** Moves a task to another status, as the commands write it down. */
async function move(title: string, author: string, from: string, to: string) {
  await run("update dandori.tasks set status = $2 where title = $1", [title, to]);
  await run(
    `insert into dandori.activity_entries (project_id, task_id, author_id, action, changes)
     select project_id, tasks.id, people.id, 'changed the task', $3 from dandori.tasks, dandori.people where title = $1 and people.name = $2`,
    [title, author, { status: { from, to } }],
  );
}

/** Long enough for the open screen to look again, but not so long that it gives up on the answer. */
const letTimePass = () => ada.clock.runFor(21_000);

/** Opens the screen and waits until it follows what happens, which is a moment after it shows. */
async function openAndFollow() {
  await ada.clock.install();
  await ada.goto("/agents");
  let isFollowing = false;
  const answered = ada.waitForResponse("**/agents/work").then(() => (isFollowing = true));
  while (!isFollowing) {
    // Coming back to its tab makes it look at once.
    await ada.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await Promise.race([answered, new Promise((resolve) => setTimeout(resolve, 1000))]);
  }
}

/** Waits until the agents show in this order. */
const expectNames = (expected: string[]) => expect.poll(names, { timeout: 5000 }).toEqual(expected);

const main = () => ada.getByRole("main");
const agent = (name: string) => main().getByRole("listitem").filter({ has: ada.getByRole("heading", { name, exact: true }) });
const names = () => main().getByRole("heading", { level: 2 }).allInnerTexts();
/** What an agent's card says, a line each. */
const lines = async (name: string) => (await agent(name).innerText()).split("\n").filter(Boolean);

test("the Agents screen says who is on what, with the last note, and who is stuck comes first", async () => {
  await addTask(fair, "Book the hall", "Builder");
  await post("Book the hall", "Builder", "I called them.", { minutesAgo: 200 });
  await post("Book the hall", "Ada Lovelace", "Ask for a discount.", { minutesAgo: 125 });
  await addTask(fair, "Print the posters", "Builder");
  await addTask(playground, "Choose the swings", "Writer");
  await post("Choose the swings", "Writer", "Which colour?", { minutesAgo: 5, isBlocked: true });
  // None of these is being worked on.
  await addTask(fair, "Order the food", "Scout", "Not Started");
  await addTask(fair, "Count the chairs", "Scout", "In Review");
  await ada.goto("/projects");
  await ada.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Agents" }).click();
  await agent("Builder").waitFor();

  expect(await names()).toEqual(["Writer", "Builder", "Scout"]);
  expect(await lines("Writer")).toEqual([
    "Writer", "Agent of Grace Hopper", "Choose the swings", "Playground", "Blocked", "Which colour?", "Writer · 5 minutes ago",
  ]);
  expect(await lines("Builder")).toEqual([
    "Builder", "Book the hall", "Spring fair", "Ask for a discount.", "Ada Lovelace · 2 hours ago", "Print the posters", "Spring fair", "No notes yet",
  ]);
  expect(await lines("Scout")).toEqual(["Scout", "No task On Going", "No report in your projects yet"]);

  await agent("Writer").getByRole("link", { name: "Choose the swings" }).click();
  await ada.getByRole("dialog").getByRole("log", { name: "Activity" }).getByText("Which colour?").waitFor();
});

test("a task says how many of its subtasks are done and which comes next, without those that were dropped", async () => {
  await addTask(fair, "Book the hall", "Builder");
  await addSubtasks("Book the hall", [
    ["Compare the prices", "Completed"], ["Ask the school", "Cancelled"], ["Call the owner", "Paused"], ["Sign the contract", "Not Started"],
  ]);
  await addTask(fair, "Print the posters", "Builder");
  await addSubtasks("Print the posters", [["Choose the paper", "Not Started"], ["Draw the poster", "On Going"], ["Send it to the printer", "On Going"]]);
  await post("Print the posters", "Builder", "Which size?", { isBlocked: true });
  await addTask(fair, "Count the chairs", "Builder");
  await addSubtasks("Count the chairs", [["Look in the cellar", "Completed"], ["Look in the shed", "Completed"]]);
  await addTask(fair, "Sweep the path", "Builder");
  await addSubtasks("Sweep the path", [["Buy a broom", "Cancelled"]]);
  await openAndFollow();
  const said = [
    "Builder",
    "Print the posters", "Spring fair", "Blocked", "0 of 3 done", "Now: Draw the poster", "Which size?", "Builder · Just now",
    "Book the hall", "Spring fair", "1 of 3 done", "Next: Call the owner", "No notes yet",
    "Count the chairs", "Spring fair", "2 of 2 done", "No notes yet",
    "Sweep the path", "Spring fair", "No notes yet",
  ];
  expect(await lines("Builder")).toEqual(said);

  await run("update dandori.subtasks set status = 'Completed' where title = 'Call the owner'");
  await letTimePass();
  await agent("Builder").getByText("Next: Sign the contract").waitFor();
  await agent("Builder").getByText("2 of 3 done").waitFor();

  await ada.goto("/agents?view=chart");
  await ada.getByRole("button", { name: /^Builder/ }).click();
  await ada.getByRole("region", { name: "Org chart" }).getByText("Next: Sign the contract").waitFor();
});

/** The strip in which an agent's work is being done. */
const strip = (name: string) => agent(name).locator("[viewBox='0 0 184 44']");

test("only an agent with a task On Going that reported in the last hour is shown at work", async () => {
  await addTask(fair, "Book the hall", "Builder");
  await post("Book the hall", "Builder", "I called them.", { minutesAgo: 61 });
  await post("Book the hall", "Ada Lovelace", "And?");
  await addTask(fair, "Count the chairs", "Scout", "In Review");
  await post("Count the chairs", "Scout", "There are 80.");
  await addTask(playground, "Choose the swings", "Writer");
  await addTask(playground, "Mow the lawn", "Writer");
  await post("Choose the swings", "Writer", "Which colour?", { isBlocked: true });
  await openAndFollow();
  for (const name of ["Builder", "Scout", "Writer"]) expect(await strip(name).count()).toBe(0);

  await post("Book the hall", "Builder", "They said yes.", { minutesAgo: 58 });
  await post("Choose the swings", "Writer", "I take the red ones.");
  await letTimePass();
  await strip("Builder").waitFor();
  await strip("Writer").waitFor();
  expect(await strip("Scout").count()).toBe(0);
});

test("for every kind of agent its own work is being done", async () => {
  const pictures = new Set<string>();
  await addTask(fair, "Book the hall", "Builder");
  await post("Book the hall", "Builder", "I called them.");
  for (const icon of agentIcons) {
    await run("update dandori.people set icon = $1 where name = 'Builder'", [icon]);
    await ada.goto("/agents");
    await strip("Builder").waitFor();
    pictures.add(await strip("Builder").innerHTML());
    // Its parts move, and not only the picture as a whole.
    expect(await strip("Builder").evaluate((strip) => strip.getAnimations({ subtree: true }).length)).toBeGreaterThan(2);
  }
  expect(pictures.size).toBe(agentIcons.length);
  await run("update dandori.people set icon = 'Assistant' where name = 'Builder'");
});

test("an agent that had to do with another one a moment ago says so", async () => {
  const contacts = async () => {
    const work = (await (await ada.request.get("/agents/work")).json()) as AgentWork[];
    const nameOf = (id: string) => work.find(({ agent }) => agent.id === id)!.agent.name;
    return work.flatMap(({ agent, contacts }) => contacts.map(({ kind, to }) => `${agent.name} ${kind} ${nameOf(to)}`)).sort();
  };
  await addTask(playground, "Choose the swings", "Writer");
  await addTask(playground, "Hang the swings", "Scout", "Not Started");
  await run(
    `insert into dandori.dependencies (project_id, predecessor_id, successor_id, type)
     select before.project_id, before.id, after.id, 'Finish to Start' from dandori.tasks before, dandori.tasks after
     where before.title = 'Choose the swings' and after.title = 'Hang the swings'`,
  );
  await post("Choose the swings", "Writer", "Red or blue?");
  await post("Choose the swings", "Ada Lovelace", "Red.");
  await post("Choose the swings", "Scout", "An old note.", { minutesAgo: 16 });
  // Ada isn't in this project.
  await addTask(garden, "Dig a tunnel", "Mole");
  await post("Dig a tunnel", "Scout", "How deep?");
  expect(await contacts()).toEqual([]);

  await post("Choose the swings", "Scout", "Blue ones fade.", { minutesAgo: 5 });
  expect(await contacts()).toEqual(["Scout took part Writer"]);
  await ada.goto("/agents");
  await agent("Scout").getByText("Worked with Writer · 5 minutes ago").waitFor();

  // Whoever completes it, the next one can start because of Writer.
  await move("Choose the swings", "Ada Lovelace", "In Review", "Completed");
  expect(await contacts()).toEqual(["Scout took part Writer", "Writer handed over Scout"]);
  await ada.goto("/agents");
  await agent("Writer").getByText("Handed work to Scout · Just now").waitFor();
  await run("update dandori.tasks set status = 'Cancelled' where title = 'Hang the swings'");
  expect(await contacts()).toEqual(["Scout took part Writer"]);

  await addTask(playground, "Mow the lawn", "Writer", "In Review");
  await run("update dandori.tasks set reviewer_id = (select id from dandori.people where name = 'Scout') where title = 'Mow the lawn'");
  await run(
    `insert into dandori.activity_entries (project_id, task_id, author_id, action, changes)
     select project_id, tasks.id, people.id, 'handed the task over for review', '{}' from dandori.tasks, dandori.people where title = 'Mow the lawn' and people.name = 'Writer'`,
  );
  expect(await contacts()).toEqual(["Scout took part Writer", "Writer handed over Scout"]);
});

test("an agent without a task says when it last reported in a project of yours", async () => {
  await addTask(fair, "Book the hall", "Scout", "In Review");
  await post("Book the hall", "Scout", "I called them.", { minutesAgo: 2 * 24 * 60 });
  await post("Book the hall", "Ada Lovelace", "Thanks.", { minutesAgo: 60 });
  await addTask(garden, "Dig a tunnel", "Scout", "In Review");
  await post("Dig a tunnel", "Scout", "Found a chest.", { minutesAgo: 5 });
  // Dandori brings a recurring task back in the name of who made it recurring.
  await run(
    `insert into dandori.activity_entries (project_id, task_id, author_id, action, changes)
     select project_id, tasks.id, people.id, 'made the task come back', '{}' from dandori.tasks, dandori.people where title = 'Book the hall' and people.name = 'Scout'`,
  );
  await openAndFollow();
  expect(await lines("Scout")).toEqual(["Scout", "No task On Going", "Last reported 2 days ago"]);
  // Not even that it reported elsewhere.
  await post("Dig a tunnel", "Writer", "It is deep.");
  await post("Book the hall", "Scout", "They said yes.");
  await letTimePass();
  await agent("Scout").getByText("Last reported just now").waitFor();
  expect(await lines("Writer")).toEqual(["Writer", "Agent of Grace Hopper", "No task On Going", "No report in your projects yet"]);

  await ada.goto("/agents?view=chart");
  const card = ada.getByRole("button", { name: /^Scout/ });
  expect((await card.innerText()).split("\n").filter(Boolean)).toEqual(["Scout", "No task On Going"]);
  await card.click();
  await ada.getByText("Last reported just now").waitFor();
});

test("a blocked task shows in any status until it is over, before what its agent goes on with", async () => {
  await addTask(fair, "Book the hall", "Builder");
  await addTask(fair, "Print the posters", "Builder");
  await post("Print the posters", "Builder", "Which size?", { isBlocked: true });
  for (const [title, status] of [["Test the slide", "In Review"], ["Mow the lawn", "Completed"], ["Sweep the path", "Cancelled"]] as const) {
    await addTask(playground, title, "Writer", status);
    await post(title, "Writer", "Who has the key?", { isBlocked: true });
  }
  await ada.goto("/agents");
  expect(await names()).toEqual(["Builder", "Writer", "Scout"]);
  expect(await agent("Builder").locator("strong").allInnerTexts()).toEqual(["Print the posters", "Book the hall"]);
  expect(await lines("Writer")).toEqual([
    "Writer", "Agent of Grace Hopper", "Test the slide", "Playground · In Review", "Blocked", "Who has the key?", "Writer · Just now",
  ]);
});

test("nothing shows of a project that you aren't in, on the screen or in what it asks for", async () => {
  await addTask(garden, "Dig a tunnel", "Scout");
  await post("Dig a tunnel", "Scout", "Found a chest.", { isBlocked: true });
  await ada.goto("/agents");
  expect(await names()).toEqual(["Builder", "Scout", "Writer"]);
  expect(await lines("Scout")).toEqual(["Scout", "No task On Going", "No report in your projects yet"]);
  const answer = await ada.request.get("/agents/work");
  expect(answer.status()).toBe(200);
  expect(await answer.text()).not.toMatch(/tunnel|chest|garden|Mole/);
  expect((await fetch(`${app.url}/agents/work`)).status).toBe(401);
});

test("the open screen follows what agents do within a minute, and says when it can't", async () => {
  await addTask(fair, "Book the hall", "Scout");
  await post("Book the hall", "Scout", "I called them.");
  await openAndFollow();
  expect(await names()).toEqual(["Scout", "Builder", "Writer"]);
  await ada.evaluate(() => Object.assign(window, { isSamePage: true }));

  await addTask(playground, "Choose the swings", "Writer");
  await post("Choose the swings", "Writer", "Which colour?", { isBlocked: true });
  await letTimePass();
  await expectNames(["Writer", "Scout", "Builder"]);
  await agent("Writer").getByText("Which colour?").waitFor();

  // Going on with it answers the question, as everywhere in Dandori.
  await move("Choose the swings", "Writer", "Paused", "On Going");
  await move("Book the hall", "Scout", "On Going", "In Review");
  await letTimePass();
  await expectNames(["Writer", "Builder", "Scout"]);
  expect(await agent("Writer").getByText("Blocked").count()).toBe(0);

  await ada.context().setOffline(true);
  await letTimePass();
  await main().getByText("so this may be out of date").waitFor();
  expect(await names()).toEqual(["Writer", "Builder", "Scout"]);
  await ada.context().setOffline(false);
  await letTimePass();
  await expect.poll(() => main().getByText("so this may be out of date").count(), { timeout: 5000 }).toBe(0);
  expect(await ada.evaluate(() => "isSamePage" in window)).toBe(true);
});

test("in the background the screen asks for nothing, and it asks as soon as it is back", async () => {
  await openAndFollow();
  const hide = (hidden: boolean) =>
    ada.evaluate((hidden) => {
      Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  let looks = 0;
  ada.on("request", (request) => request.url().includes("/agents/work") && looks++);
  await hide(true);
  await addTask(fair, "Book the hall", "Scout");
  await ada.clock.runFor(60_000);
  expect(looks).toBe(0);
  await hide(false);
  await agent("Scout").getByText("Book the hall").waitFor();
  expect(looks).toBe(1);
});

test("someone who was signed out in the meantime is asked to sign in", async () => {
  await openAndFollow();
  await ada.context().clearCookies();
  await letTimePass();
  await ada.waitForURL("**/login?*");
});

test("on a phone the Agents screen fits, also with long words", async () => {
  const address = "https://example.com/" + "a-long-address/".repeat(10);
  await addTask(fair, address, "Builder");
  await post(address, "Builder", address, { isBlocked: true });
  await addSubtasks(address, [[address, "On Going"]]);
  await ada.setViewportSize(phone);
  await ada.goto("/agents");
  await agent("Builder").getByText("Blocked").waitFor();
  expect(await findSidewaysScrolling(ada)).toEqual([]);
  const { x, width } = (await agent("Builder").boundingBox())!;
  expect(x).toBeGreaterThanOrEqual(0);
  expect(x + width).toBeLessThanOrEqual(phone.width);
});

test.each(["light", "dark"] as const)("replacing the accent leaves none of the old %s one on the Agents screen", async (colorScheme) => {
  await addTask(fair, "Book the hall", "Builder");
  await ada.emulateMedia({ colorScheme });
  await ada.goto("/agents");
  await expectAccentToBeReplaceable(ada);
});

test.each([
  [0, "Just now"],
  [59, "Just now"],
  [60, "1 minute ago"],
  [3599, "59 minutes ago"],
  [3600, "1 hour ago"],
  [86_399, "23 hours ago"],
  [86_400, "1 day ago"],
  [200_000, "2 days ago"],
])("something from %i seconds ago reads as %s", (seconds, words) => {
  expect(describeAge(seconds)).toBe(words);
});
