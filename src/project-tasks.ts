import { listFlags } from "@/flags";
import type { ActivitySummary, Dependency, Member, Project, Task } from "@/model";
import { needsReviewer } from "@/rights";
import { scheduleTasks } from "@/schedule";

type TasksOfProject = {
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
  const activityOf = (task: Task) => activity[task.id] ?? { notes: 0, blockedBy: null, inReviewSince: null, lastDay: today, lastEntry: "0" };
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
