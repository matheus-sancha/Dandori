import { z } from "zod";
import { isSameRepo, readRepo } from "@/github-address";
import type { Outcome, Person, TeamRepo, TeamWork } from "@/model";
import { isDesignReady, listIssuesOf, readClaim, readVerdict } from "@/team-words";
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
const claimable = z.object({
  number: z.number(),
  title: z.string(),
  labels: z.array(z.object({ name: z.string() })),
  /** How many there are. */
  comments: z.number(),
  updated_at: z.string(),
  pull_request: z.unknown().optional(),
});
const pullRequest = z.object({
  number: z.number(),
  title: z.string(),
  user,
  body: z.string().nullable(),
  draft: z.boolean().optional(),
  updated_at: z.string(),
});
const commit = z.object({ commit: z.object({ committer: z.object({ date: z.string() }).nullable() }) });
type Comment = z.infer<typeof comment>;
type Claimable = z.infer<typeof claimable>;

/**
 * The repos that this person's team works in. For someone with agents those are the repos that their projects list, and those
 * that the tasks there link to. The ones that they added in their own Settings come with them. A repo is for the project that
 * lists it, or else for the one with the most links to it.
 */
export async function listTeamRepos(person: Person): Promise<TeamRepo[]> {
  const { rows } = await database().query<TeamRepo>(
    `with own as (
       select projects.* from dandori.projects
       join dandori.memberships on memberships.project_id = projects.id and memberships.person_id = $1
       where exists (select from dandori.people where owner_id = $1)
     ), found as (
       select repo, own.id, own.name, 1 as place, 0 as links from own, unnest(own.repos) as repo
       union all
       select min(repo), own.id, own.name, 2, count(*) from own
       join dandori.tasks on tasks.project_id = own.id
       join dandori.github_links on github_links.task_id = tasks.id
       group by own.id, own.name, lower(repo)
       union all
       select repo, null, null, 3, 0 from dandori.people, unnest(team_repos) as repo where people.id = $1
     )
     select distinct on (lower(repo)) repo, case when id is not null then jsonb_build_object('id', id, 'name', name) end as project
     from found order by lower(repo), place, links desc, name, id`,
    [person.id],
  );
  return rows;
}

/** The repos that this person added in their own Settings, in the order they were added. */
export async function listAddedRepos(person: Person): Promise<string[]> {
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
  const listed = (await listAddedRepos(person)).find((other) => isSameRepo(other, repo)) ?? repo;
  return { ok: false, reason: `${listed} is already in the list.` };
}

export async function removeTeamRepo(person: Person, repo: string): Promise<Outcome<null>> {
  await database().query("update dandori.people set team_repos = array_remove(team_repos, $2) where id = $1", [person.id, repo]);
  return { ok: true, value: null };
}

/** What this person's team does now in their repos. A repo that can't be read doesn't keep the others from showing. */
export async function readTeamWork(person: Person): Promise<TeamWork> {
  const signal = AbortSignal.timeout(patience);
  const read = await Promise.all(
    (await listTeamRepos(person)).map(async ({ repo, project }) => {
      try {
        return { repo, project, ...((await readRepoWork(repo, person.githubLogin, signal)) ?? { ...nothing, isMissing: true }) };
      } catch (error) {
        console.error(`Couldn't read from GitHub what is claimed in ${repo}:`, error);
        return { repo, project, ...nothing, isIncomplete: true };
      }
    }),
  );
  return {
    items: read.flatMap(({ items, project }) => items.map((item) => ({ ...item, project }))).sort((a, b) => b.age - a.age),
    waiting: read.flatMap(({ waiting, project }) => waiting.map((item) => ({ ...item, project }))).sort((a, b) => b.age - a.age),
    missing: read.filter(({ isMissing }) => isMissing).map(({ repo }) => repo),
    isIncomplete: read.some(({ isIncomplete }) => isIncomplete),
  };
}

type RepoWork = {
  items: Omit<TeamWork["items"][number], "project">[];
  waiting: Omit<TeamWork["waiting"][number], "project">[];
  isIncomplete: boolean;
  isMissing: boolean;
};
const nothing: RepoWork = { items: [], waiting: [], isIncomplete: false, isMissing: false };

/**
 * The open issues and pull requests in a repo that this account has claimed, and those that wait for the person, or null when
 * the repo can't be found. One that can't be read, such as with more comments than Dandori reads, doesn't keep the others
 * from showing.
 */
async function readRepoWork(repo: string, login: string, signal: AbortSignal): Promise<RepoWork | null> {
  const { list } = await openRepo(repo, signal);
  const read = async <T>(path: string, shape: z.ZodType<T>) => z.array(shape).parse((await list(path)) ?? []);
  const isOwn = ({ user }: Pick<Comment, "user">) => user?.login.toLowerCase() === login.toLowerCase();
  const readOwnComments = async ({ number, updated_at }: Changing) =>
    (await keepWhileUnchanged(`${repo}#${number}`, updated_at, () => read(`issues/${number}/comments`, comment))).filter(isOwn);

  const [assigned, allPulls] = await Promise.all([list(`issues?state=open&assignee=${encodeURIComponent(login)}`), read("pulls?state=open", pullRequest)]);
  if (!assigned) return null;
  const pulls = allPulls.filter(isOwn);
  let isIncomplete = false;
  /** Each of them that is read, and that there is something to say about. */
  const readEach = async <T extends { number: number }, R>(items: T[], readOne: (item: T) => Promise<R | null>): Promise<R[]> => {
    const found = await Promise.all(
      items.map(async (item) => {
        try {
          return await readOne(item);
        } catch (error) {
          console.error(`Couldn't read from GitHub who has ${repo}#${item.number}:`, error);
          isIncomplete = true;
          return null;
        }
      }),
    );
    return found.filter((item) => item !== null);
  };
  const findVerdict = (comments: Comment[]) => comments.findLast(({ body }) => readVerdict(body ?? ""));
  const isSentBack = ({ body }: Comment) => readVerdict(body ?? "")?.result === "sent back";

  /** Only an issue has its pull request somewhere else. */
  const findPull = (item: Claimable) =>
    item.pull_request
      ? { ...item, isDesign: false }
      : pulls
          .flatMap((pull) => listIssuesOf(pull.body ?? "", repo).filter(({ number }) => number === item.number).map(({ isDesign }) => ({ ...pull, isDesign })))
          .at(0);

  /**
   * At which step it is. The reviewers have it from when its pull request is there, except while it is being changed: after a
   * verdict that sends it back, or after someone claimed the pull request itself.
   */
  const findStep = async (item: Claimable, ownComments: Comment[], claimedAt: string) => {
    const pull = findPull(item);
    const labels = item.labels.map(({ name }) => name);
    const isDesign: boolean = labels.includes("design") || (pull?.isDesign ?? (labels.includes("design-first") && !ownComments.some(({ body }) => isDesignReady(body ?? ""))));
    const work = { step: isDesign ? ("Design" as const) : ("Build" as const), isDesign, round: 0, pull: pull?.number ?? null };
    if (!pull) return work;
    const comments = item.pull_request ? ownComments : await readOwnComments(pull);
    const verdict = findVerdict(comments);
    const round = comments.filter(isSentBack).length;
    const isTakenAgain = item.pull_request && isAfter(claimedAt, verdict?.created_at);
    if (!isTakenAgain && !(verdict && isSentBack(verdict))) return { ...work, step: "Review" as const, round: round + 1 };
    const changedFrom = isTakenAgain ? claimedAt : verdict!.created_at;
    const commits = await read(`pulls/${pull.number}/commits`, commit);
    const isChanged = commits.some(({ commit: { committer } }) => committer !== null && isAfter(committer.date, changedFrom));
    return isChanged ? { ...work, step: "Review" as const, round: round + 1 } : { ...work, round };
  };

  const items = await readEach(z.array(claimable).parse(assigned), async (item) => {
    if (item.comments === 0) return null;
    const comments = await readOwnComments(item);
    const claimedAt = findClaim(comments);
    if (claimedAt === null) return null;
    return { repo, number: item.number, title: item.title, ...(await findStep(item, comments, claimedAt)), age: countSeconds(claimedAt) };
  });
  const isClaimed = (pull: number) => items.some((item) => item.number === pull || item.pull === pull);
  const waiting = await readEach(
    pulls.filter(({ number, draft }) => !draft && !isClaimed(number)),
    async (pull) => {
      const comments = await readOwnComments(pull);
      const verdict = findVerdict(comments);
      if (!verdict || isSentBack(verdict) || findClaim(comments) !== null) return null;
      return { repo, number: pull.number, title: pull.title, age: countSeconds(verdict.created_at) };
    },
  );
  return { items, waiting, isIncomplete, isMissing: false };
}

const countSeconds = (since: string) => Math.max(0, Math.floor((Date.now() - Date.parse(since)) / 1000));

type Changing = { number: number; updated_at: string };
/**
 * The comments that were read before, by where they are. An open office asks every minute, GitHub answers a limited number of
 * questions an hour, and most pull requests don't change in between. Only who may read the repo's lists gets this far.
 */
const known = new Map<string, { updatedAt: string; comments: Comment[] }>();
const mostKnown = 500;

async function keepWhileUnchanged(name: string, updatedAt: string, read: () => Promise<Comment[]>): Promise<Comment[]> {
  const before = known.get(name);
  if (before?.updatedAt === updatedAt) return before.comments;
  const comments = await read();
  known.delete(name);
  // Something else can still happen to it within the same second, which its time then doesn't show.
  if (Date.now() - Date.parse(updatedAt) > 10_000) known.set(name, { updatedAt, comments });
  if (known.size > mostKnown) known.delete(known.keys().next().value!);
  return comments;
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
