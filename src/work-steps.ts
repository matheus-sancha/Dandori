import type { WorkStep } from "./model";
import type { Verdict } from "./team-words";

/*
 * Works out the path of a piece of work from what happened to its issue and its pull requests on GitHub: who had it, how
 * often the reviewers sent it back, and whose turn it is now. It asks GitHub nothing itself. Moments are in milliseconds.
 */

/** Something that happened to an issue or a pull request. `ready` and `draft` are what a pull request became. */
export type WorkEvent = { at: number } & (
  | { kind: "claim" | "release"; session: string }
  | ({ kind: "verdict" } & Verdict)
  | { kind: "axis review" | "commit" | "ready" | "draft" }
);

type Item = {
  labels: string[];
  /** First one first. */
  events: WorkEvent[];
};

export type WorkIssue = Item & { isOpen: boolean };

export type WorkPull = Item & {
  number: number;
  openedAt: number;
  isDraft: boolean;
  /** When it was merged or closed, or null while it is open. */
  over: { at: number; isMerged: boolean } | null;
  /** Whether it says that it is the design for the issue, and not that it closes it. */
  isForDesign: boolean;
};

export type Step = Omit<WorkStep, "age"> & { at: number };

const begin = (name: Step["name"], at: number, more: Partial<Step> = {}): Step => ({
  name, at, isCurrent: false, outcome: null, failed: [], pull: null, ...more,
});

/** The steps of an issue with its pull requests, or of a pull request that belongs to no issue. */
export function listSteps(issue: WorkIssue | null, pulls: WorkPull[]): Step[] {
  const steps: Step[] = [];
  const claims = (issue?.events ?? []).filter(({ kind }) => kind === "claim").map(({ at }) => at);
  const isIssueHeld = isHeld(issue?.events ?? []);
  /** A claim of the issue after this is for the work after the last pull request. */
  let handedOverAt = -Infinity;
  let isDesigned = false;
  const nameWork = (pull: WorkPull | null) => {
    const labels = (issue ?? pull)?.labels ?? [];
    const isDesign = labels.includes("design") || pull?.isForDesign || (issue && labels.includes("design-first") && !isDesigned);
    return isDesign ? "Design" : "Build";
  };

  const followed = choosePulls(pulls, issue?.isOpen ?? true);
  for (const pull of followed) {
    const claimedAt = claims.find((at) => at > handedOverAt && at <= pull.openedAt);
    const path = followPull(pull, begin(nameWork(pull), claimedAt ?? pull.openedAt), isIssueHeld);
    steps.push(...path.steps);
    handedOverAt = path.handedOverAt;
    isDesigned ||= pull.isForDesign && pull.over?.isMerged === true;
  }

  const last = followed.at(-1);
  if (!issue || (last && !last.over)) return steps;
  const claimedAt = claims.find((at) => at > handedOverAt);
  const name = nameWork(null);
  if (!issue.isOpen) {
    // The pull request that closed it was its last step.
    const isFinished = last?.over?.isMerged && !last.isForDesign;
    return claimedAt === undefined || isFinished ? steps : [...steps, begin(name, claimedAt, { outcome: "closed" })];
  }
  if (claimedAt !== undefined) return [...steps, begin(name, claimedAt, { isCurrent: true, outcome: isIssueHeld ? null : "unclaimed" })];
  const endedAt = Math.max(...followed.map(endOf));
  return last ? [...steps, begin(name, endedAt, { isCurrent: true, outcome: "not started" })] : steps;
}

/**
 * The pull requests to follow one after another, in the order in which they were opened. What comes after one that is still
 * open waits until that is merged or closed, such as a build that began before the design was merged.
 */
function choosePulls(pulls: WorkPull[], isIssueOpen: boolean): WorkPull[] {
  // One that is still open after another one finished the issue was left behind.
  const finishedAt = Math.max(...pulls.filter(({ over, isForDesign }) => !isIssueOpen && over?.isMerged && !isForDesign).map(endOf));
  const inOrder = pulls
    .filter((pull) => pull.over || pull.openedAt > finishedAt)
    .filter((pull, _, all) => !all.some((other) => takesPlaceOf(other, pull)))
    .toSorted((a, b) => a.openedAt - b.openedAt);
  const open = inOrder.findIndex(({ over }) => !over);
  return open < 0 ? inOrder : inOrder.slice(0, open + 1);
}

/**
 * Whether two pull requests were for the same work at the same time, and this one is the one that counts. One that was merged
 * always counts. One that is open gives way to a later one, and one that was closed to any that went on after it.
 */
function takesPlaceOf(other: WorkPull, pull: WorkPull): boolean {
  if (other === pull || pull.over?.isMerged || other.isForDesign !== pull.isForDesign) return false;
  if (other.openedAt >= endOf(pull) || pull.openedAt >= endOf(other)) return false;
  const isLater = other.openedAt > pull.openedAt;
  if (!pull.over) return isLater && (!other.over || other.over.isMerged);
  return other.over?.isMerged || endOf(other) > endOf(pull) || (endOf(other) === endOf(pull) && isLater);
}

const endOf = ({ over }: WorkPull) => over?.at ?? Infinity;

/** The steps of one pull request, after the work that led to it, and when that was first handed over. */
function followPull(pull: WorkPull, work: Step, isIssueHeld: boolean): { steps: Step[]; handedOverAt: number } {
  const steps = [work];
  const sessions = new Set<string>();
  const findLast = () => steps.at(-1)!;
  /** Whether it waits for the person, which is then the last step. */
  let isYourCall = false;
  let handedOverAt: number | null = null;
  let isReady = wasReady(pull);
  /** Since when the reviewers have it, or null when they gave their verdict and there is nothing new. */
  let inReviewSince: number | null = pull.openedAt;
  /** Whether a commit gives the reviewers something new. After a review that passed, the team adds a last line of its own. */
  let isBeingChanged = false;
  let isPassed = true;

  const callWhenReady = (at: number) => {
    if (isYourCall || !isReady || sessions.size > 0) return;
    steps.push(begin("Your call", at, { pull: pull.number }));
    isYourCall = true;
    handedOverAt ??= at;
  };
  const takeBackCall = () => {
    if (isYourCall) steps.pop();
    isYourCall = false;
  };

  callWhenReady(pull.openedAt);
  for (const event of pull.events) {
    if (pull.over && event.at > pull.over.at) break;
    switch (event.kind) {
      case "claim":
        sessions.add(event.session);
        if (!isYourCall) break;
        findLast().outcome = "sent back";
        steps.push(begin(work.name, event.at));
        isYourCall = false;
        inReviewSince = null;
        isBeingChanged = true;
        break;
      case "release":
        sessions.delete(event.session);
        break;
      case "ready":
        isReady = true;
        break;
      case "draft":
        isReady = false;
        takeBackCall();
        break;
      case "verdict":
        // A review that ends while it is already the person's turn comes before that, which then begins again.
        takeBackCall();
        steps.push(begin("Review", inReviewSince ?? event.at, { outcome: event.result, failed: event.failed }));
        inReviewSince = null;
        isPassed = event.result === "passed";
        isBeingChanged = event.result === "sent back";
        if (isBeingChanged) steps.push(begin(work.name, event.at));
        break;
      case "axis review":
        inReviewSince ??= event.at;
        break;
      case "commit":
        if (isBeingChanged) inReviewSince ??= event.at;
        break;
    }
    callWhenReady(event.at);
  }

  if (pull.over) {
    if (!isYourCall) steps.push(begin("Your call", pull.over.at, { pull: pull.number }));
    findLast().outcome = pull.over.isMerged ? "merged" : "closed without merging";
  } else {
    if (!isYourCall && inReviewSince !== null) steps.push(begin("Review", inReviewSince));
    const now = findLast();
    now.isCurrent = true;
    if (isYourCall && !isPassed) now.outcome = "not passed";
    if (now.name === work.name && !isIssueHeld && sessions.size === 0) now.outcome = "unclaimed";
  }
  for (const step of steps) if (!step.isCurrent) step.outcome ??= "done";
  return { steps, handedOverAt: handedOverAt ?? pull.over?.at ?? pull.openedAt };
}

/** Whether a pull request was ready for the person from when it was opened. The first change says what it was before. */
function wasReady({ events, isDraft }: WorkPull): boolean {
  const change = events.find(({ kind }) => kind === "ready" || kind === "draft");
  return change ? change.kind === "draft" : !isDraft;
}

/** Whether a session has claimed an item and not released it since. */
function isHeld(events: WorkEvent[]): boolean {
  const sessions = new Set<string>();
  for (const event of events) {
    if (event.kind === "claim") sessions.add(event.session);
    if (event.kind === "release") sessions.delete(event.session);
  }
  return sessions.size > 0;
}
