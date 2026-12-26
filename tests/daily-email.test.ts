import { readFile } from "node:fs/promises";
import type { Browser as Chrome } from "playwright-core";
import { afterAll, beforeAll, beforeEach, expect, inject, onTestFinished, test, vi } from "vitest";
import { migrate } from "../db/migrate.ts";
import type { Outcome, Person, Project } from "../src/model.ts";
import { createAgent, getAgent } from "../src/server/agents.ts";
import { addMember, createProject, createTask, postNote, setReviewer, setTaskStatus, updateTask } from "../src/server/commands.ts";
import { sendDailyEmails } from "../src/server/daily-email.ts";
import { database } from "../src/server/database.ts";
import { startApp } from "./support/app.ts";
import { Browser } from "./support/browser.ts";
import { launchChrome } from "./support/chrome.ts";
import { createDatabase, query } from "./support/database.ts";
import { startFakeEmail } from "./support/fake-email.ts";
import { findSidewaysScrolling, phone } from "./support/screens.ts";

/* The email that people get once a day when something waits for them, with a stand-in for Resend. */

const secret = "a-secret-of-the-tests";
let testDatabase: Awaited<ReturnType<typeof createDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;
let email: Awaited<ReturnType<typeof startFakeEmail>>;
let chrome: Chrome;
let ada: Person;
let grace: Person;
let project: Project;

beforeAll(async () => {
  chrome = await launchChrome();
  email = await startFakeEmail();
  testDatabase = await createDatabase();
  await migrate(testDatabase.url);
  const settings = { DATABASE_URL: testDatabase.url, ALLOWED_GITHUB_ACCOUNTS: "ada-l,grace-h", CRON_SECRET: secret, ...email.settings };
  Object.assign(process.env, settings);
  app = await startApp({ ...inject("appSettings"), ...settings });
  process.env.APP_URL = app.url;
  await new Browser(app.url).signIn("ada-l");
  await new Browser(app.url).signIn("grace-h");
  [ada, grace] = (await query(testDatabase.url, `select id, kind, github_login as "githubLogin", name from dandori.people order by name`)) as [Person, Person];
}, 30_000);

afterAll(async () => {
  await chrome.close();
  app.stop();
  email.stop();
  await database().end();
  await testDatabase.drop();
});

/** Grace leads the project, and Ada works in it. */
beforeEach(async () => {
  await forgetEmails();
  await database().query("truncate dandori.projects cascade");
  project = done(await createProject(grace, { name: "Spring fair", startDate: "2090-03-01" }));
  done(await addMember(grace, { projectId: project.id, memberId: ada.id, role: "Member" }));
});

/** Makes it as if nobody got an email yet. */
async function forgetEmails() {
  email.forget();
  await database().query("update dandori.people set emailed_on = null");
}

function done<T>(outcome: Outcome<T>): T {
  if (!outcome.ok) throw new Error(`Refused: ${outcome.reason}`);
  return outcome.value;
}

const addTask = async (title: string) => done(await createTask(grace, { projectId: project.id, title })).id;
async function addTaskToReview(title: string) {
  const taskId = await addTask(title);
  done(await updateTask(grace, { taskId, assign: [grace.id] }));
  done(await setReviewer(grace, { taskId, reviewer: ada.id }));
  done(await setTaskStatus(grace, { taskId, status: "On Going" }));
  done(await setTaskStatus(grace, { taskId, status: "In Review" }));
  return taskId;
}
async function addBlockedTask(title: string, text = "Which hall?") {
  const taskId = await addTask(title);
  done(await updateTask(grace, { taskId, assign: [ada.id] }));
  done(await postNote(ada, { taskId, text, isBlocked: true }));
  return taskId;
}
async function addAgent() {
  const { token } = done(await createAgent(grace, { name: "Scout", icon: "Researcher" }));
  const agent = (await getAgent(token))!;
  done(await addMember(grace, { projectId: project.id, memberId: agent.id, role: "Member" }));
  return agent;
}

const call = (authorization?: string) => fetch(`${app.url}/api/daily-email`, { headers: authorization ? { Authorization: authorization } : {} });
/** Starts the job as Vercel does. */
const run = async () => (await call(`Bearer ${secret}`)).json();
const linkTo = (taskId: string) => `${app.url}/projects/${project.id}/board?task=${taskId}`;
const footer = "You get this email at most once a day, and only when something waits for you.";
const listSent = () => email.sent.map(({ to, subject }) => [to, subject]);

test("a review is emailed to the reviewer, with its project and a link", async () => {
  const taskId = await addTaskToReview("Paint <b>& hang</b> the sign");
  expect(await run()).toEqual({ sent: 1, failed: 0 });
  expect(email.sent).toEqual([
    {
      from: "Dandori <onboarding@resend.dev>",
      to: "ada-l@example.com",
      subject: "1 task waits for you in Dandori",
      text: `Paint <b>& hang</b> the sign\nSpring fair: Grace Hopper is waiting for your review\n${linkTo(taskId)}\n\n${footer}`,
      html: expect.stringContaining("Paint &lt;b&gt;&amp; hang&lt;/b&gt; the sign</a>"),
    },
  ]);
});

/** Opens an email as an app would that shows no pictures. */
async function openEmail(html: string, options: Parameters<Chrome["newPage"]>[0] = {}) {
  const page = await chrome.newPage(options);
  onTestFinished(() => page.close());
  await page.route("**", (route) => route.abort());
  await page.setContent(html);
  return page;
}

test("the email greets someone and shows a card for each task, in a group for each reason", async () => {
  const agent = await addAgent();
  const compare = await addTask("Compare printers");
  done(await updateTask(grace, { taskId: compare, assign: [agent.id], duration: 5, deadline: "2090-03-02" }));
  const hall = await addBlockedTask("Book the hall", "Which <hall>?");
  const tent = await addBlockedTask("Rent a tent", "How big?");
  await run();
  const page = await openEmail(email.sent.find(({ to }) => to === "grace-h@example.com")!.html);
  const lines = (await page.locator("body").innerText()).split(/\s*\n\s*/).filter(Boolean);
  expect(lines.map((line) => line.trim())).toEqual([
    "Dandori",
    "Hi Grace. 3 tasks wait for you.",
    "!\t2 tasks are blocked",
    ...["Book the hall", "In Spring fair", "Ada Lovelace is blocked: Which <hall>?", "Planned finish 01/03/90"],
    ...["Rent a tent", "In Spring fair", "Ada Lovelace is blocked: How big?", "Planned finish 01/03/90"],
    "?\t1 task needs a reviewer",
    ...["Compare printers", "In Spring fair", "Pick a reviewer for the work of Scout", "Planned finish 05/03/90 Late, deadline 02/03/90"],
    "Open My brief",
    footer,
  ]);
  const links = await page.getByRole("link").evaluateAll((all) => all.map((link) => (link as HTMLAnchorElement).href));
  expect(links).toEqual([linkTo(hall), linkTo(tent), linkTo(compare), `${app.url}/brief`]);
});

test("the email fits on a phone, follows its dark mode and has only colours of the theme", async () => {
  await addTaskToReview(`Paint the ${"very ".repeat(18)}long sign for ${"x".repeat(75)}`);
  await run();
  const { html } = email.sent[0]!;
  const page = await openEmail(html, { viewport: phone, colorScheme: "dark" });
  expect(await findSidewaysScrolling(page)).toEqual([]);
  const title = page.getByRole("link").first();
  expect(await title.evaluate((link) => getComputedStyle(link).color)).toBe("rgb(255, 255, 255)");
  await page.emulateMedia({ colorScheme: "light" });
  expect(await title.evaluate((link) => getComputedStyle(link).color)).toBe("rgb(36, 36, 36)");

  // An email can't read the theme, so each of its pairs of colours has to be the same as there.
  const theme = await readFile("src/ui/theme.css", "utf8");
  const pairs = [...html.matchAll(/\.[bc]-([a-z-]+)\{(?:background-)?color:(#\w+)!important\}/g)];
  expect(pairs.length).toBeGreaterThan(0);
  for (const [, name, dark] of pairs) expect(theme).toMatch(new RegExp(`--${name}: (light-dark\\(#\\w+, ${dark}\\)|${dark});`));
});

test("a blocked task is emailed to who holds it and who leads the project, with the start of a long note", async () => {
  await addBlockedTask("Book the hall", `Which\n\nhall? ${"x".repeat(1_000)}`);
  expect(await run()).toEqual({ sent: 2, failed: 0 });
  const [toAda, toGrace] = email.sent;
  expect(toAda).toMatchObject({ to: "ada-l@example.com", text: expect.stringMatching(/\nSpring fair: Blocked: Which hall\? x{100,}…\n/) });
  expect(toGrace).toMatchObject({ to: "grace-h@example.com", text: expect.stringMatching(/\nSpring fair: Ada Lovelace is blocked: Which hall\? x{100,}…\n/) });
});

test("an agent's task without a reviewer is emailed to the Lead, and never to the agent", async () => {
  const agent = await addAgent();
  const taskId = await addTask("Compare printers");
  done(await updateTask(grace, { taskId, assign: [agent.id] }));
  done(await postNote(agent, { taskId, text: "Which paper?", isBlocked: true }));
  await run();
  expect(listSent()).toEqual([["grace-h@example.com", "1 task waits for you in Dandori"]]);
  // Once it isn't blocked any more, it still has no reviewer.
  done(await postNote(grace, { taskId, text: "The thick one", isBlocked: false }));
  await forgetEmails();
  await run();
  expect(email.sent).toMatchObject([{ to: "grace-h@example.com", text: expect.stringContaining("Pick a reviewer for the work of Scout") }]);
});

test("several tasks come in one email, the most pressing first", async () => {
  await addBlockedTask("Book the hall");
  await addTaskToReview("Paint the sign");
  await addTaskToReview("Print posters");
  await run();
  const [toAda] = email.sent;
  expect(toAda!.subject).toBe("3 tasks wait for you in Dandori");
  expect(toAda!.text.split("\n\n").map((item) => item.split("\n")[0])).toEqual(["Paint the sign", "Print posters", "Book the hall", footer]);
});

test("nobody gets an email when nothing waits for them, or only Quiet and Unplaced tasks do", async () => {
  expect(await run()).toEqual({ sent: 0, failed: 0 });
  const taskId = await addTask("Book the hall");
  done(await updateTask(grace, { taskId, assign: [ada.id, grace.id] }));
  done(await setTaskStatus(grace, { taskId, status: "On Going" }));
  await database().query("update dandori.tasks set created_at = now() - interval '30 days' where id = $1", [taskId]);
  await database().query("update dandori.activity_entries set at = now() - interval '30 days' where task_id = $1", [taskId]);
  expect(await run()).toEqual({ sent: 0, failed: 0 });
  expect(email.sent).toEqual([]);
});

test("someone gets one email a day, also when the job runs twice or two runs overlap", async () => {
  await addTaskToReview("Paint the sign");
  const counts = await Promise.all([run(), run()]);
  expect(counts.map(({ sent }) => sent).sort()).toEqual([0, 1]);
  await addTaskToReview("Print posters");
  expect(await run()).toEqual({ sent: 0, failed: 0 });
  expect(email.sent).toHaveLength(1);

  onTestFinished(() => void vi.useRealTimers());
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 86_400_000 });
  expect(await sendDailyEmails()).toEqual({ sent: 1, failed: 0 });
  expect(listSent()).toEqual([
    ["ada-l@example.com", "1 task waits for you in Dandori"],
    ["ada-l@example.com", "2 tasks wait for you in Dandori"],
  ]);
});

test("an email that fails is logged and doesn't stop the others, and the next run tries it again", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => log.mockRestore());
  await addBlockedTask("Book the hall");
  email.refused.add("ada-l@example.com");
  expect(await sendDailyEmails()).toEqual({ sent: 1, failed: 1 });
  expect(listSent()).toEqual([["grace-h@example.com", "1 task waits for you in Dandori"]]);
  expect(log.mock.calls).toEqual([["The daily email to ada-l failed:", expect.objectContaining({ message: expect.stringContaining("Resend answered 403") })]]);

  email.refused.clear();
  expect(await sendDailyEmails()).toEqual({ sent: 1, failed: 0 });
  expect(listSent()).toHaveLength(2);
});

test("an email that arrived although its answer got lost isn't sent again", async () => {
  await addTaskToReview("Paint the sign");
  email.losesNextAnswer = true;
  expect(await run()).toEqual({ sent: 0, failed: 1 });
  expect(await run()).toEqual({ sent: 1, failed: 0 });
  expect(email.sent).toHaveLength(1);
});

test("someone who may no longer use Dandori gets no email", async () => {
  await addTaskToReview("Paint the sign");
  vi.stubEnv("ALLOWED_GITHUB_ACCOUNTS", "grace-h");
  onTestFinished(() => void vi.unstubAllEnvs());
  expect(await sendDailyEmails()).toEqual({ sent: 0, failed: 0 });
});

test("the link in the email opens the task after signing in", async () => {
  await addTaskToReview("Paint the sign");
  await run();
  const link = email.sent[0]!.text.match(/http\S+/)![0];
  const browser = new Browser(app.url);
  await browser.open(link);
  expect(browser.url).toContain("/login?next=");
  await browser.signIn("ada-l");
  expect(browser.url).toBe(link);
  expect(browser.text).toContain("Paint the sign");
});

test("the job only starts with its secret, and not at all without that setting", async () => {
  await addTaskToReview("Paint the sign");
  for (const authorization of [undefined, "", secret, "Bearer", "Bearer wrong", `Bearer ${secret}2`]) {
    expect((await call(authorization)).status).toBe(401);
  }
  // The app of the whole test run has no such setting.
  for (const authorization of ["Bearer ", "Bearer undefined", "Bearer null", `Bearer ${secret}`]) {
    const response = await fetch(`${inject("appUrl")}/api/daily-email`, { headers: { Authorization: authorization } });
    expect(response.status).toBe(401);
  }
  expect(email.sent).toEqual([]);
});
