import { startTransition, useOptimistic, useState } from "react";
import type { ActivitySummary, Bucket, Dependency, Goal, Member, Outcome, Project, Sprint, Tag, Task, TeamRepo } from "@/model";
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
  /** First one first. */
  sprints: Sprint[];
  allTags: Tag[];
  members: Member[];
  /** Who is looking at it, which decides what they can change. */
  viewer: Member;
  /** The repos on GitHub that the viewer's own team builds in. */
  teamRepos: TeamRepo[];
  today: string;
};

/** Shows a change to a task at once, and takes it back when it is refused. */
export type TaskMove = (task: Task, fields: Partial<Task>, save: (task: Task) => Promise<Outcome<unknown>>) => void;

export type ProjectTasks = ReturnType<typeof useProjectTasks>;

/** A project's tasks with everything that is worked out from them, and with a change that is still being saved. */
export function useProjectTasks(view: ProjectView) {
  const moves = useTaskMoves(view.tasks);
  return { ...moves, ...workOutTasks({ ...view, tasks: moves.tasks }, view.today) };
}

/** Tasks with a change that is still being saved, how to make one, and why the last one was refused. */
export function useTaskMoves(savedTasks: Task[]) {
  const [tasks, showMove] = useOptimistic(savedTasks, (tasks, { id, ...fields }: Pick<Task, "id"> & Partial<Task>) =>
    tasks.map((task) => (task.id === id ? { ...task, ...fields } : task)),
  );
  /** Why the last change to a task wasn't made, unless the task's own field says it. */
  const [refusal, setRefusal] = useState<{ task: Task; reason: string } | null>(null);

  const move: TaskMove = (task, fields, save) =>
    startTransition(async () => {
      showMove({ id: task.id, ...fields });
      const reason = await attempt(save(task));
      startTransition(() => setRefusal(reason ? { task, reason } : null));
    });

  return { tasks, move, refusal, setRefusal };
}
