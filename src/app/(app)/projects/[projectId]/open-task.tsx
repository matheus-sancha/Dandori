"use client";

import { useSearchParams } from "next/navigation";
import { Refusal } from "@/ui/refusal";
import { approve, sendBack, setReviewer, setTaskStatus, submitForReview, updateTask } from "../actions";
import { clickTask } from "./complete";
import { readTaskTab, type OpenTaskAddress } from "./task-address";
import { TaskDetails } from "./task-details";
import type { ProjectTasks, ProjectView } from "./use-project-tasks";
import styles from "./open-task.module.css";

type OpenTaskProps = {
  view: ProjectView;
  tasks: ProjectTasks;
  /** Where the view is with a task open, or with none. */
  writeAddress: (open: OpenTaskAddress) => string;
  /** Shows it in its own place beside the view, starting with this task when the address names none. */
  beside?: { firstTask: string | undefined };
};

/**
 * The task that the address names, over the view it was opened from or beside it. Above that it says why the last change
 * to a task that isn't open was refused.
 */
export function OpenTask({ view, tasks: { tasks, dates, activityOf, flagsOf, move, refusal, setRefusal }, writeAddress, beside }: OpenTaskProps) {
  const query = useSearchParams();
  const findOpen = (query: Pick<URLSearchParams, "get">) => query.get("task") ?? beside?.firstTask;
  const task = tasks.find(({ id }) => id === findOpen(query));
  const refusalOfAnother = refusal && refusal.task.id !== task?.id && (
    <div className={styles.refusal}>
      <Refusal reason={`${refusal.task.title}: ${refusal.reason}`} onClose={() => setRefusal(null)} />
    </div>
  );
  if (!task) return refusalOfAnother;
  const details = (
    <TaskDetails
      key={task.id}
      task={task}
      projectName={view.project.name}
      repos={view.project.repos}
      dates={dates.get(task.id)}
      tasks={tasks}
      dependencies={view.dependencies}
      goals={view.goals.filter(({ milestone }) => milestone === task.id)}
      activity={activityOf(task)}
      flags={flagsOf(task)}
      today={view.today}
      tab={readTaskTab(query.get("tab"))}
      addressOf={(tab) => writeAddress({ task: task.id, tab })}
      addressOfTask={(task) => writeAddress({ task })}
      onOpenTab={(address) => window.history.replaceState(null, "", address)}
      members={view.members}
      buckets={view.buckets}
      sprints={view.sprints}
      allTags={view.allTags}
      viewer={view.viewer}
      teamRepos={view.teamRepos}
      moveRefusal={refusal?.task.id === task.id ? refusal.reason : null}
      onCloseMoveRefusal={() => setRefusal((latest) => (latest === refusal && latest?.task.id === task.id ? null : latest))}
      click={clickTask(task, view, move)}
      onMove={(status) => move(task, { status }, (task) => setTaskStatus(task, status))}
      onHandOver={() => move(task, { status: "In Review" }, submitForReview)}
      onApprove={() => move(task, { status: "Completed" }, approve)}
      onSendBack={() => move(task, { status: "On Going" }, sendBack)}
      onChangeReviewer={(reviewer) => move(task, { reviewer }, (task) => setReviewer(task, reviewer))}
      onChangeBucket={(bucket) => move(task, { bucket }, (task) => updateTask(task, { bucket: bucket?.id ?? null }))}
      onChangeSprint={(sprint) => move(task, { sprint }, (task) => updateTask(task, { sprint: sprint?.id ?? null }))}
      onChangePriority={(priority) => move(task, { priority }, (task) => updateTask(task, { priority }))}
      isBeside={beside !== undefined}
      isOpen={() => findOpen(new URLSearchParams(window.location.search)) === task.id}
      onClose={() => window.history.replaceState(null, "", writeAddress({}))}
      onLateRefusal={(reason) => setRefusal({ task, reason })}
    />
  );
  return (
    <>
      {refusalOfAnother}
      {details}
    </>
  );
}
