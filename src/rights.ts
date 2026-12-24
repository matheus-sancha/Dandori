import type { Member, Subtask, Task } from "@/model";

/** What a member's role can allow. The spec's table under "Members and rights" says who may do what. */
export type Action =
  /** Its settings, its members and its buckets. */
  | "manage the project"
  /** The links between its tasks, its milestones, goals and baselines, and the days its tasks really started and finished. */
  | "change the plan"
  /** And subtasks, also to a task of someone else. */
  | "add tasks"
  /** On any task's activity. */
  | "post notes"
  /** Their names and colours, which all projects share. */
  | "change tags"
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
  return action !== "manage the project" && action !== "change the plan";
}

/** Whether a member can take a task for themselves, which works while nobody holds it. */
export const mayTake = (member: Pick<Member, "id" | "role">, task: Pick<Task, "assignees">) =>
  task.assignees.length === 0 && may(member, "take a task");

/** Whether a member can change a subtask, which its own assignees can too. */
export const mayChangeSubtask = (member: Pick<Member, "id" | "role">, task: Pick<Task, "assignees">, subtask: Pick<Subtask, "assignees">) =>
  may(member, "change a task", { assignees: [...task.assignees, ...subtask.assignees] });
