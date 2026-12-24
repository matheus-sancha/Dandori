import type { Subtask, Task } from "@/model";

/* What a task's subtasks mean for the task. The query for `Task.progress` in `server/projects.ts` works out their mean. */

const isOpen = ({ status }: Subtask) => status !== "Completed" && status !== "Cancelled";

/** What is still to be done. A task can't be handed over or completed before this is empty. */
export const listOpenSubtasks = ({ subtasks }: Pick<Task, "subtasks">) => subtasks.filter(isOpen);

/** The subtasks that a task's progress follows. Without any, it is set by hand. */
export const listCountedSubtasks = ({ subtasks }: Pick<Task, "subtasks">) => subtasks.filter(({ status }) => status !== "Cancelled");
