import type { Dependency, Project, Task } from "@/model";

/** What decides a task's dates, apart from its links. */
export type ScheduledTask = Pick<
  Task,
  "id" | "status" | "duration" | "earliestStart" | "actualStart" | "actualFinish" | "daysPaused" | "pausedSince"
>;

/** A task's first and last day. What really happened replaces what was planned. */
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

  function planDates({ id, duration, earliestStart }: ScheduledTask): TaskDates {
    const required = (linksInto.get(id) ?? []).flatMap(({ predecessor, type, delay }) => {
      const task = scheduled.get(predecessor);
      if (!task) return [];
      const { start, finish } = findDates(task);
      return [type === "Finish to Start" ? addDays(finish, 1 + delay) : addDays(start, delay)];
    });
    const start = latest(startDate, today, ...(earliestStart ? [earliestStart] : []), ...required);
    return { start, finish: addDays(start, duration - 1) };
  }

  scheduled.forEach(findDates);
  return dates;
}

/** The dates of a task that has started, or null when it hasn't. */
function findActualDates(task: ScheduledTask, today: string): TaskDates | null {
  const { status, duration, actualStart, actualFinish } = task;
  // One that was completed without being On Going first started on the day it finished, as far as anyone knows.
  if (actualFinish) return { start: actualStart ?? actualFinish, finish: actualFinish };
  // A task moved back to Not Started keeps the day it once started, but all of its work is ahead again.
  if (!actualStart || status === "Not Started") return null;
  return { start: actualStart, finish: latest(addDays(actualStart, duration - 1 + countDaysPaused(task, today)), today) };
}

/** How many days a task was paused, with the pause it is in. Only days after it started count. */
export function countDaysPaused(
  { actualStart, daysPaused, pausedSince }: Pick<Task, "actualStart" | "daysPaused" | "pausedSince">,
  today: string,
): number {
  if (!actualStart || !pausedSince) return daysPaused;
  return daysPaused + Math.max(0, countDays(latest(pausedSince, actualStart), today));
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

function addDays(day: string, count: number): string {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}
