import { z } from "zod";
import { isSameRepo, readRepo } from "@/github-address";
import type { Outcome, Person, TeamWork } from "@/model";
import { listIssuesOf, readClaim, readVerdict } from "@/team-words";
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
        const claims = await readClaims(repo, person.githubLogin, signal);
        return { repo, items: claims, isRead: claims?.every((item) => item !== "unread") ?? true };
      } catch (error) {
        console.error(`Couldn't read from GitHub what is claimed in ${repo}:`, error);
        return { repo, items: [], isRead: false };
      }
    }),
  );
  return {
    items: read.flatMap(({ items }) => items ?? []).filter((item) => item !== "unread").sort((a, b) => b.age - a.age),
    missing: read.filter(({ items }) => items === null).map(({ repo }) => repo),
    isIncomplete: read.some(({ isRead }) => !isRead),
  };
}

/**
 * The open issues and pull requests in a repo that this account has claimed, or null when the repo can't be found. One that
 * can't be read, such as with more comments than Dandori reads, doesn't keep the others from showing.
 */
async function readClaims(repo: string, login: string, signal: AbortSignal): Promise<(TeamWork["items"][number] | "unread")[] | null> {
  const { list } = await openRepo(repo, signal);
  const read = async <T>(path: string, shape: z.ZodType<T>) => z.array(shape).parse((await list(path)) ?? []);
  const isOwn = ({ user }: Pick<Comment, "user">) => user?.login.toLowerCase() === login.toLowerCase();
  const readOwnComments = async (number: number) => (await read(`issues/${number}/comments`, comment)).filter(isOwn);
  let pulls: Promise<z.infer<typeof pullRequest>[]> | undefined;
  /** Only an issue has its pull request somewhere else. */
  const findPull = async (issue: number) => {
    pulls ??= read("pulls?state=open", pullRequest);
    return (await pulls).filter(isOwn).find(({ body }) => listIssuesOf(body ?? "", repo).some(({ number }) => number === issue))?.number;
  };

  /**
   * Whether the reviewers have it. That is so from when its pull request is there, except while it is being changed: after a
   * verdict that sends it back, or after someone claimed the pull request itself.
   */
  const isInReview = async ({ number, pull_request }: z.infer<typeof claimable>, comments: Comment[], claimedAt: string) => {
    const pull = pull_request ? number : await findPull(number);
    if (!pull) return false;
    const verdict = (pull_request ? comments : await readOwnComments(pull)).findLast(({ body }) => readVerdict(body ?? ""));
    const isSentBack = verdict && readVerdict(verdict.body!)!.result === "sent back";
    const isTakenAgain = pull_request && isAfter(claimedAt, verdict?.created_at);
    if (!isSentBack && !isTakenAgain) return true;
    const changedFrom = isTakenAgain ? claimedAt : verdict!.created_at;
    const commits = await read(`pulls/${pull}/commits`, commit);
    return commits.some(({ commit: { committer } }) => committer !== null && isAfter(committer.date, changedFrom));
  };

  const assigned = await list(`issues?state=open&assignee=${encodeURIComponent(login)}`);
  if (!assigned) return null;
  const items = await Promise.all(
    z.array(claimable).parse(assigned).map(async (item) => {
      try {
        const comments = await readOwnComments(item.number);
        const claimedAt = findClaim(comments);
        if (claimedAt === null) return null;
        const age = Math.max(0, Math.floor((Date.now() - Date.parse(claimedAt)) / 1000));
        return { repo, number: item.number, title: item.title, isInReview: await isInReview(item, comments, claimedAt), age };
      } catch (error) {
        console.error(`Couldn't read from GitHub who has ${repo}#${item.number}:`, error);
        return "unread";
      }
    }),
  );
  return items.filter((item) => item !== null);
}

const isAfter = (moment: string, other = "1970-01-01") => Date.parse(moment) > Date.parse(other);

/** When the oldest claim was made that wasn't released since, or null when there is none. Later ones have to give way to it. */
function findClaim(comments: Comment[]): string | null {
  const claims = new Map<string, string>();
  for (const { body, created_at } of comments) {
    const { kind, session } = readClaim(body ?? "") ?? {};
    if (kind === "release") claims.delete(session!);
    else if (session && !claims.has(session)) claims.set(session, created_at);
  }
  return claims.values().next().value ?? null;
}
