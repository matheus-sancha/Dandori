import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { launchChrome } from "./support/chrome.ts";
import { openRequest } from "./support/fake-supabase.ts";

const appUrl = inject("appUrl");
const screens = ["/projects", "/projects/new", "/brief", "/activity"];
const phone = { width: 400, height: 800 };
/** The accent's light and dark values. */
const purples = ["rgb(91, 95, 199)", "rgb(79, 82, 178)", "rgb(127, 133, 245)"];

let chrome: Browser;
let session: Awaited<ReturnType<ReturnType<Page["context"]>["storageState"]>>;

beforeAll(async () => {
  chrome = await launchChrome();
  const page = await chrome.newPage({ baseURL: appUrl });
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in with GitHub" }).click();
  await page.getByRole("button", { name: "Continue as ada-l" }).click();
  await page.waitForURL("/projects");
  session = await page.context().storageState();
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
    expect(await countElementsUsing(tab, purples)).toBeGreaterThan(0);

    await tab.addStyleTag({
      content: ":root:root { --accent: rgb(1, 2, 3); --accent-fill: rgb(1, 2, 3); --accent-fill-hover: rgb(1, 2, 3); }",
    });
    expect(await countElementsUsing(tab, ["rgb(1, 2, 3)"])).toBeGreaterThan(0);
    expect(await countElementsUsing(tab, purples)).toBe(0);
  }
});

/** The page itself and everything in it that can be scrolled sideways, by a person or by the browser. */
function findSidewaysScrolling(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll("html, body, body *")]
      .filter((element) => element.scrollWidth > element.clientWidth)
      .filter((element) => element === document.documentElement || getComputedStyle(element).overflowX !== "visible")
      .map((element) => element.outerHTML.slice(0, 80)),
  );
}

function countElementsUsing(page: Page, colors: string[]): Promise<number> {
  return page.evaluate((colors) => {
    const uses = (element: Element, part?: string) => {
      const style = getComputedStyle(element, part);
      return [style.color, style.backgroundColor, style.borderTopColor, style.fill].some((color) => colors.includes(color));
    };
    return [...document.querySelectorAll("*")].filter((element) => uses(element) || uses(element, "::before")).length;
  }, colors);
}
