import { isMilestone, type BaselineTask, type Dependency, type Project, type Task } from "@/model";

/** What decides a task's dates, apart from its links. */
export type ScheduledTask = Pick<
  Task,
  "id" | "status" | "duration" | "earliestStart" | "actualStart" | "actualFinish" | "pauses"
>;

/** A task's first and last day, which are the same for a milestone. What really happened replaces what was planned. */
export type TaskDates = { start: string; finish: string };

/**
 * Works out the dates of a project's tasks, by the task's id. Nobody types them, and a slip moves everything after it.
 * A Cancelled task has none, and nothing waits for it. The links have no loops, because the command that adds one
 * refuses that.
 */
export function scheduleTasks(
  { startDate }: Pick<Project, "startDate">,
  tasks: ScheduledTask[],
  dependencies: Dependency[],
  today: string,
): Map<string, TaskDates> {
  const scheduled = new Map(tasks.filter(({ status }) => status !== "Cancelled").map((task) => [task.id, task]));
  const linksInto = Map.groupBy(dependencies, ({ successor }) => successor);
  const dates = new Map<string, TaskDates>();

  function findDates(task: ScheduledTask): TaskDates {
    const known = dates.get(task.id);
    if (known) return known;
    const found = findActualDates(task, today) ?? planDates(task);
    dates.set(task.id, found);
    return found;
  }

  function planDates(planned: ScheduledTask): TaskDates {
    const { id, duration, earliestStart } = planned;
    const required = (linksInto.get(id) ?? []).flatMap((link) => {
      const task = scheduled.get(link.predecessor);
      return task ? [requireStart(link, findDates(task), planned)] : [];
    });
    const start = latest(startDate, today, ...(earliestStart ? [earliestStart] : []), ...required);
    return { start, finish: isMilestone(planned) ? start : addDays(start, duration - 1) };
  }

  scheduled.forEach(findDates);
  return dates;
}

/**
 * The first day a link lets its successor start, given the dates of the task it waits on. A task starts the day after
 * that one finishes, and a milestone falls on the day itself, because it stands for what is finished by then.
 */
function requireStart({ type, delay }: Dependency, { start, finish }: TaskDates, successor: ScheduledTask): string {
  if (isMilestone(successor)) return addDays(finish, delay);
  return type === "Finish to Start" ? addDays(finish, 1 + delay) : addDays(start, delay);
}

/** The earliest of the days a task has to be finished by, when it finishes after that, or null when it is on time. */
export function findMissedDay({ finish }: TaskDates, limits: (string | null)[]): string | null {
  const [first] = limits.filter((limit) => limit !== null).sort();
  return first !== undefined && finish > first ? first : null;
}

/** Whether a task's start is a fact. One that was moved back to Not Started keeps the day, but its work is ahead again. */
export const hasStarted = <T extends Pick<Task, "status" | "actualStart">>(task: T): task is T & { actualStart: string } =>
  task.actualStart !== null && task.status !== "Not Started";

/** The dates of a task that has started, or null when it hasn't. */
function findActualDates(task: ScheduledTask, today: string): TaskDates | null {
  const { duration, actualStart, actualFinish, pauses } = task;
  // One that was completed without being On Going first started on the day it finished, as far as anyone knows.
  if (actualFinish) return { start: actualStart ?? actualFinish, finish: actualFinish };
  if (!hasStarted(task)) return null;
  const start = task.actualStart;
  // Only the days after it started count.
  const pausedDays = pauses.map(({ from, to }) => Math.max(0, countDays(latest(from, start), to ?? today)));
  const daysPaused = pausedDays.reduce((sum, days) => sum + days, 0);
  return { start, finish: latest(addDays(start, duration - 1 + daysPaused), today) };
}

/** What decides when a project finishes. */
export type CriticalPath = {
  /** By the task's id, how many days each open task can slip before the project's last planned finish moves. At 0 it is critical. */
  slack: Map<string, number>;
  /** The ids of the links that carry a slip from one critical task to the next. */
  links: Set<string>;
};

/** Works out how far each open task can slip, from the dates that `scheduleTasks` gave. */
export function findCriticalPath(tasks: ScheduledTask[], dependencies: Dependency[], dates: Map<string, TaskDates>): CriticalPath {
  const open = new Map(tasks.filter(({ status }) => status !== "Completed" && status !== "Cancelled").map((task) => [task.id, task]));
  const linksFrom = Map.groupBy(dependencies, ({ predecessor }) => predecessor);
  const lastFinish = latest("", ...[...dates.values()].map(({ finish }) => finish));
  const slack = new Map<string, number>();

  /** How many days the first task can slip before the link moves the second one, or null when the link moves nothing. */
  function findGap(link: Dependency): number | null {
    const first = open.get(link.predecessor);
    const second = open.get(link.successor);
    // The day a task really started doesn't move any more, and neither does what counts from it.
    if (!first || !second || hasStarted(second) || (link.type === "Start to Start" && hasStarted(first))) return null;
    return countDays(requireStart(link, dates.get(first.id)!, second), dates.get(second.id)!.start);
  }

  function findSlack(id: string): number {
    const known = slack.get(id);
    if (known !== undefined) return known;
    const limits = (linksFrom.get(id) ?? []).flatMap((link) => {
      const gap = findGap(link);
      return gap === null ? [] : [gap + findSlack(link.successor)];
    });
    const found = Math.min(countDays(dates.get(id)!.finish, lastFinish), ...limits);
    slack.set(id, found);
    return found;
  }

  for (const id of open.keys()) findSlack(id);
  const carriesSlip = (link: Dependency) => findGap(link) === 0 && slack.get(link.successor) === 0;
  return { slack, links: new Set(dependencies.filter(carriesSlip).map(({ id }) => id)) };
}

/** A plan in the shape that a baseline keeps, by the task's id. */
type Plan = Record<string, BaselineTask>;

const listMilestones = (plan: Plan) => Object.values(plan).filter(isMilestone);
const listWork = (plan: Plan) => Object.values(plan).filter((task) => !isMilestone(task));

/** The day a plan finishes: that of its last milestone, or of its last task when it has no milestones. An empty plan has none. */
export const findFinish = (plan: Plan): string | null => findLastDay(listMilestones(plan)) ?? findLastDay(listWork(plan));

const findLastDay = (tasks: BaselineTask[]): string | null => (tasks.length > 0 ? latest(...tasks.map(({ finish }) => finish)) : null);

/** Today's plan in the shape that a baseline keeps. A Cancelled task has no dates, so it is left out. */
export const copyPlan = (tasks: Pick<Task, "id" | "duration">[], dates: Map<string, TaskDates>): Plan =>
  Object.fromEntries(
    tasks.flatMap(({ id, duration }) => {
      const planned = dates.get(id);
      return planned ? [[id, { ...planned, duration }]] : [];
    }),
  );

/**
 * How many days later a plan finishes than another one, and below 0 how many days earlier. When only one of them has
 * milestones, both count at their last task, so that adding or cancelling the only milestone moves nothing. It is null when
 * one of them has nothing to count from.
 */
export function countDrift(before: Plan, now: Plan): number | null {
  const bothHaveMilestones = [before, now].every((plan) => listMilestones(plan).length > 0);
  const [was, is] = [before, now].map((plan) => findLastDay(bothHaveMilestones ? listMilestones(plan) : listWork(plan)));
  return was && is ? countDays(was, is) : null;
}

/** Whether a task waits on another, directly or through the tasks between them. */
export function waitsOn(task: string, other: string, dependencies: Dependency[]): boolean {
  const seen = new Set([task]);
  // A set also goes over what is added to it on the way.
  for (const id of seen) {
    for (const { predecessor, successor } of dependencies) if (successor === id) seen.add(predecessor);
  }
  return task !== other && seen.has(other);
}

/** How many days there are from one day to another. Days are written as YYYY-MM-DD. */
export const countDays = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

/** The later of two days is also the greater text. */
const latest = (...days: string[]) => days.reduce((a, b) => (a > b ? a : b));

/** The day that is some days after another, or before it when the count is below 0. */
export function addDays(day: string, count: number): string {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}
