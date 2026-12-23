import { beforeEach, expect, inject, test } from "vitest";
import { safeReturnPath } from "../src/server/return-path.ts";
import { Browser } from "./support/browser.ts";
import { clientCallback, openRequest } from "./support/fake-supabase.ts";

const appUrl = inject("appUrl");
const consentPath = `/oauth/consent?authorization_id=${openRequest}`;

let browser: Browser;
beforeEach(() => {
  browser = new Browser(appUrl);
});

test("someone can sign in with GitHub, stay signed in and sign out", async () => {
  await browser.open("/");
  await browser.press("Sign in with GitHub");
  expect(browser.url).toBe(`${appUrl}/`);
  expect(browser.text).toContain("signed in as ada-l");

  // The first page renewed the session, which only helps if the browser kept the new one.
  await browser.open("/");
  expect(browser.text).toContain("signed in as ada-l");

  await browser.press("Sign out");
  await browser.open("/");
  expect(browser.url).toBe(`${appUrl}/login`);
});

test.each([
  ["Allow", `${clientCallback}?code=client-code`],
  ["Don’t allow", `${clientCallback}?error=access_denied`],
])("someone who has to sign in first can answer %j to an app", async (answer, expected) => {
  await browser.open(consentPath);
  await browser.press("Sign in with GitHub");
  expect(browser.text).toContain("Let Claude use Dandori as you?");
  expect(browser.text).toContain("client.example");

  await browser.press(answer);
  expect(browser.url).toBe(expected);
});

test("a request that Supabase no longer knows is shown as expired", async () => {
  await browser.open("/oauth/consent?authorization_id=old");
  await browser.press("Sign in with GitHub");
  expect(browser.text).toContain("This request has expired");
});

test("a sign-in link can't lead to another site", async () => {
  await browser.open("/login?next=https://evil.example/");
  await browser.press("Sign in with GitHub");
  expect(browser.url).toBe(`${appUrl}/`);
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
