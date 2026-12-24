import type { ActivitySummary, Subtask, Task } from "@/model";
import { countDays, type TaskDates } from "@/schedule";

/** Something about a task that needs attention. */
export type Flag = { name: "Blocked" | "Quiet" | "Unplaced"; label: string };

type FlaggedTask = Pick<Task, "status"> &
  Pick<ActivitySummary, "blockedBy" | "lastDay"> & {
    /** Whether a link leads into it or out of it. */
    isLinked: boolean;
  };

/** A task's flags, most pressing first. Where only one fits, it is the first. */
export function listFlags({ status, blockedBy, lastDay, isLinked }: FlaggedTask, quietDays: number, today: string): Flag[] {
  const flags: Flag[] = [];
  if (blockedBy !== null) flags.push({ name: "Blocked", label: "Blocked" });
  const isRunning = status === "On Going" || status === "In Review" || status === "Paused";
  const silence = countDays(lastDay, today);
  if (isRunning && silence >= quietDays) flags.push({ name: "Quiet", label: silence === 1 ? "Quiet for 1 day" : `Quiet for ${silence} days` });
  if (!isLinked && status !== "Cancelled") flags.push({ name: "Unplaced", label: "Unplaced" });
  return flags;
}

/** Whether a subtask is due on a day when nobody is planned to work on its task. A Cancelled task has no dates. */
export const isDueOutside = ({ dueDate }: Pick<Subtask, "dueDate">, dates: TaskDates | undefined): boolean =>
  dueDate !== null && dates !== undefined && (dueDate < dates.start || dueDate > dates.finish);
