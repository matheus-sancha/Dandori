import { compareAttention, findAttention, listFlags, type Attention } from "@/flags";
import type { ActivitySummary, Dependency, Member, Project, Task } from "@/model";
import { needsReviewer } from "@/rights";
import { scheduleTasks, type TaskDates } from "@/schedule";

/** A project with everything that its tasks' dates and flags follow from. */
export type TasksOfProject = {
  project: Project;
  tasks: Task[];
  dependencies: Dependency[];
  members: Member[];
  /** By the task's id. */
  activity: Record<string, ActivitySummary>;
};

/** What only a project's tasks together can tell about each of them: its dates, by its id, and its flags. */
export function workOutTasks({ project, tasks, dependencies, members, activity }: TasksOfProject, today: string) {
  const dates = scheduleTasks(project, tasks, dependencies, today);
  // A task that was added a moment ago may not have any yet.
  const activityOf = (task: Task) => activity[task.id] ?? { notes: 0, blockedBy: null, inReviewSince: null, lastDay: today, lastEntry: "0", addedOn: today, addedBy: null };
  const linked = new Set(dependencies.flatMap(({ predecessor, successor }) => [predecessor, successor]));
  const flagsOf = (task: Task) =>
    listFlags(
      {
        ...task,
        ...activityOf(task),
        needsReviewer: needsReviewer(task, members),
        isLinked: linked.has(task.id),
        dates: dates.get(task.id),
      },
      project.quietDays,
      today,
    );
  return { dates, activityOf, flagsOf };
}

type WorkedOut = Pick<ReturnType<typeof workOutTasks>, "activityOf" | "flagsOf"> & { tasks: Task[]; dates: Map<string, TaskDates> };

/** The tasks that need someone to look at them, each once with its most pressing reason. The most pressing come first. */
export function listAttention({ tasks, dates, activityOf, flagsOf }: WorkedOut, today: string): { task: Task; reason: Attention }[] {
  const finishOf = ({ id }: Task) => dates.get(id)?.finish ?? "never";
  return tasks
    .flatMap((task) => {
      const reason = findAttention(task, flagsOf(task), activityOf(task).inReviewSince, today);
      return reason ? [{ task, reason }] : [];
    })
    .sort((a, b) => compareAttention(a.reason, b.reason) || (finishOf(a.task) < finishOf(b.task) ? -1 : Number(finishOf(a.task) > finishOf(b.task))));
}
