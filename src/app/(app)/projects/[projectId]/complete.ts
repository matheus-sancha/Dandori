import { isMilestone, type Member, type Subtask, type Task } from "@/model";
import { may, mayChangeSubtask, needsReviewer } from "@/rights";
import { hasStarted } from "@/schedule";
import { setTaskStatus, updateSubtask } from "../actions";
import type { ProjectView, TaskMove } from "./use-project-tasks";

/** What a click on the circle of a task or subtask does. */
export type CircleClick = { does: "Complete" | "Reopen"; run: () => void };

/**
 * Completes a task, or reopens one that was completed by mistake. Null where a click does nothing. With a reviewer, or
 * while it needs one, it couldn't complete the task, and reopening would undo what the reviewer approved.
 */
export function clickTask(task: Task, { members, viewer }: Pick<ProjectView, "members" | "viewer">, move: TaskMove): CircleClick | null {
  if (isMilestone(task) || task.status === "Cancelled" || !may(viewer, "change a task", task)) return null;
  if (task.reviewer || needsReviewer(task, members)) return null;
  const isCompleted = task.status === "Completed";
  const status = !isCompleted ? "Completed" : hasStarted(task) ? "On Going" : "Not Started";
  return { does: isCompleted ? "Reopen" : "Complete", run: () => move(task, { status }, (task) => setTaskStatus(task, status)) };
}

/** Completes one of a task's open subtasks from outside the open task. Null for whoever may not. */
export function clickOpenSubtask(task: Task, subtask: Subtask, viewer: Member, move: TaskMove): CircleClick | null {
  if (!mayChangeSubtask(viewer, task, subtask)) return null;
  const status = "Completed";
  const subtasks = task.subtasks.map((other) => (other === subtask ? { ...subtask, status } as const : other));
  return { does: "Complete", run: () => move(task, { subtasks }, (task) => updateSubtask(task, subtask.id, { status })) };
}
