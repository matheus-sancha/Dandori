import { z } from "zod";
import { isSameRepo, readRepo } from "@/github-address";
import type { Outcome, Person, TeamWork } from "@/model";
import { database } from "./database";
import { openRepo } from "./github";

/*
 * What a person's own team of agents is building, which Dandori reads from GitHub. Whoever takes an issue or a pull request
 * there is assigned to it and comments `Claimed by session …`, until they comment `Released by session …`. All of them work
 * as that person's GitHub account, so only what this account wrote counts: anyone can comment on a public repo.
 */

/** Long enough for all repos together, and shorter than the open screen waits. */
const patience = 10_000;

const user = z.object({ login: z.string() }).nullable();
const comment = z.object({ user, body: z.string().nullish(), created_at: z.string() });
const claimable = z.object({ number: z.number(), title: z.string(), pull_request: z.unknown().optional() });
const pullRequest = z.object({ number: z.number(), user, body: z.string().nullable() });
const commit = z.object({ commit: z.object({ committer: z.object({ date: z.string() }).nullable() }) });
type Comment = z.infer<typeof comment>;

/** The repos that this person's team builds in, in the order they were added. */
export async function listTeamRepos(person: Person): Promise<string[]> {
  const { rows } = await database().query<{ repos: string[] }>("select team_repos as repos from dandori.people where id = $1", [person.id]);
  return rows[0]?.repos ?? [];
}

export async function addTeamRepo(person: Person, text: string): Promise<Outcome<null>> {
  const repo = readRepo(text.trim());
  if (!repo) return { ok: false, reason: "Give the repo as owner/repo, or its address on GitHub." };
  const { rowCount } = await database().query(
    `update dandori.people set team_repos = team_repos || $2::text
     where id = $1 and not exists (select from unnest(team_repos) as listed where lower(listed) = lower($2))`,
    [person.id, repo],
  );
  if (rowCount === 1) return { ok: true, value: null };
  const listed = (await listTeamRepos(person)).find((other) => isSameRepo(other, repo)) ?? repo;
  return { ok: false, reason: `${listed} is already in the list.` };
}

export async function removeTeamRepo(person: Person, repo: string): Promise<Outcome<null>> {
  await database().query("update dandori.people set team_repos = array_remove(team_repos, $2) where id = $1", [person.id, repo]);
  return { ok: true, value: null };
}

/** What this person's team is building now in their repos. A repo that can't be read doesn't keep the others from showing. */
export async function readTeamWork(person: Person): Promise<TeamWork> {
  const signal = AbortSignal.timeout(patience);
  const read = await Promise.all(
    (await listTeamRepos(person)).map(async (repo) => {
      try {
        return { repo, items: await readClaims(repo, person.githubLogin, signal), isRead: true };
      } catch (error) {
        console.error(`Couldn't read from GitHub what is claimed in ${repo}:`, error);
        return { repo, items: [], isRead: false };
      }
    }),
  );
  return {
    items: read.flatMap(({ items }) => items ?? []).sort((a, b) => b.age - a.age),
    missing: read.filter(({ items }) => items === null).map(({ repo }) => repo),
    isIncomplete: read.some(({ isRead }) => !isRead),
  };
}

/** The open issues and pull requests in a repo that this account has claimed, or null when the repo can't be found. */
async function readClaims(repo: string, login: string, signal: AbortSignal): Promise<TeamWork["items"] | null> {
  const list = await openRepo(repo, signal);
  const read = async <T>(path: string, shape: z.ZodType<T>) => z.array(shape).parse((await list(path)) ?? []);
  const isOwn = ({ user }: Pick<Comment, "user">) => user?.login.toLowerCase() === login.toLowerCase();
  const readOwnComments = async (number: number) => (await read(`issues/${number}/comments`, comment)).filter(isOwn);

  const assigned = await list(`issues?state=open&assignee=${encodeURIComponent(login)}`);
  if (!assigned) return null;
  const claimed = await Promise.all(
    z.array(claimable).parse(assigned).map(async (item) => {
      const comments = await readOwnComments(item.number);
      return { ...item, comments, claimedAt: findClaim(comments) };
    }),
  );
  const open = claimed.filter(({ claimedAt }) => claimedAt !== null);
  // Only an issue has its pull request somewhere else.
  const pulls = open.some(({ pull_request }) => !pull_request) ? (await read("pulls?state=open", pullRequest)).filter(isOwn) : [];

  /**
   * Whether the reviewers have it. That is so from when its pull request is there, except while it is being changed: after a
   * verdict that sends it back, or after someone claimed the pull request itself.
   */
  const isInReview = async ({ number, pull_request, comments, claimedAt }: (typeof open)[number]) => {
    const pull = pull_request ? number : pulls.find(({ body }) => isAbout(body, number))?.number;
    if (!pull) return false;
    const verdict = (pull_request ? comments : await readOwnComments(pull)).findLast(({ body }) => body?.startsWith("Verdict: "));
    const isSentBack = verdict?.body?.startsWith("Verdict: back to Engineer");
    const isTakenAgain = pull_request && isAfter(claimedAt!, verdict?.created_at);
    if (!isSentBack && !isTakenAgain) return true;
    const changedFrom = isTakenAgain ? claimedAt! : verdict!.created_at;
    const commits = await read(`pulls/${pull}/commits`, commit);
    return commits.some(({ commit: { committer } }) => committer !== null && isAfter(committer.date, changedFrom));
  };
  return Promise.all(
    open.map(async (item) => ({
      repo,
      number: item.number,
      title: item.title,
      isInReview: await isInReview(item),
      age: Math.max(0, Math.floor((Date.now() - Date.parse(item.claimedAt!)) / 1000)),
    })),
  );
}

const isAfter = (moment: string, other = "1970-01-01") => Date.parse(moment) > Date.parse(other);

/** When the oldest claim was made that wasn't released since, or null when there is none. Later ones have to give way to it. */
function findClaim(comments: Comment[]): string | null {
  const claims = new Map<string, string>();
  for (const { body, created_at } of comments) {
    const [, verb, session] = body?.match(/^(Claimed|Released) by session (\S+)\s*(?:\n|$)/) ?? [];
    if (verb === "Released") claims.delete(session!);
    else if (session && !claims.has(session)) claims.set(session, created_at);
  }
  return claims.values().next().value ?? null;
}

/** Whether a pull request says that it closes this issue, or that it is the design for it. */
const isAbout = (body: string | null, number: number) =>
  new RegExp(String.raw`\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|design for):?\s+#${number}\b`, "i").test(body ?? "");
