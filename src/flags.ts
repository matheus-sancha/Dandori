import { isInPlan, isMilestone, type ActivitySummary, type Subtask, type Task } from "@/model";
import { countDays, findMissedDay, type TaskDates } from "@/schedule";
import { formatDay } from "@/ui/day";

/** Something about a task that needs attention. */
export type Flag = { name: "Blocked" | "Needs reviewer" | "Quiet" | "Late" | "Unplaced"; label: string };

type FlaggedTask = Pick<Task, "status" | "duration" | "deadline" | "sprint" | "repeat"> &
  Pick<ActivitySummary, "blockedBy" | "lastDay"> & {
    needsReviewer: boolean;
    /** Whether a link leads into it or out of it. */
    isLinked: boolean;
    /** A Cancelled task has none. */
    dates?: TaskDates;
  };

/** A task's flags, most pressing first. Where only one fits, it is the first. */
export function listFlags(task: FlaggedTask, quietDays: number, today: string): Flag[] {
  const { status, deadline, sprint, repeat, blockedBy, lastDay, needsReviewer, isLinked, dates } = task;
  const flags: Flag[] = [];
  if (blockedBy !== null) flags.push({ name: "Blocked", label: "Blocked" });
  const isOver = status === "Completed" || status === "Cancelled";
  if (needsReviewer && !isOver) flags.push({ name: "Needs reviewer", label: "Needs reviewer" });
  const isRunning = status === "On Going" || status === "In Review" || status === "Paused";
  const silence = countDays(lastDay, today);
  if (isRunning && silence >= quietDays) flags.push({ name: "Quiet", label: silence === 1 ? "Quiet for 1 day" : `Quiet for ${silence} days` });
  const missedDay = dates && status !== "Completed" ? findMissedDay(dates, [deadline, sprint?.end ?? null]) : null;
  if (missedDay) flags.push({ name: "Late", label: `Late, ${missedDay === deadline ? "deadline" : "sprint ends"} ${formatDay(missedDay)}` });
  // Other tasks are planned again each day that they are late, but a repeat stays due on the same day.
  if (repeat && dates && !isOver && today > dates.finish) flags.push({ name: "Late", label: `Late, due ${formatDay(dates.finish)}` });
  // A milestone waits for tasks to lead to it, but it isn't work that someone forgot to plan.
  if (!isLinked && status !== "Cancelled" && !isMilestone(task) && isInPlan(task)) flags.push({ name: "Unplaced", label: "Unplaced" });
  return flags;
}

/** The most pressing reason why a task needs someone to look at it. */
export type Attention = { name: Exclude<Flag["name"], "Unplaced"> | "In Review"; label: string };

/** Most pressing first. A review that waits says more than that nothing happened since. */
const attentionOrder = ["Blocked", "Needs reviewer", "In Review", "Quiet", "Late"] as const satisfies Attention["name"][];

export const compareAttention = (a: Attention, b: Attention) => attentionOrder.indexOf(a.name) - attentionOrder.indexOf(b.name);

/** Why a task needs attention, given its flags, or null when it doesn't. Being Unplaced is no reason. */
export function findAttention({ status }: Pick<Task, "status">, flags: Flag[], inReviewSince: string | null, today: string): Attention | null {
  const reasons = flags.flatMap(({ name, label }): Attention[] => (name === "Unplaced" ? [] : [{ name, label }]));
  if (status === "In Review") reasons.push({ name: "In Review", label: describeWait(inReviewSince, today) });
  return reasons.sort(compareAttention)[0] ?? null;
}

/** Says how long a task has been waiting for its review. */
export function describeWait(since: string | null, today: string): string {
  const days = since ? countDays(since, today) : 0;
  if (days === 0) return "In review since today";
  return days === 1 ? "In review for 1 day" : `In review for ${days} days`;
}

/** Whether a subtask is due on a day when nobody is planned to work on its task. A Cancelled task has no dates. */
export const isDueOutside = ({ dueDate }: Pick<Subtask, "dueDate">, dates: TaskDates | undefined): boolean =>
  dueDate !== null && dates !== undefined && (dueDate < dates.start || dueDate > dates.finish);

/** For what is said about a late task beside its flags, such as its date in red. */
export const findLate = (flags: Flag[]): Flag | undefined => flags.find(({ name }) => name === "Late");
