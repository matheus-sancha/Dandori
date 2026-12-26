import { isInPlan, isMilestone, type Baseline, type Dependency, type Project, type Task } from "@/model";
import { copyPlan, countDrift, findFinish, findMissedDay, scheduleTasks, type TaskDates } from "@/schedule";
import { describeDelay, describeShift, formatDay } from "@/ui/day";

/** In the order of the list of projects, so that those in trouble come first. */
export const projectStatuses = ["Off track", "At risk", "On track", "Not started", "Completed"] as const;

/** How a project is doing, and why in a few words. It is worked out from the plan, and nobody sets it. */
export type ProjectStatus = { name: (typeof projectStatuses)[number]; reason: string };

/** What it takes to see how a project is doing, which its recurring tasks don't change. */
export type ProjectPlan = {
  project: Project;
  tasks: Task[];
  dependencies: Dependency[];
  /** The one that the project is measured against, or null when there are none yet. */
  baseline: Baseline | null;
};

export type ProjectSummary = {
  status: ProjectStatus;
  /** A percentage, or null without anything to measure. */
  progress: number | null;
  /** The first one that isn't reached yet. */
  nextMilestone: { title: string; day: string; isLate: boolean } | null;
  /** The day of the last milestone, or of the last task without milestones. */
  finish: string | null;
};

type PlannedTask = { task: Task; dates: TaskDates };

export function summarizeProject({ project, tasks: allTasks, dependencies, baseline }: ProjectPlan, today: string): ProjectSummary {
  const tasks = allTasks.filter(isInPlan);
  const dates = scheduleTasks(project, tasks, dependencies, today);
  const plan = copyPlan(tasks, dates);
  const finish = findFinish(plan);
  const [next] = listOpenMilestones(tasks, dates);
  return {
    status: findStatus({ tasks, dates, baseline, finish, drift: baseline && countDrift(baseline.tasks, plan) }),
    progress: measureProgress(tasks),
    nextMilestone: next ? { title: next.task.title, day: next.dates.finish, isLate: missesDeadline(next) } : null,
    finish,
  };
}

/** Says in one sentence when a project finishes, and how that compares with its baseline. */
export function describeFinish(plan: ProjectPlan, today: string): string {
  const { project, tasks, dependencies, baseline } = plan;
  const { status, finish } = summarizeProject(plan, today);
  if (!finish) return tasks.some(isInPlan) ? "Every task is cancelled" : "Nothing is planned yet, apart from recurring tasks";
  const isCompleted = status.name === "Completed";
  const dates = scheduleTasks(project, tasks, dependencies, today);
  const last = tasks.find((task) => isMilestone(task) && dates.get(task.id)?.finish === finish);
  const event = last ? `${last.title} ${isCompleted ? "was reached on" : "is planned for"}` : `The project ${isCompleted ? "finished" : "finishes"} on`;
  const drift = baseline && countDrift(baseline.tasks, copyPlan(tasks, dates));
  const comparison = baseline && drift !== null ? `, ${describeDelay(drift)} against ${baseline.name}` : "";
  return `${event} ${formatDay(finish)}${comparison}`;
}

type Measured = Pick<ProjectPlan, "tasks" | "baseline"> & {
  dates: Map<string, TaskDates>;
  finish: string | null;
  /** How many days later than in the baseline it finishes. */
  drift: number | null;
};

function findStatus({ tasks, dates, baseline, finish, drift }: Measured): ProjectStatus {
  const planned = tasks.filter(({ status }) => status !== "Cancelled");
  const milestones = planned.filter(isMilestone);
  // An open milestone is never planned before today, so the last one is reached when all of them are.
  const isCompleted = (milestones.length > 0 ? milestones : planned).every(({ status }) => status === "Completed");
  if (tasks.length > 0 && isCompleted) {
    return { name: "Completed", reason: finish ? `Finished on ${formatDay(finish)}` : "Every task is cancelled" };
  }

  const work = planned.filter((task) => !isMilestone(task));
  if (work.every(({ status }) => status === "Not Started")) {
    const [start] = work.map(({ id }) => dates.get(id)!.start).sort();
    return { name: "Not started", reason: start ? `Starts on ${formatDay(start)}` : "No tasks yet" };
  }

  const [missed, ...others] = listOpenMilestones(tasks, dates).filter(missesDeadline);
  if (missed) {
    const { title, deadline } = missed.task;
    const reason = others.length > 0 ? `${title} and ${others.length} more miss their deadlines` : `${title} misses its deadline, ${formatDay(deadline!)}`;
    return { name: "Off track", reason };
  }
  if (!baseline || drift === null) return { name: "On track", reason: "No milestone is late" };
  if (drift === 0) return { name: "On track", reason: `Finishes on the same day as in ${baseline.name}` };
  return { name: drift > 0 ? "At risk" : "On track", reason: `Finishes ${describeShift(drift)} than in ${baseline.name}` };
}

/** The milestones that aren't reached yet, first one first. */
const listOpenMilestones = (tasks: Task[], dates: Map<string, TaskDates>): PlannedTask[] =>
  tasks
    .filter((task) => isMilestone(task) && task.status !== "Completed")
    .flatMap((task) => {
      const planned = dates.get(task.id);
      return planned ? [{ task, dates: planned }] : [];
    })
    .sort((a, b) => compareDays(a.dates.finish, b.dates.finish));

export type PlannedMilestone = Pick<Task, "id" | "title" | "deadline"> & {
  /** The day it is planned for, or was reached. */
  day: string;
  isReached: boolean;
  /** Whether it isn't reached yet and will miss its deadline. */
  isLate: boolean;
};

/** A project's milestones, first one first, which leaves out the Cancelled ones. */
export function listMilestones({ project, tasks, dependencies }: Omit<ProjectPlan, "baseline">, today: string): PlannedMilestone[] {
  const dates = scheduleTasks(project, tasks, dependencies, today);
  return tasks
    .filter(isMilestone)
    .flatMap((task) => {
      const planned = dates.get(task.id);
      if (!planned) return [];
      const { id, title, deadline, status } = task;
      const isReached = status === "Completed";
      return [{ id, title, deadline, day: planned.finish, isReached, isLate: !isReached && missesDeadline({ task, dates: planned }) }];
    })
    .sort((a, b) => compareDays(a.day, b.day));
}

const missesDeadline = ({ task, dates }: PlannedTask) => findMissedDay(dates, [task.deadline]) !== null;

/** The tasks that a project's progress counts, which leaves out milestones, repeats and Cancelled tasks. */
const listCounted = (tasks: Task[]) => tasks.filter((task) => !isMilestone(task) && isInPlan(task) && task.status !== "Cancelled");

/** How many of some tasks are Completed, out of all that count. */
export function countCompleted(tasks: Task[]): { completed: number; all: number } {
  const counted = listCounted(tasks);
  return { completed: counted.filter(({ status }) => status === "Completed").length, all: counted.length };
}

/** The mean progress of some tasks, where a longer one counts for more, or null when none of them count. */
export function measureProgress(tasks: Task[]): number | null {
  const counted = listCounted(tasks);
  const days = counted.reduce((sum, { duration }) => sum + duration, 0);
  // Rounded down, so that it is at 100 only when everything is done.
  return days > 0 ? Math.floor(counted.reduce((sum, { duration, progress }) => sum + duration * progress, 0) / days) : null;
}

/**
 * How far the work toward each milestone is, by the milestone's id. A task counts toward the first milestone that its links
 * lead to, and toward none when they lead to none. The dates are those that `scheduleTasks` gave.
 */
export function measureMilestones(tasks: Task[], dependencies: Dependency[], dates: Map<string, TaskDates>): Map<string, number | null> {
  const planned = new Map(tasks.filter(({ id }) => dates.has(id)).map((task) => [task.id, task]));
  const linksFrom = Map.groupBy(dependencies, ({ predecessor }) => predecessor);

  function findMilestone(task: Task): string | undefined {
    const seen = new Set([task.id]);
    const reached: string[] = [];
    // A set also goes over what is added to it on the way.
    for (const id of seen) {
      for (const { successor } of linksFrom.get(id) ?? []) {
        const next = planned.get(successor);
        if (next && isMilestone(next)) reached.push(successor);
        else if (next) seen.add(successor);
      }
    }
    return reached.sort((a, b) => compareDays(dates.get(a)!.finish, dates.get(b)!.finish))[0];
  }

  const work = Map.groupBy([...planned.values()].filter((task) => !isMilestone(task)), findMilestone);
  return new Map([...planned.values()].filter(isMilestone).map(({ id }) => [id, measureProgress(work.get(id) ?? [])]));
}

/** Those in trouble first, and then the one that finishes first. One without anything planned comes last. */
export const compareProjects = (a: ProjectSummary, b: ProjectSummary): number =>
  projectStatuses.indexOf(a.status.name) - projectStatuses.indexOf(b.status.name) ||
  compareDays(a.finish ?? "never", b.finish ?? "never");

const compareDays = (a: string, b: string) => (a < b ? -1 : Number(a > b));
