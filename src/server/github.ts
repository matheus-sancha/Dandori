import { createHmac, sign, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { GitHubAddress } from "@/github-address";
import type { GitHubState } from "@/model";
import { githubApiUrl, githubApp, githubWebhookSecret } from "./config";

/*
 * What Dandori reads from GitHub. It only ever reads: a private repo as the Dandori GitHub App, where that is installed,
 * and a public one also without it. GitHub also sends Dandori a message when something changes where the app is installed.
 */

/** Long enough for GitHub on a slow day, and short enough for someone who waits. */
const patience = 5_000;

/** GitHub answers this for an issue and for a pull request, which has more. */
const item = z.object({
  title: z.string(),
  state: z.enum(["open", "closed"]),
  updated_at: z.string(),
  draft: z.boolean().optional(),
  pull_request: z.object({ merged_at: z.string().nullable() }).optional(),
});
const repository = z.object({ full_name: z.string() });
/** What GitHub sends, by the name of the event. It describes a pull request in another way here than when it is asked. */
const messages = {
  issues: z
    .object({ issue: item.extend({ number: z.number() }), repository })
    .transform(({ issue, repository }) => ({ repo: repository.full_name, number: issue.number, item: describe(issue) })),
  pull_request: z
    .object({ pull_request: item.extend({ number: z.number(), merged_at: z.string().nullable() }), repository })
    .transform(({ pull_request, repository }) => ({
      repo: repository.full_name,
      number: pull_request.number,
      item: describe({ ...pull_request, pull_request }),
    })),
};
const installation = z.object({ id: z.number() });
const accessToken = z.object({ token: z.string(), expires_at: z.string() });

/** How an issue or a pull request is on GitHub. */
export type GitHubItem = {
  title: string;
  state: GitHubState;
  isPullRequest: boolean;
  /** When it last changed, by GitHub's clock. */
  changedAt: string;
};

/**
 * The title and state that an issue or a pull request has on GitHub now. It is null when it isn't there, or is in a private
 * repo without the app: GitHub doesn't say which. When GitHub can't be asked, this throws.
 */
export async function readGitHubItem({ repo, number }: GitHubAddress): Promise<GitHubItem | null> {
  const signal = AbortSignal.timeout(patience);
  const answer = await ask(`/repos/${repo}/issues/${number}`, { token: await findToken(repo, signal), signal });
  return answer === null ? null : describe(item.parse(answer));
}

function describe({ title, state, updated_at: changedAt, draft, pull_request }: z.infer<typeof item>): GitHubItem {
  const isPullRequest = pull_request !== undefined;
  if (pull_request?.merged_at) return { title, state: "merged", isPullRequest, changedAt };
  return { title, state: state === "open" && draft ? "draft" : state, isPullRequest, changedAt };
}

/** Whether GitHub signed a message with the secret that only it and Dandori know. Without that setting nothing passes. */
export function isFromGitHub(message: string, signature: string | null): boolean {
  const secret = githubWebhookSecret();
  if (!secret || !signature) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(message).digest("hex")}`);
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The issue or pull request that a message from GitHub is about and how it is now, or null for a message about something else. */
export function readGitHubMessage(event: string | null, message: string): (GitHubAddress & { item: GitHubItem }) | null {
  if (event !== "issues" && event !== "pull_request") return null;
  return messages[event].parse(JSON.parse(message));
}

/** How many things GitHub puts on a page of a list, at most. */
const pageLength = 100;
/** How many pages of a list are read. Anyone can make a list on a public repo longer, and all of Dandori shares the questions. */
const mostPages = 10;

/**
 * How to read a repo. Both answer null for what isn't there, or is in a private repo without the app. When GitHub can't be
 * asked, they throw.
 */
type RepoReader = {
  /** Reads one thing, such as `issues/12`, or the repo itself without a path. */
  one: (path?: string) => Promise<unknown>;
  /** Reads a list, such as `issues?state=open`, from its first page to its last. It throws when that is too long. */
  list: (path: string) => Promise<unknown[] | null>;
};

export async function openRepo(repo: string, signal: AbortSignal): Promise<RepoReader> {
  const token = await findToken(repo, signal);
  const one = (path?: string) => ask(`/repos/${repo}${path ? `/${path}` : ""}`, { token, signal });
  const list = async (path: string) => {
    const found: unknown[] = [];
    for (let page = 1; page <= mostPages; page++) {
      const answer = await one(`${path}${path.includes("?") ? "&" : "?"}per_page=${pageLength}&page=${page}`);
      if (answer === null) return null;
      const items = z.array(z.unknown()).parse(answer);
      found.push(...items);
      if (items.length < pageLength) return found;
    }
    throw new Error(`The list ${path} in ${repo} is longer than ${mostPages} pages.`);
  };
  return { one, list };
}

/**
 * What to read a repo with: the app's token where it is installed. Elsewhere any other token of the app does for a public
 * repo, because GitHub answers few questions an hour without one. Without the app there is none.
 */
async function findToken(repo: string, signal: AbortSignal): Promise<string | null> {
  const app = githubApp();
  if (!app) return null;
  const asApp = { token: signIn(app), signal };
  const here = await ask(`/repos/${repo}/installation`, asApp);
  const [found] = here ? [installation.parse(here)] : z.array(installation).parse(await ask("/app/installations?per_page=1", asApp));
  return found ? getInstallationToken(found.id, asApp) : null;
}

/** The tokens that are still good, by the installation's id. */
const tokens = new Map<number, z.infer<typeof accessToken>>();

async function getInstallationToken(id: number, asApp: Omit<Question, "method">): Promise<string> {
  const known = tokens.get(id);
  // It is good for an hour, and has to last until the answer is there.
  if (known && Date.parse(known.expires_at) > Date.now() + 60_000) return known.token;
  const created = accessToken.parse(await ask(`/app/installations/${id}/access_tokens`, { ...asApp, method: "POST" }));
  tokens.set(id, created);
  return created.token;
}

/** Says that Dandori is the app, in the way that GitHub asks for: a token signed with the app's key, good for a few minutes. */
function signIn({ clientId, privateKey }: { clientId: string; privateKey: string }): string {
  const now = Math.floor(Date.now() / 1000);
  // A minute back, in case GitHub's clock is behind.
  const claims = { iss: clientId, iat: now - 60, exp: now + 300 };
  const content = [{ alg: "RS256", typ: "JWT" }, claims].map((part) => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".");
  return `${content}.${sign("sha256", Buffer.from(content), privateKey).toString("base64url")}`;
}

type Question = { token: string | null; signal: AbortSignal; method?: "GET" | "POST" };

/** Asks GitHub's API, and answers null for what isn't there. */
async function ask(path: string, { token, signal, method = "GET" }: Question): Promise<unknown> {
  const response = await fetch(`${githubApiUrl()}${path}`, {
    method,
    signal,
    cache: "no-store",
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "dandori",
      "X-GitHub-Api-Version": "2026-03-10",
      ...(token && { Authorization: `Bearer ${token}` }),
    },
  });
  // 410 is for an issue that was deleted.
  if (response.status === 404 || response.status === 410) return null;
  if (!response.ok) throw new Error(`GitHub answered ${response.status} to ${method} ${path}.`);
  return response.json();
}
