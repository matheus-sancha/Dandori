import { isSameRepo } from "./github-address";
import { reviewAxes, type ReviewAxis } from "./model";

/*
 * The words that a team of agents writes on GitHub, where all of them work under one person's account: who takes an issue or
 * a pull request, what came of its review, and which issue a pull request is for.
 */

/** Reads the line that says that a session took an issue or a pull request, or lets it go. */
export function readClaim(text: string): { kind: "claim" | "release"; session: string } | null {
  const [, verb, session] = text.match(/^(Claimed|Released) by session (\S+)\s*(?:\n|$)/) ?? [];
  return session ? { kind: verb === "Claimed" ? "claim" : "release", session } : null;
}

export type Verdict = {
  result: "passed" | "sent back" | "not passed";
  /** What failed, in the order of the verdict. None when it doesn't say so in words that Dandori knows. */
  failed: ReviewAxis[];
};

const results = [
  [/^Verdict: ready\b/, "passed"],
  [/^Verdict: back\b/, "sent back"],
  [/^Verdict: not passed\b/, "not passed"],
] as const;

/** Reads what the reviewers decided together. */
export function readVerdict(text: string): Verdict | null {
  const [, result] = results.find(([words]) => words.test(text)) ?? [];
  if (!result) return null;
  // They stand on lines, in lists and in sentences, and sometimes the result is a link.
  const failed = [...text.matchAll(new RegExp(String.raw`\b(${reviewAxes.join("|")}): \[?fail`, "gi"))].map(([, name]) =>
    reviewAxes.find((axis) => axis.toLowerCase() === name!.toLowerCase())!,
  );
  return { result, failed: [...new Set(failed)] };
}

/** Whether it says that the design of an issue was handed over, after which comes its build. */
export const isDesignReady = (text: string) => /^Status: design ready\b/.test(text);

/** Whether a review is that of one axis, and not something that a person wrote. */
export const isAxisReview = (text: string) => text.startsWith("Axis: ");

/** The issues in its own repo that a pull request says it closes, or is the design for. */
export function listIssuesOf(text: string, repo: string): { number: number; isDesign: boolean }[] {
  const mentions = text.matchAll(/\b(close[sd]?|fix(?:e[sd])?|resolve[sd]?|design for):?\s+([\w.-]+\/[\w.-]+)?#([1-9]\d{0,8})\b/gi);
  return [...mentions]
    .filter(([, , otherRepo]) => !otherRepo || isSameRepo(otherRepo, repo))
    .map(([, verb, , number]) => ({ number: Number(number), isDesign: verb!.toLowerCase() === "design for" }));
}
