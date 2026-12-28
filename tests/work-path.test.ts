import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, test } from "vitest";
import type { WorkPath } from "@/model";
import { migrate } from "../db/migrate.ts";
import { startApp } from "./support/app.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { githubAppSettings, startFakeGithub } from "./support/fake-github.ts";
import { expectAccentToBeReplaceable, phone, signIn } from "./support/screens.ts";

/* The strip on an open task, with what Ada's team did on a stand-in for GitHub. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let chrome: Browser;
let github: Awaited<ReturnType<typeof startFakeGithub>>;
let session: Awaited<ReturnType<typeof signIn>>;
let graces: Awaited<ReturnType<typeof signIn>>;
let ada: Page;
let project: string;
let task: string;

type Repos = Parameters<typeof startFakeGithub>[0];
type Item = Repos[string]["items"][number];
const repos: Repos = { "ada-l/website": { items: {} }, "ada-l/budget": { isPrivate: true, hasApp: true, items: {} }, "ada-l/surprise": { isPrivate: true, items: {} } };

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000 - 5_000).toISOString();
const say = (body: string, hours: number, by = "ada-l") => ({ by, body, at: hoursAgo(hours) });
/** With the line that is under everything an agent writes there. */
const claim = (session: string, hours: number, by?: string) => say(`Claimed by session ${session}\n\n---\n_Generated_`, hours, by);
const release = (session: string, hours: number, by?: string) => say(`Released by session ${session}`, hours, by);
const issue = (comments: Item["comments"], more: Partial<Item> = {}): Item => ({ title: "Send the ticket", state: "open", comments, ...more });
const pull = (body: string, openedAt: number, more: Partial<Item> = {}, pullMore: Item["pull"] = {}): Item => ({
  title: "A pull request", state: "open", createdAt: hoursAgo(openedAt), ...more, pull: { draft: true, body, ...pullMore },
});
const readyAt = (hours: number) => ({ event: "ready_for_review" as const, at: hoursAgo(hours) });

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
  for (const repo of Object.values(repos)) repo.items = {};
  await run("truncate dandori.projects cascade");
  await run("update dandori.people set team_repos = case when github_login = 'ada-l' then '{Ada-L/Website}'::text[] else '{}' end");
  [{ id: project }] = (await run("insert into dandori.projects (name, start_date) values ('Refresh the website', '2026-01-05') returning id")) as [{ id: string }];
  await run("insert into dandori.memberships (project_id, person_id, role) select $1, id, 'Lead' from dandori.people where github_login = 'ada-l'", [project]);
  [{ id: task }] = (await run(
    "insert into dandori.tasks (project_id, title, duration, status) values ($1, 'Send the ticket by email', 3, 'On Going') returning id",
    [project],
  )) as [{ id: string }];
  ada = await openAs(session);
  github.asked.length = 0;
  return () => ada.context().close();
});

const run = (text: string, values: unknown[] = []) => query(database.url, text, values);
const openAs = (storageState: typeof session) => chrome.newPage({ baseURL: app.url, storageState, viewport: { width: 1280, height: 900 } });
const put = (items: Repos[string]["items"], repo = "ada-l/website") => (repos[repo]!.items = items);

async function link(...items: string[]) {
  for (const name of items) {
    const [repo, number] = name.split("#");
    await run("insert into dandori.github_links (task_id, repo, number, added_at) values ($1, $2, $3, clock_timestamp())", [task, repo, number]);
  }
}

const strip = (page = ada) => page.getByRole("region", { name: "Build and review" });
async function open(page = ada) {
  await page.goto(`/projects/${project}/board?task=${task}`);
  await page.getByRole("dialog").getByRole("region", { name: "GitHub" }).waitFor();
}
/** What each step says, once GitHub answered, with a star at the current one. */
async function readSteps(page = ada) {
  await strip(page).getByRole("listitem").first().waitFor();
  return strip(page).getByRole("listitem").evaluateAll((steps) =>
    steps.map((step) => (step.ariaCurrent === "step" ? "* " : "") + [...step.children].map((part) => part.textContent?.trim()).filter(Boolean).join(", ")),
  );
}
const ask = async (page = ada): Promise<WorkPath> => (await page.request.get(`/work-path?task=${task}`)).json();
const askNames = async () => (await ask()).steps.map(({ name, outcome }) => [name, outcome].filter(Boolean).join(" "));
/** The parts of the repo that GitHub was asked about. */
const readAsked = () => github.asked.map(({ question }) => question.split("/repos/ada-l/website/")[1]).filter((part) => part && part !== "installation").sort();

/** An issue whose pull request was sent back twice, ended without passing, and is ready. */
const threeRounds = (): Repos[string]["items"] => ({
  42: issue([claim("cse_1", 26), release("cse_1", 1)]),
  45: pull(
    "Closes ada-l/website#42", 22,
    {
      comments: [
        say("Verdict: ready for Ada", 21.5, "mallory"),
        claim("cse_9", 21.4, "mallory"),
        say("Verdict: back to Engineer\nStandards: pass — link\nSpec: fail — link\nSecurity: fail — link", 21),
        say("Verdict: back to Engineer\nStandards: fail — link", 18),
        say("Verdict: not passed\nStandards: fail — link\nOpen: the button moves", 2),
        say("I had a look.\nVerdict: ready for Ada", 1.5),
      ],
      reviews: [say("Axis: spec — fail", 19), say("Axis: spec — pass", 18.5, "mallory"), say("Nice work", 17), say("Axis: standards — fail", 3)],
      events: [readyAt(0.7)],
    },
    { draft: false, commits: [hoursAgo(23), hoursAgo(1)] },
  ),
});

test("the strip shows each round of the work with its role, when it began and what failed, and leads to the pull request", async () => {
  put(threeRounds());
  await link("ada-l/website#42");
  const [before] = await run("select to_jsonb(tasks) as task, (select count(*) from dandori.activity_entries) as entries from dandori.tasks");
  await open();
  expect(await readSteps()).toEqual([
    "Build Engineer, Done, Started 1 day ago",
    "Review Reviewers, Sent back: Spec and Security, Started 22 hours ago",
    "Build Engineer, Done, Started 21 hours ago",
    "Review Reviewers, Sent back: Standards, Started 19 hours ago",
    "Build Engineer, Done, Started 18 hours ago",
    "Review Reviewers, Not passed: Standards, Started 3 hours ago",
    "* Your call You, Now·the review didn’t pass, Ready 42 minutes ago",
  ]);
  await strip().getByText("ada-l/website#42").waitFor();
  const call = strip().getByRole("link", { name: "Your call: open the pull request ada-l/website#45 on GitHub" });
  expect(await call.getAttribute("href")).toBe("https://github.com/ada-l/website/issues/45");
  expect(await call.getAttribute("target")).toBe("_blank");
  // The whole line leads there, also its icon.
  const { x, y, height } = (await strip().locator("[aria-current]").boundingBox())!;
  expect(await ada.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.tagName, [x + 18, y + height / 2])).toBe("A");
  expect(await run("select to_jsonb(tasks) as task, (select count(*) from dandori.activity_entries) as entries from dandori.tasks")).toEqual([before]);
});

test("a design comes before its build, and nothing is the current step once all is merged", async () => {
  const design = pull("Design for #42", 40, { labels: ["design"], comments: [say("Verdict: ready for Ada", 39)], events: [readyAt(38)] });
  const merge = (item: Item, hours: number): Item => ({ ...item, state: "closed", pull: { ...item.pull, draft: false, mergedAt: hoursAgo(hours) } });
  await link("ada-l/website#42");
  put({ 42: issue([claim("cse_1", 41)], { labels: ["design-first"] }) });
  expect(await askNames()).toEqual(["Design"]);
  const claims = [claim("cse_1", 41), release("cse_1", 38), claim("cse_2", 30)];
  put({ 42: issue(claims), 43: { ...design, pull: { ...design.pull, draft: false } } });
  expect(await askNames()).toEqual(["Design done", "Review passed", "Your call"]);
  put({ 42: issue(claims), 43: merge(design, 29), 44: pull("Closes #42", 28) });
  await open();
  expect(await readSteps()).toEqual([
    "Design Designer, Done, Started 1 day ago", "Review Reviewers, Passed, Started 1 day ago", "Your call You, Merged, Ready 1 day ago",
    "Build Engineer, Done, Started 1 day ago", "* Review Reviewers, Now, Started 1 day ago",
  ]);
  put({ 42: issue(claims, { state: "closed" }), 43: merge(design, 29), 44: merge(pull("Closes #42", 28), 20) });
  const { steps } = await ask();
  expect(steps.slice(3).map(({ name, outcome }) => `${name} ${outcome}`)).toEqual(["Build done", "Your call merged"]);
  expect(steps.some(({ isCurrent }) => isCurrent)).toBe(false);
});

test("a task shows no strip and no space for it when nothing in it is claimed, and asks only about the repos you chose", async () => {
  put({
    1: issue([claim("cse_1", 3, "mallory"), say("> Claimed by session cse_2", 2)]),
    2: pull("Closes #1", 2),
    3: pull("Closes #4", 2, { comments: [claim("cse_3", 1)] }, { by: "mallory" }),
    4: issue([]),
    5: pull("Closes #1", 2, { comments: [claim("cse_4", 1)] }, { by: "mallory" }),
    6: pull("Closes #1", 1, { comments: [say("Verdict: ready for Ada", 1), claim("cse_5", 1, "mallory")] }),
  });
  await link("ada-l/website#1", "ada-l/website#3", "ada-l/website#99", "ada-l/budget#1");
  // Of the pull requests that name an issue, only Ada's own can be claimed by her team, and only one with a comment.
  expect(await ask()).toEqual({ item: null, steps: [], missing: [] });
  expect(readAsked()).toEqual([
    "issues/1", "issues/1/timeline", "issues/3", "issues/3/timeline", "issues/6/timeline", "issues/99", "issues/99/timeline",
  ]);
  await open();
  await strip().waitFor({ state: "detached" });

  await run("update dandori.people set team_repos = '{ada-l/other}'");
  github.asked.length = 0;
  expect(await ask()).toEqual({ item: null, steps: [], missing: [] });
  expect(github.asked).toEqual([]);
  await open();
  expect(await strip().count()).toBe(0);
});

test("a linked pull request leads to its issue, and one without an issue has steps of its own", async () => {
  put({ 42: issue([claim("cse_1", 5)]), 45: pull("Closes #42", 4), 46: pull("A small fix", 3, { comments: [claim("cse_2", 2)] }) });
  await link("ada-l/website#45");
  expect(await ask()).toMatchObject({ item: { repo: "ada-l/website", number: 42 }, steps: [{ name: "Build" }, { name: "Review", isCurrent: true }] });
  await run("delete from dandori.github_links");
  await link("ada-l/website#46");
  expect(await ask()).toMatchObject({ item: { number: 46 }, steps: [{ name: "Build", outcome: "done" }, { name: "Review", isCurrent: true }] });
});

test("a claim of the issue's own pull request counts without being linked too", async () => {
  put({ 42: issue([]), 45: pull("Closes #42", 4, { comments: [claim("cse_1", 3)] }) });
  await link("ada-l/website#42");
  await open();
  expect(await readSteps()).toEqual(["Build Engineer, Done, Started 4 hours ago", "* Review Reviewers, Now, Started 4 hours ago"]);
  await strip().getByText("ada-l/website#42").waitFor();
});

test("a task that opens from My brief shows the strip too", async () => {
  put(threeRounds());
  await link("ada-l/website#42");
  await run("update dandori.tasks set status = 'In Review', reviewer_id = (select id from dandori.people where github_login = 'ada-l')");
  await ada.goto(`/brief?task=${task}`);
  expect(await readSteps()).toHaveLength(7);
});

test("a link that is added to an open task is looked at at once", async () => {
  put({ 42: issue([claim("cse_1", 5)]), 50: issue([claim("cse_2", 2)]) });
  await link("ada-l/website#42");
  await open();
  await strip().getByText("ada-l/website#42").waitFor();
  const links = ada.getByRole("dialog").getByRole("region", { name: "GitHub" });
  await links.getByRole("button", { name: "Link an issue or pull request" }).click();
  await links.getByLabel("Its address on GitHub").fill("ada-l/website#50");
  await links.getByRole("button", { name: "Add link" }).click();
  // Long before it looks at GitHub again by itself.
  await strip().getByText("ada-l/website#50").waitFor({ timeout: 10_000 });
});

test("the account's name counts in any case, and a pull request that is both a design and closes the issue is a design", async () => {
  await link("ada-l/website#42");
  const by = { by: "Ada-L" };
  const sentBack = say("Verdict: back to Designer", 3, "Ada-L");
  put({ 42: issue([claim("cse_1", 5, "Ada-L")]), 45: pull("Closes #42. Design for #42.", 4, { comments: [sentBack] }, by) });
  expect(await askNames()).toEqual(["Design done", "Review sent back", "Design"]);
});

test("a pull request by someone else or in another repo is no step, whatever it says", async () => {
  await link("ada-l/website#42");
  const claimed = issue([claim("cse_1", 5)]);
  put({ 42: claimed, 45: pull("Closes #42", 4, {}, { by: "mallory" }) });
  expect(await askNames()).toEqual(["Build"]);
  put({ 42: claimed });
  put({ 7: pull("Closes ada-l/website#42", 4) }, "ada-l/budget");
  expect(await askNames()).toEqual(["Build"]);
});

test("a commit after a review that sent the work back begins the next one", async () => {
  await link("ada-l/website#42");
  const sentBack = { comments: [say("Verdict: back to Engineer", 3)] };
  put({ 42: issue([claim("cse_1", 5)]), 45: pull("Closes #42", 4, sentBack, { commits: [hoursAgo(4.5)] }) });
  expect(await askNames()).toEqual(["Build done", "Review sent back", "Build"]);
  put({ 42: issue([claim("cse_1", 5)]), 45: pull("Closes #42", 4, sentBack, { commits: [hoursAgo(4.5), hoursAgo(2)] }) });
  await open();
  expect((await readSteps()).slice(-2)).toEqual(["Build Engineer, Done, Started 3 hours ago", "* Review Reviewers, Now, Started 2 hours ago"]);
});

test("the strip has words for every other way that work can stand", async () => {
  await link("ada-l/website#42");
  const claimed = issue([claim("cse_1", 9)]);
  const over = issue([claim("cse_1", 9)], { state: "closed" });
  const passed = say("Verdict: ready for Ada", 6);
  const lastStep = async (items: Repos[string]["items"]) => {
    put(items);
    await open();
    return (await readSteps()).at(-1);
  };
  expect(await lastStep({ 42: issue([claim("cse_1", 9), release("cse_1", 8)]) })).toBe("* Build Engineer, Now·nobody has it, Started 9 hours ago");
  expect(await lastStep({ 42: over })).toBe("Build Engineer, Closed, Started 9 hours ago");
  expect(await lastStep({ 42: claimed, 45: pull("Closes #42", 7, { comments: [passed] }) })).toBe(
    "* Review Reviewers, Now·passed, not handed over yet, Started 7 hours ago",
  );
  expect(await lastStep({ 42: claimed, 45: pull("Closes #42", 7, { comments: [say("Verdict: not passed", 6)] }) })).toBe(
    "* Review Reviewers, Now·not passed, not handed over yet, Started 7 hours ago",
  );
  // It was ready, and went back to a draft.
  const events: Item["events"] = [readyAt(5), { event: "convert_to_draft", at: hoursAgo(4) }];
  expect(await lastStep({ 42: claimed, 45: pull("Closes #42", 7, { comments: [passed], events }) })).toBe(
    "* Review Reviewers, Now·passed, not handed over yet, Started 7 hours ago",
  );
  const closed = pull("Closes #42", 7, { state: "closed", closedAt: hoursAgo(3), comments: [passed], events: [readyAt(5)] });
  expect(await lastStep({ 42: over, 45: closed })).toBe("Your call You, Closed without merging, Ready 5 hours ago");
  expect(await lastStep({ 42: claimed, 45: closed })).toBe("* Build Engineer, Now·not started yet, Ready 3 hours ago");

  const taken = pull("Closes #42", 7, { comments: [passed, claim("cse_2", 2)], events: [readyAt(5)] }, { draft: false });
  put({ 42: claimed, 45: taken });
  await open();
  expect((await readSteps()).slice(-2)).toEqual(["Your call You, You sent it back, Ready 5 hours ago", "* Build Engineer, Now, Started 2 hours ago"]);
});

test("a timeline that others made very long isn't read to its end", async () => {
  put({ 42: issue([claim("cse_1", 5), ...Array.from({ length: 1_100 }, () => say("Hello", 4, "mallory"))]) });
  await link("ada-l/website#42");
  expect((await ada.request.get(`/work-path?task=${task}`)).status()).toBe(502);
  expect(readAsked().filter((part) => part === "issues/42/timeline").length).toBe(10);
});

test("with several links the strip follows what was claimed last, also when that was a pull request that isn't linked", async () => {
  await run("update dandori.people set team_repos = '{ada-l/website,ada-l/budget}'");
  put({ 1: issue([claim("cse_1", 9)]), 2: issue([claim("cse_2", 5), release("cse_2", 4)]) });
  put({ 7: issue([claim("cse_3", 7)]) }, "ada-l/budget");
  await link("ada-l/website#1", "ada-l/website#2", "ada-l/budget#7");
  expect((await ask()).item).toEqual({ repo: "ada-l/website", number: 2 });
  put({ ...repos["ada-l/website"]!.items, 3: pull("Closes #1", 8, { comments: [claim("cse_4", 2)], updatedAt: hoursAgo(2) }) });
  expect((await ask()).item).toEqual({ repo: "ada-l/website", number: 1 });

  // Of many links, those that were added last count.
  await link(...Array.from({ length: 10 }, (_, index) => `ada-l/website#${index + 20}`));
  expect((await ask()).item).toBeNull();
});

test("only the person whose team it is sees the strip, and only in their own projects", async () => {
  put(threeRounds());
  await link("ada-l/website#42");
  await run("update dandori.people set team_repos = '{ada-l/website}'");
  const grace = await openAs(graces);
  // Grace isn't in the project.
  expect(await ask(grace)).toEqual({ item: null, steps: [], missing: [] });
  expect(github.asked).toEqual([]);
  await run("insert into dandori.memberships (project_id, person_id, role) select $1, id, 'Member' from dandori.people where github_login = 'grace-h'", [project]);
  await open(grace);
  await strip(grace).waitFor({ state: "detached" });
  expect(await ask(grace)).toEqual({ item: null, steps: [], missing: [] });
  await grace.context().close();
  expect((await fetch(`${app.url}/work-path?task=${task}`)).status).toBe(401);
  expect((await ada.request.get("/work-path?task=nothing")).status()).toBe(400);
});

test("an open task follows GitHub within a minute, and keeps the last known steps when GitHub stops answering", async () => {
  put({ 42: issue([claim("cse_1", 0.4)]) });
  await link("ada-l/website#42");
  await ada.clock.install();
  await open();
  expect(await readSteps()).toEqual(["* Build Engineer, Now, Started 24 minutes ago"]);
  put({ 42: issue([claim("cse_1", 0.4)]), 45: pull("Closes #42", 0) });
  await ada.clock.runFor(50_000);
  await expect.poll(() => readSteps()).toEqual(["Build Engineer, Done, Started 24 minutes ago", "* Review Reviewers, Now, Started just now"]);
  expect(await strip().getByRole("status").innerText()).toBe("");
  github.isDown = true;
  await ada.clock.runFor(50_000);
  await strip().getByRole("status").getByText("GitHub can’t be read, so this may be out of date.").waitFor();
  expect((await readSteps()).length).toBe(2);
});

test("the strip says when GitHub can't be read or a repo can't be found, and the rest of the task still works", async () => {
  put(threeRounds());
  await link("ada-l/website#42");
  github.isDown = true;
  await ada.clock.install();
  await open();
  const status = strip().getByRole("status");
  await status.getByText("Can’t read GitHub").waitFor();
  expect(await status.innerText()).toContain("Dandori tries again by itself. The rest of the task still works.");
  await ada.getByRole("dialog").getByLabel("Priority").selectOption("Urgent");
  await expect.poll(async () => (await run("select priority from dandori.tasks"))[0]).toEqual({ priority: "Urgent" });
  github.isDown = false;
  await ada.clock.runFor(50_000);
  expect((await readSteps()).length).toBe(7);

  await run("delete from dandori.github_links");
  await run("update dandori.people set team_repos = '{ada-l/surprise,ada-l/website}'");
  await link("ada-l/surprise#1");
  await open();
  await status.getByText("Dandori can’t find ada-l/surprise. If it is private, the Dandori GitHub App has to be installed there.").waitFor();
  // What can be read goes before that.
  await link("ada-l/website#42");
  await open();
  expect((await readSteps()).length).toBe(7);
});

test("three rounds of review can be read on a phone, and with only a keyboard", async () => {
  put(threeRounds());
  await link("ada-l/website#42");
  for (const width of [phone.width, 320]) {
    await ada.setViewportSize({ width, height: 800 });
    await open();
    expect((await readSteps())[1]).toBe("Review Reviewers, Sent back: Spec and Security, Started 22 hours ago");
    expect(await ada.getByRole("dialog").evaluate(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth)).toBe(0);
    const box = (await strip().getByRole("list").boundingBox())!;
    for (const part of await strip().getByRole("listitem").locator("> span:not([data-plain])").all()) {
      const { x, width } = (await part.boundingBox())!;
      expect(x + width).toBeLessThanOrEqual(box.x + box.width);
    }
  }
  await strip().getByRole("link").focus();
  expect(await strip().locator("[aria-current]").evaluate((step) => getComputedStyle(step).outlineStyle)).toBe("solid");
});

test.each(["light", "dark"] as const)("replacing the accent leaves none of the old %s one on the strip", async (colorScheme) => {
  put(threeRounds());
  await link("ada-l/website#42");
  await ada.emulateMedia({ colorScheme });
  await open();
  await readSteps();
  await expectAccentToBeReplaceable(ada);
});
