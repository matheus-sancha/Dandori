/** What Dandori keeps, in the shape that both the server and the screens use. Days are written as YYYY-MM-DD. */

export type Project = {
  id: string;
  name: string;
  startDate: string;
};

/** In the order the Board shows them. */
export const taskStatuses = ["Not Started", "On Going", "In Review", "Completed", "Paused", "Cancelled"] as const;
export type TaskStatus = (typeof taskStatuses)[number];

export type Task = {
  id: string;
  projectId: string;
  title: string;
  notes: string;
  /** In whole calendar days. */
  duration: number;
  status: TaskStatus;
  /** A percentage. A Completed task is always at 100. */
  progress: number;
  /** The day it first entered On Going. */
  actualStart: string | null;
  /** The day it reached Completed, for as long as it is Completed. */
  actualFinish: string | null;
};

/** What came of asking for a change: the changed thing, or why it was refused. */
export type Outcome<T> = { ok: true; value: T } | { ok: false; reason: string };
