import { sign } from "node:crypto";
import { z } from "zod";
import type { GitHubAddress } from "@/github-address";
import type { GitHubState } from "@/model";
import { githubApiUrl, githubApp } from "./config";

/*
 * What Dandori reads from GitHub. It only ever reads: a private repo as the Dandori GitHub App, where that is installed,
 * and a public one also without it.
 */

/** Long enough for GitHub on a slow day, and short enough for someone who waits. */
const patience = 5_000;

/** GitHub answers this for an issue and for a pull request, which has more. */
const item = z.object({
  title: z.string(),
  state: z.enum(["open", "closed"]),
  draft: z.boolean().optional(),
  pull_request: z.object({ merged_at: z.string().nullable() }).optional(),
});
const installation = z.object({ id: z.number() });
const accessToken = z.object({ token: z.string(), expires_at: z.string() });

/**
 * The title and state that an issue or a pull request has on GitHub now. It is null when it isn't there, or is in a private
 * repo without the app: GitHub doesn't say which. When GitHub can't be asked, this throws.
 */
export async function readGitHubItem({ repo, number }: GitHubAddress): Promise<{ title: string; state: GitHubState } | null> {
  const signal = AbortSignal.timeout(patience);
  const answer = await ask(`/repos/${repo}/issues/${number}`, { token: await findToken(repo, signal), signal });
  if (answer === null) return null;
  const { title, state, draft, pull_request } = item.parse(answer);
  if (pull_request?.merged_at) return { title, state: "merged" };
  return { title, state: state === "open" && draft ? "draft" : state };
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
