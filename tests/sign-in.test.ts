import { beforeEach, expect, inject, onTestFinished, test } from "vitest";
import { safeReturnPath } from "../src/server/return-path.ts";
import { startApp } from "./support/app.ts";
import { Browser } from "./support/browser.ts";
import { query } from "./support/database.ts";
import {
  clientCallback,
  grace,
  openRequest,
  requestForgottenBeforeAnswer,
  requestFromAllowedApp,
} from "./support/fake-supabase.ts";

const appUrl = inject("appUrl");
const consentPath = (request: string) => `/oauth/consent?authorization_id=${request}`;

let browser: Browser;
beforeEach(() => {
  browser = new Browser(appUrl);
});

test("someone on the allowed list lands on Projects, stays signed in and can sign out", async () => {
  await browser.signIn("ada-l");
  expect(browser.url).toBe(`${appUrl}/projects`);
  expect(browser.text).toContain("Ada Lovelace");
  expect(browser.text).toContain("No projects yet");

  // The first page renewed the session, which only helps if the browser kept the new one.
  await browser.open("/activity");
  expect(browser.url).toBe(`${appUrl}/activity`);

  await browser.press("Sign out");
  await browser.open("/activity");
  expect(browser.url).toBe(`${appUrl}/login?next=%2Factivity`);
});

test("someone who isn't on the allowed list only gets a page that says so", async () => {
  await browser.signIn("grace-h");
  const screens = ["/", "/projects", "/projects/new", "/brief", "/activity"];
  for (const path of [...screens, "/login", "/oauth/consent", consentPath(openRequest)]) {
    await browser.open(path);
    expect(browser.url).toBe(`${appUrl}/not-allowed`);
  }
  expect(browser.text).toContain("grace-h");

  await browser.press("Sign out");
  expect(browser.url).toBe(`${appUrl}/login`);
});

test("changing the allowed list is enough to let someone in", async () => {
  const app = await startApp({ ...inject("appSettings"), ALLOWED_GITHUB_ACCOUNTS: "grace-h" });
  onTestFinished(() => void app.stop());

  const newcomer = new Browser(app.url);
  await newcomer.signIn("grace-h");
  expect(newcomer.url).toBe(`${app.url}/projects`);

  const removed = new Browser(app.url);
  await removed.signIn("ada-l");
  expect(removed.url).toBe(`${app.url}/not-allowed`);
});

test.each([
  ["still gets in when the new one is allowed", "old-name, grace-h", "/projects"],
  ["doesn't get in when only the old one is allowed", "old-name", "/not-allowed"],
])("someone who changed their GitHub username %s", async (_, allowed, expected) => {
  const settings = { ...inject("appSettings"), ALLOWED_GITHUB_ACCOUNTS: allowed };
  const app = await startApp(settings);
  onTestFinished(() => void app.stop());
  const { DATABASE_URL } = settings;
  await query(DATABASE_URL, `delete from dandori.people where id = '${grace.id}'`);
  await query(DATABASE_URL, `insert into dandori.people values ('${grace.id}', 'old-name', 'Old Name')`);

  const renamed = new Browser(app.url);
  await renamed.signIn("grace-h");
  expect(renamed.url).toBe(`${app.url}${expected}`);
  expect(await query(DATABASE_URL, `select github_login, name from dandori.people where id = '${grace.id}'`)).toEqual([
    { github_login: "grace-h", name: "Grace Hopper" },
  ]);
});

test.each([
  ["Allow", `${clientCallback}?code=client-code`],
  ["Don’t allow", `${clientCallback}?error=access_denied`],
])("someone who has to sign in first can answer %j to an app", async (answer, expected) => {
  await browser.open(consentPath(openRequest));
  await browser.signIn("ada-l");
  expect(browser.text).toContain("Let Claude use Dandori as you?");
  expect(browser.text).toContain("client.example");

  await browser.press(answer);
  expect(browser.url).toBe(expected);
});

test("an app that was allowed before isn't asked about again", async () => {
  await browser.open(consentPath(requestFromAllowedApp));
  await browser.signIn("ada-l");
  expect(browser.url).toBe(`${clientCallback}?code=client-code`);
});

test("a request that Supabase no longer knows is shown as expired", async () => {
  await browser.open(consentPath("unknown"));
  await browser.signIn("ada-l");
  expect(browser.text).toContain("This request has expired");

  await browser.open(consentPath(requestForgottenBeforeAnswer));
  await browser.press("Allow");
  expect(browser.text).toContain("This request has expired");
});

test("a sign-in link can't lead to another site", async () => {
  await browser.open("/login?next=https://evil.example/");
  await browser.signIn("ada-l");
  expect(browser.url).toBe(`${appUrl}/projects`);
});

test.each([
  ["without a code", "/auth/callback"],
  ["with a code that isn't valid", "/auth/callback?code=made-up"],
])("coming back from GitHub %s leads to sign-in, never to another site", async (_, callback) => {
  await browser.open(`${callback}${callback.includes("?") ? "&" : "?"}next=//evil.example/`);
  expect(browser.url).toBe(`${appUrl}/login?error=sign-in&next=%2F`);
  expect(browser.text).toContain("GitHub sign-in didn’t finish");
});

test("the consent page can't be shown inside another site", async () => {
  const response = await fetch(`${appUrl}/oauth/consent`);
  expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
});

test.each([
  ["/oauth/consent?authorization_id=abc", "/oauth/consent?authorization_id=abc"],
  ["https://evil.example/", "/"],
  ["//evil.example/", "/"],
  ["/\\evil.example/", "/"],
  ["/\t/evil.example/", "/"],
  ["/..//evil.example/", "/"],
  ["javascript:alert(1)", "/"],
  [undefined, "/"],
])("after sign-in, %j leads to %j", (requested, expected) => {
  expect(safeReturnPath(requested)).toBe(expected);
});
