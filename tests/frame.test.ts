import type { Browser } from "playwright-core";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { launchChrome } from "./support/chrome.ts";
import { openRequest } from "./support/fake-supabase.ts";
import { expectAccentToBeReplaceable, findSidewaysScrolling, phone, signIn } from "./support/screens.ts";

const appUrl = inject("appUrl");
const screens = ["/projects", "/projects/new", "/brief", "/agents", "/activity"];

let chrome: Browser;
let session: Awaited<ReturnType<typeof signIn>>;

beforeAll(async () => {
  chrome = await launchChrome();
  session = await signIn(chrome, appUrl, "ada-l");
}, 30_000);

afterAll(() => chrome.close());

const openPage = (options: Parameters<Browser["newPage"]>[0] = {}) =>
  chrome.newPage({ baseURL: appUrl, storageState: session, ...options });

test("the navigation opens each screen and marks where you are", async () => {
  const page = await openPage();
  await page.goto("/");
  const navigation = page.getByRole("navigation", { name: "Main" });
  for (const [name, emptyState] of [
    ["Activity", "No activity yet"],
    ["My brief", "Nothing needs you"],
    ["Agents", "No agents yet"],
    ["Projects", "No projects yet"],
  ] as const) {
    await navigation.getByRole("link", { name }).click();
    await page.getByRole("heading", { name: emptyState }).waitFor();
    expect(await page.getByRole("heading", { level: 1 }).textContent()).toBe(name);
    expect(await navigation.locator("[aria-current=page]").textContent()).toBe(name);
  }
});

test("the account menu opens and signs out", async () => {
  const page = await openPage();
  await page.goto("/projects");
  const signOut = page.getByRole("button", { name: "Sign out" });
  expect(await signOut.isVisible()).toBe(false);

  await page.getByRole("button", { name: "Account: Ada Lovelace" }).click();
  await signOut.click();
  await page.waitForURL("/login");
});

test("on a phone the navigation is a bar at the bottom and nothing scrolls sideways", async () => {
  const page = await openPage({ viewport: phone });
  for (const screen of screens) {
    await page.goto(screen);
    const bar = (await page.getByRole("navigation", { name: "Main" }).boundingBox())!;
    expect(bar.width).toBe(phone.width);
    expect(bar.y + bar.height).toBe(phone.height);

    await page.getByRole("button", { name: /^Account/ }).click();
    expect(await findSidewaysScrolling(page)).toEqual([]);
  }
});

test.each([
  ["light", "rgb(255, 255, 255)"],
  ["dark", "rgb(41, 41, 41)"],
] as const)("a device set to %s gets that look", async (colorScheme, surface) => {
  const page = await openPage({ colorScheme });
  await page.goto("/projects");
  const header = page.locator("main header");
  expect(await header.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(surface);
});

test.each(["light", "dark"] as const)("replacing the accent leaves none of the old %s one anywhere", async (colorScheme) => {
  const page = await openPage({ colorScheme });
  const signedOut = await openPage({ colorScheme, storageState: undefined });
  const places = [...screens, `/oauth/consent?authorization_id=${openRequest}`].map((path) => [page, path] as const);
  for (const [tab, path] of [...places, [signedOut, "/login"] as const]) {
    await tab.goto(path);
    await expectAccentToBeReplaceable(tab);
  }
});

test("the browser tab and a phone's home screen get Dandori's icon, even before signing in", async () => {
  const page = await openPage({ storageState: undefined });
  await page.goto("/login");
  for (const [rel, type] of [
    ["icon", "image/svg+xml"],
    ["apple-touch-icon", "image/png"],
  ] as const) {
    const address = await page.locator(`link[rel="${rel}"]`).getAttribute("href");
    const icon = await page.request.get(address!);
    expect(icon.status()).toBe(200);
    expect(icon.headers()["content-type"]).toContain(type);
  }
});
