import type { Browser, Page } from "playwright-core";
import { expect } from "vitest";

export const phone = { width: 400, height: 800 };
/** The accent's light and dark values. */
const slates = ["rgb(58, 74, 90)", "rgb(169, 188, 207)", "rgb(77, 97, 117)", "rgb(44, 57, 70)", "rgb(91, 113, 137)"];

/** Signs someone in, and answers with what a page needs to be theirs. */
export async function signIn(chrome: Browser, appUrl: string, githubLogin: string) {
  const page = await chrome.newPage({ baseURL: appUrl });
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in with GitHub" }).click();
  await page.getByRole("button", { name: `Continue as ${githubLogin}` }).click();
  await page.waitForURL("/projects");
  const session = await page.context().storageState();
  await page.close();
  return session;
}

/** The page itself and everything in it that can be scrolled sideways, by a person or by the browser. */
export function findSidewaysScrolling(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll("html, body, body *")]
      .filter((element) => element.scrollWidth > element.clientWidth)
      // What is clipped can't be scrolled at all.
      .filter((element) => element === document.documentElement || !["visible", "clip"].includes(getComputedStyle(element).overflowX))
      .map((element) => element.outerHTML.slice(0, 80)),
  );
}

/** Gives the open page another accent, and checks that nothing keeps the old one. */
export async function expectAccentToBeReplaceable(page: Page) {
  expect(await countElementsUsing(page, slates)).toBeGreaterThan(0);
  await page.addStyleTag({
    content: ":root:root { --accent: rgb(1, 2, 3); --accent-fill: rgb(1, 2, 3); --accent-fill-hover: rgb(1, 2, 3); }",
  });
  expect(await countElementsUsing(page, ["rgb(1, 2, 3)"])).toBeGreaterThan(0);
  expect(await countElementsUsing(page, slates)).toBe(0);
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
