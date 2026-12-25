import { isInPlan, type Task } from "@/model";
import { addDays, fitDuration, hasStarted, type ScheduledTask, type TaskDates } from "@/schedule";

/** Where someone holds a bar: anywhere on it to move it, or at its right end to change how long the task takes. */
export type Grip = "bar" | "end";

/** What a drag gives a task, and the dates that its bar shows for it before the change is saved. */
export type Dragged = { fields: Partial<Pick<Task, "duration" | "earliestStart">>; dates: TaskDates };

/** Works out what dragging a bar over some days does, where a count below 0 goes to the left. */
export function dragBar(task: ScheduledTask, { start, finish }: TaskDates, grip: Grip, days: number, today: string): Dragged {
  if (grip === "bar") {
    const earliestStart = addDays(start, days);
    return { fields: { earliestStart }, dates: { start: earliestStart, finish: addDays(finish, days) } };
  }
  const fitted = fitDuration(task, start, addDays(finish, days), today);
  return { fields: { duration: fitted.duration }, dates: { start, finish: fitted.finish } };
}

/**
 * Whether a bar can be held there. The day a task really started or finished is a fact, which no drag changes, and a repeat
 * starts on its own date.
 */
export const canHold = (task: Pick<Task, "status" | "actualStart" | "repeat">, grip: Grip) =>
  task.status !== "Completed" && (grip === "end" || (!hasStarted(task) && isInPlan(task)));
