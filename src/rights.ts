import type { Member, Task } from "@/model";

/** What a member's role can allow. The spec's table under "Members and rights" says who may do what. */
export type Action =
  /** Its settings, its members and its buckets. */
  | "manage the project"
  | "add tasks"
  | "take a task"
  | "change a task";

/**
 * Whether a member may do something, for the commands that refuse it and the screens that don't offer it. Changing a
 * task depends on who it is assigned to, so that needs the task.
 */
export function may(member: Pick<Member, "id" | "role">, action: Action, task?: Pick<Task, "assignees">): boolean {
  if (member.role === "Lead") return true;
  if (member.role === "Sponsor") return false;
  if (action === "change a task") return task !== undefined && task.assignees.includes(member.id);
  return action !== "manage the project";
}
