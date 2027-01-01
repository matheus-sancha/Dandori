import { z } from "zod";
import { isSameRepo } from "@/github-address";
import type { Person, WorkPath, WorkStep } from "@/model";
import { isAxisReview, listIssuesOf, readClaim, readVerdict } from "@/team-words";
import { listSteps, type WorkEvent } from "@/work-steps";
import { openRepo } from "./github";
import { readGitHubLinks } from "./github-links";
import { listTeamRepos } from "./team-work";

/*
 * The path of the work that a task is about: who of a person's own team had it, and how often the reviewers sent it back.
 * Dandori reads it from GitHub each time and keeps nothing. Everyone's questions share one limit there, so it reads the
 * rest of the work only when the team has claimed it, and looks for a claim only where there can be one.
 */

/** Long enough for all questions together, and shorter than the open task waits. */
const patience = 10_000;
/** How many links of a task are followed, and how many issues that their pull requests name. */
const most = 10;

const user = z.object({ login: z.string() }).nullish();
/** An issue or a pull request, as GitHub answers it by its number and in the timeline of an issue that it names. */
const item = z.object({
  number: z.number(),
  repository_url: z.string(),
  user,
  body: z.string().nullish(),
  state: z.enum(["open", "closed"]),
  draft: z.boolean().optional(),
  labels: z.array(z.object({ name: z.string() })),
  /** How many there are. */
  comments: z.number(),
  created_at: z.string(),
  updated_at: z.string(),
  closed_at: z.string().nullable(),
  pull_request: z.object({ merged_at: z.string().nullable() }).optional(),
});
/** One line of a timeline. What it has depends on its kind, and there are many kinds that don't matter here. */
const moment = z.object({
  event: z.string(),
  user,
  body: z.string().nullish(),
  created_at: z.string().nullish(),
  submitted_at: z.string().nullish(),
  committer: z.object({ date: z.string() }).nullish(),
  /** What named it. */
  source: z.object({ issue: item.nullish() }).nullish(),
});
type Item = z.infer<typeof item>;
type Moment = z.infer<typeof moment>;

/** An issue with its pull requests, or a pull request that belongs to no issue. */
type Work = {
  repo: string;
  issue: Item | null;
  /** Only those that the person's own account opened. */
  pulls: Item[];
  /** When it was last claimed, as far as that shows on what was read already. */
  claimedAt: number;
  readTimeline: (number: number) => Promise<Moment[]>;
};

/**
 * The path of the work that was claimed last, of all that a task links to in the repos where this person's team works. There is none
 * for someone who isn't a member of the task's project, and GitHub isn't asked for them. When GitHub can't be read, this throws.
 */
export async function readWorkPath(person: Person, taskId: string): Promise<WorkPath> {
  const [links, teamRepos] = await Promise.all([readGitHubLinks(person, taskId), listTeamRepos(person)]);
  const chosen = links.filter(({ repo }) => teamRepos.some((other) => isSameRepo(other.repo, repo))).slice(-most);
  const signal = AbortSignal.timeout(patience);
  const login = person.githubLogin.toLowerCase();
  const read = await Promise.all(
    [...Map.groupBy(chosen, ({ repo }) => repo.toLowerCase()).values()].map(async (links) => {
      const { repo } = links[0]!;
      return { repo, claimed: await findClaimed(repo, [...new Set(links.map(({ number }) => number))], login, signal) };
    }),
  );
  const work = await pickLastClaimed(read.flatMap(({ claimed }) => claimed ?? []), login);
  return {
    item: work && { repo: work.repo, number: (work.issue ?? work.pulls[0]!).number },
    steps: work ? await workOutSteps(work, login) : [],
    missing: read.filter(({ claimed }) => claimed === null).map(({ repo }) => repo),
  };
}

/** What these links of one repo are about, as far as the team has claimed it, or null when the repo can't be found. */
async function findClaimed(repo: string, numbers: number[], login: string, signal: AbortSignal): Promise<Work[] | null> {
  const { one, list } = await openRepo(repo, signal);
  const timelines = new Map<number, Promise<Moment[]>>();
  const readTimeline = (number: number) => {
    const known = timelines.get(number) ?? list(`issues/${number}/timeline`).then((found) => z.array(moment).parse(found ?? []));
    timelines.set(number, known);
    return known;
  };
  const readItems = async (numbers: number[]) => {
    // Whether it is claimed shows in the timeline, so that has to be read in any case.
    const found = await Promise.all(numbers.map(async (number) => (await Promise.all([one(`issues/${number}`), readTimeline(number)]))[0]));
    return found.filter((answer) => answer !== null).map((answer) => item.parse(answer));
  };

  const linked = await readItems(numbers);
  if (linked.length === 0 && (await one()) === null) return null;
  const linkedPulls = linked.filter((item) => item.pull_request && isBy(login, item));
  const named = new Set(linkedPulls.flatMap(({ body }) => listIssuesOf(body ?? "", repo).map(({ number }) => number)));
  const others = await readItems([...named].filter((number) => !numbers.includes(number)).slice(0, most));
  const issues = [...linked, ...others].filter(({ pull_request }) => !pull_request);

  const works = await Promise.all([
    ...issues.map(async (issue) => {
      const isItsPull = (pull: Item) => findMention(pull, issue, repo) !== undefined;
      const mentioned = (await readTimeline(issue.number))
        .flatMap(({ source }) => source?.issue ?? [])
        .filter((other) => other.pull_request && other.repository_url === issue.repository_url && isBy(login, other));
      const pulls = new Map([...mentioned, ...linkedPulls].filter(isItsPull).map((pull) => [pull.number, pull]));
      const claimedAt =
        (await findLastClaim([issue, ...linkedPulls.filter(isItsPull)], readTimeline, login)) ??
        // Its own pull request can be claimed without it. A claim is a comment, so one without any needs no question.
        (await findLastClaim([...pulls.values()].filter(({ comments }) => comments > 0), readTimeline, login));
      return { repo, issue, pulls: [...pulls.values()], claimedAt, readTimeline };
    }),
    ...linkedPulls
      .filter((pull) => !issues.some((issue) => findMention(pull, issue, repo)))
      .map(async (pull) => ({ repo, issue: null, pulls: [pull], claimedAt: await findLastClaim([pull], readTimeline, login), readTimeline })),
  ]);
  return works.filter((work): work is Work => work.claimedAt !== null);
}

async function pickLastClaimed(works: Work[], login: string): Promise<Work | null> {
  if (works.length < 2) return works[0] ?? null;
  const latest = Math.max(...works.map(({ claimedAt }) => claimedAt));
  const compared = await Promise.all(
    works.map(async (work) => {
      // The claim of a pull request that isn't linked itself. One that didn't change since can't have a later one.
      const changed = work.pulls.filter(({ updated_at }) => Date.parse(updated_at) > latest);
      return { work, at: Math.max(work.claimedAt, (await findLastClaim(changed, work.readTimeline, login)) ?? 0) };
    }),
  );
  return compared.reduce((last, other) => (other.at > last.at ? other : last)).work;
}

async function findLastClaim(items: Item[], readTimeline: Work["readTimeline"], login: string): Promise<number | null> {
  const timelines = await Promise.all(items.map(({ number }) => readTimeline(number)));
  const claims = timelines.flatMap((timeline) => listEvents(timeline, login)).filter(({ kind }) => kind === "claim");
  return claims.length > 0 ? Math.max(...claims.map(({ at }) => at)) : null;
}

async function workOutSteps({ repo, issue, pulls, readTimeline }: Work, login: string): Promise<WorkStep[]> {
  const describe = async ({ number, labels }: Item) => ({
    labels: labels.map(({ name }) => name),
    events: listEvents(await readTimeline(number), login),
  });
  const steps = listSteps(
    issue && { ...(await describe(issue)), isOpen: issue.state === "open" },
    await Promise.all(
      pulls.map(async (pull) => ({
        ...(await describe(pull)),
        number: pull.number,
        openedAt: Date.parse(pull.created_at),
        isDraft: pull.draft ?? false,
        over: pull.closed_at ? { at: Date.parse(pull.closed_at), isMerged: Boolean(pull.pull_request?.merged_at) } : null,
        isForDesign: issue !== null && findMention(pull, issue, repo)!.isDesign,
      })),
    ),
  );
  const now = Date.now();
  return steps.map(({ at, ...step }) => ({ ...step, age: Math.max(0, Math.floor((now - at) / 1000)) }));
}

/** How a pull request names an issue, when it says that it closes it or is the design for it. */
const findMention = ({ body }: Item, { number }: Item, repo: string) => {
  const mentions = listIssuesOf(body ?? "", repo).filter((mention) => mention.number === number);
  return mentions.find(({ isDesign }) => isDesign) ?? mentions[0];
};

const isBy = (login: string, { user }: Pick<Moment, "user">) => user?.login.toLowerCase() === login;

/**
 * What matters of a timeline, first one first. Anyone can write on a public repo, so only what the person's own account wrote
 * counts. A commit and a change to ready or draft count whoever made them, because they are on the person's own pull request.
 */
function listEvents(timeline: Moment[], login: string): WorkEvent[] {
  return timeline
    .flatMap((moment): WorkEvent[] => {
      const at = Date.parse(moment.submitted_at ?? moment.created_at ?? moment.committer?.date ?? "");
      if (Number.isNaN(at)) return [];
      if (moment.event === "committed") return [{ at, kind: "commit" }];
      if (moment.event === "ready_for_review") return [{ at, kind: "ready" }];
      if (moment.event === "convert_to_draft") return [{ at, kind: "draft" }];
      if (!isBy(login, moment)) return [];
      const text = moment.body ?? "";
      if (moment.event === "reviewed") return isAxisReview(text) ? [{ at, kind: "axis review" }] : [];
      if (moment.event !== "commented") return [];
      const claim = readClaim(text);
      const verdict = readVerdict(text);
      return claim ? [{ at, ...claim }] : verdict ? [{ at, kind: "verdict", ...verdict }] : [];
    })
    .toSorted((a, b) => a.at - b.at);
}
