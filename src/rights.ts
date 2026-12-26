import type { Member, Repeat, Subtask, Task } from "@/model";

/** What a member's role can allow. The spec's table under "Members and rights" says who may do what. */
export type Action =
  /** Its settings, its members and its buckets. */
  | "manage the project"
  /** The links between its tasks, its sprints, milestones, goals and baselines, and the days its tasks really started and finished. */
  | "change the plan"
  | "pick a reviewer"
  /** And subtasks, also to a task of someone else. */
  | "add tasks"
  /** On any task's activity. */
  | "post notes"
  /** Their names and colours, which all projects share. */
  | "change tags"
  | "take a task"
  /** And milestones, for good. */
  | "delete tasks"
  | "change a task";

/**
 * Whether a member may do something, for the commands that refuse it and the screens that don't offer it. Changing a
 * task depends on who it is assigned to, so that needs the task.
 */
export function may(member: Pick<Member, "id" | "role">, action: Action, task?: Pick<Task, "assignees">): boolean {
  if (member.role === "Lead") return true;
  if (member.role === "Sponsor") return false;
  if (action === "change a task") return task !== undefined && task.assignees.includes(member.id);
  return !["manage the project", "change the plan", "pick a reviewer", "delete tasks"].includes(action);
}

/** Whether a member can take a task for themselves, which works while nobody holds it. Its reviewer can't be an assignee too. */
export const mayTake = (member: Pick<Member, "id" | "role">, task: Pick<Task, "assignees" | "reviewer">) =>
  task.assignees.length === 0 && task.reviewer !== member.id && may(member, "take a task");

/** Whether a member can approve a task or send it back, which only its reviewer can, also when someone else is the Lead. */
export const mayReview = (member: Pick<Member, "id">, task: Pick<Task, "status" | "reviewer">) =>
  task.status === "In Review" && task.reviewer === member.id;

/** Whether nobody checks a task yet that an agent works on, which someone has to before it can be Completed. */
export const needsReviewer = (task: Pick<Task, "assignees" | "reviewer">, members: Pick<Member, "id" | "kind">[]) =>
  !task.reviewer && members.some(({ id, kind }) => kind === "agent" && task.assignees.includes(id));

/** Whether a member can change how often a task repeats, or stop it. Whoever made it recurring can too, whoever holds it. */
export const mayChangeRecurrence = (member: Pick<Member, "id" | "role">, { createdBy }: Repeat) =>
  member.role === "Lead" || (member.id === createdBy && may(member, "add tasks"));

/** Whether a member can change a subtask, which its own assignees can too. */
export const mayChangeSubtask = (member: Pick<Member, "id" | "role">, task: Pick<Task, "assignees">, subtask: Pick<Subtask, "assignees">) =>
  may(member, "change a task", { assignees: [...task.assignees, ...subtask.assignees] });
