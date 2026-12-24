import type { Task } from "@/model";

type ScheduledTask = Pick<Task, "status" | "duration" | "actualStart" | "actualFinish">;

/**
 * The day a task is due: its last day when it takes as long as planned. Nobody types it.
 * A task that hasn't started can't start before today, and an open one can't finish before today.
 * A Completed task keeps the day it finished, and a Cancelled one has none.
 */
export function findDueDate(task: ScheduledTask, projectStart: string, today: string): string | null {
  if (task.status === "Cancelled") return null;
  if (task.actualFinish) return task.actualFinish;
  // A task moved back to Not Started keeps the day it once started, but all of its work is ahead again.
  const hasStarted = task.actualStart !== null && task.status !== "Not Started";
  const start = hasStarted ? task.actualStart! : latest(projectStart, today);
  return latest(addDays(start, task.duration - 1), today);
}

/** Days are written as YYYY-MM-DD, so the later one is also the greater text. */
const latest = (a: string, b: string) => (a > b ? a : b);

function addDays(day: string, count: number): string {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}
