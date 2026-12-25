import { startTransition, useOptimistic, useState } from "react";
import type { ActivitySummary, Bucket, Dependency, Goal, Member, Outcome, Project, Tag, Task } from "@/model";
import { workOutTasks } from "@/project-tasks";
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
export function useProjectTasks({ project, tasks: savedTasks, dependencies, members, activity, today }: ProjectView) {
  const [tasks, showMove] = useOptimistic(savedTasks, (tasks, { id, ...fields }: Pick<Task, "id"> & Partial<Task>) =>
    tasks.map((task) => (task.id === id ? { ...task, ...fields } : task)),
  );
  /** Why the last change to a task wasn't made, unless the task's own field says it. */
  const [refusal, setRefusal] = useState<{ task: Task; reason: string } | null>(null);

  const { dates, activityOf, flagsOf } = workOutTasks({ project, tasks, dependencies, members, activity }, today);

  /** Shows a change to a task at once, and takes it back when it is refused. */
  const move = (task: Task, fields: Partial<Task>, save: (task: Task) => Promise<Outcome<unknown>>) =>
    startTransition(async () => {
      showMove({ id: task.id, ...fields });
      const reason = await attempt(save(task));
      startTransition(() => setRefusal(reason ? { task, reason } : null));
    });

  return { tasks, dates, activityOf, flagsOf, move, refusal, setRefusal };
}
