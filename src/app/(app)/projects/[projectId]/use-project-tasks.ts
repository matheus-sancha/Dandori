import { startTransition, useOptimistic, useState } from "react";
import { listFlags } from "@/flags";
import type { ActivitySummary, Bucket, Dependency, Goal, Member, Outcome, Project, Tag, Task } from "@/model";
import { scheduleTasks } from "@/schedule";
import { attempt } from "../attempt";

/** What the views of a project's tasks get. */
export type ProjectView = {
  project: Project;
  tasks: Task[];
  dependencies: Dependency[];
  goals: Goal[];
  /** By the task's id. */
  activity: Record<string, ActivitySummary>;
  buckets: Bucket[];
  allTags: Tag[];
  members: Member[];
  /** Who is looking at it, which decides what they can change. */
  viewer: Member;
  today: string;
};

export type ProjectTasks = ReturnType<typeof useProjectTasks>;

/** A project's tasks with everything that is worked out from them, and with a change that is still being saved. */
export function useProjectTasks({ project, tasks: savedTasks, dependencies, activity, today }: ProjectView) {
  const [tasks, showMove] = useOptimistic(savedTasks, (tasks, { id, ...fields }: Pick<Task, "id"> & Partial<Task>) =>
    tasks.map((task) => (task.id === id ? { ...task, ...fields } : task)),
  );
  /** Why the last change to a task wasn't made, unless the task's own field says it. */
  const [refusal, setRefusal] = useState<{ task: Task; reason: string } | null>(null);

  const dates = scheduleTasks(project, tasks, dependencies, today);
  // A task that was added a moment ago may not have any yet.
  const activityOf = (task: Task) => activity[task.id] ?? { notes: 0, blockedBy: null, inReviewSince: null, lastDay: today, lastEntry: "0" };
  const linked = new Set(dependencies.flatMap(({ predecessor, successor }) => [predecessor, successor]));
  const flagsOf = (task: Task) =>
    listFlags({ ...task, ...activityOf(task), isLinked: linked.has(task.id), dates: dates.get(task.id) }, project.quietDays, today);

  /** Shows a change to a task at once, and takes it back when it is refused. */
  const move = (task: Task, fields: Partial<Task>, save: (task: Task) => Promise<Outcome<Task>>) =>
    startTransition(async () => {
      showMove({ id: task.id, ...fields });
      const reason = await attempt(save(task));
      startTransition(() => setRefusal(reason ? { task, reason } : null));
    });

  return { tasks, dates, activityOf, flagsOf, move, refusal, setRefusal };
}
