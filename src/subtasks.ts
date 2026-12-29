import type { Subtask } from "@/model";

/* What a task's subtasks mean for the task. The query for `Task.progress` in `server/projects.ts` works out their mean. */

type Part = Pick<Subtask, "status">;

const isOpen = ({ status }: Part) => status !== "Completed" && status !== "Cancelled";

/** What is still to be done. A task can't be handed over or completed before this is empty. */
export const listOpenSubtasks = <T extends Part>({ subtasks }: { subtasks: T[] }) => subtasks.filter(isOpen);

/** The subtasks that a task's progress follows. Without any, it is set by hand. */
export const listCountedSubtasks = <T extends Part>({ subtasks }: { subtasks: T[] }) => subtasks.filter(({ status }) => status !== "Cancelled");

/** What comes next: the first one that is On Going, or else the first one that is open. */
export const findNextSubtask = <T extends Part>(task: { subtasks: T[] }): T | undefined =>
  task.subtasks.find(({ status }) => status === "On Going") ?? listOpenSubtasks(task)[0];
