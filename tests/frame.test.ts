import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { launchChrome } from "./support/chrome.ts";

const appUrl = inject("appUrl");
const screens = ["/projects", "/projects/new", "/brief", "/activity"];
const phone = { width: 400, height: 800 };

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
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(phone.width);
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

test("replacing the accent leaves none of the old one on any screen", async () => {
  const page = await openPage({ colorScheme: "light" });
  for (const screen of screens) {
    await page.goto(screen);
    expect(await countElementsUsing(page, "rgb(91, 95, 199)")).toBeGreaterThan(0);

    await page.addStyleTag({
      content: ":root:root { --accent: rgb(1, 2, 3); --accent-fill: rgb(1, 2, 3); --accent-fill-hover: rgb(1, 2, 3); }",
    });
    expect(await countElementsUsing(page, "rgb(1, 2, 3)")).toBeGreaterThan(0);
    expect(await countElementsUsing(page, "rgb(91, 95, 199)")).toBe(0);
  }
});

function countElementsUsing(page: Page, color: string): Promise<number> {
  return page.evaluate((color) => {
    const uses = (element: Element, part?: string) => {
      const style = getComputedStyle(element, part);
      return [style.color, style.backgroundColor, style.borderTopColor, style.fill, style.outlineColor].includes(color);
    };
    return [...document.querySelectorAll("*")].filter((element) => uses(element) || uses(element, "::before")).length;
  }, color);
}
