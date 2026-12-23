import { expect, inject, test } from "vitest";
import { safeReturnPath } from "../src/server/return-path.ts";

test("someone who isn't signed in goes through sign-in and back to the consent page", async () => {
  const response = await fetch(`${inject("appUrl")}/oauth/consent?authorization_id=abc123`, { redirect: "manual" });
  expect(response.status).toBe(307);
  expect(response.headers.get("location")).toBe("/login?next=%2Foauth%2Fconsent%3Fauthorization_id%3Dabc123");
});

test("the consent page can't be shown inside another site", async () => {
  const response = await fetch(`${inject("appUrl")}/oauth/consent`);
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
