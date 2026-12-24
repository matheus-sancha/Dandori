import type { Task, ActivitySummary } from "@/model";

/** Something about a task that needs attention. */
export type Flag = { name: "Blocked" | "Quiet"; label: string };

/** A task's flags, most pressing first. Where only one fits, it is the first. */
export function listFlags(
  { status }: Pick<Task, "status">,
  { blockedBy, lastDay }: Pick<ActivitySummary, "blockedBy" | "lastDay">,
  quietDays: number,
  today: string,
): Flag[] {
  const flags: Flag[] = [];
  if (blockedBy !== null) flags.push({ name: "Blocked", label: "Blocked" });
  const isRunning = status === "On Going" || status === "In Review" || status === "Paused";
  const silence = countDays(lastDay, today);
  if (isRunning && silence >= quietDays) flags.push({ name: "Quiet", label: silence === 1 ? "Quiet for 1 day" : `Quiet for ${silence} days` });
  return flags;
}

/** How many days there are from one day, written as YYYY-MM-DD, to another. */
const countDays = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
