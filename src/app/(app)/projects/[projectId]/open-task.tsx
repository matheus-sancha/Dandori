"use client";

import { useSearchParams } from "next/navigation";
import { Refusal } from "@/ui/refusal";
import { approve, sendBack, setReviewer, setTaskStatus, submitForReview, updateTask } from "../actions";
import { readTaskTab, type OpenTaskAddress } from "./task-address";
import { TaskDetails } from "./task-details";
import type { ProjectTasks, ProjectView } from "./use-project-tasks";
import styles from "./open-task.module.css";

type OpenTaskProps = {
  view: ProjectView;
  tasks: ProjectTasks;
  /** Where the view is with a task open, or with none. */
  writeAddress: (open: OpenTaskAddress) => string;
};

/**
 * The task that the address names, over the view it was opened from. With none open, it says at the top of the view why
 * the last change was refused.
 */
export function OpenTask({ view, tasks: { tasks, dates, activityOf, flagsOf, move, refusal, setRefusal }, writeAddress }: OpenTaskProps) {
  const query = useSearchParams();
  const task = tasks.find(({ id }) => id === query.get("task"));
  if (!task) {
    return (
      refusal && (
        <div className={styles.refusal}>
          <Refusal reason={`${refusal.task.title}: ${refusal.reason}`} onClose={() => setRefusal(null)} />
        </div>
      )
    );
  }
  return (
    <TaskDetails
      key={task.id}
      task={task}
      projectName={view.project.name}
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
      allTags={view.allTags}
      viewer={view.viewer}
      moveRefusal={refusal?.task.id === task.id ? refusal.reason : null}
      onCloseMoveRefusal={() => setRefusal((latest) => (latest === refusal && latest?.task.id === task.id ? null : latest))}
      onMove={(status) => move(task, { status }, (task) => setTaskStatus(task, status))}
      onHandOver={() => move(task, { status: "In Review" }, submitForReview)}
      onApprove={() => move(task, { status: "Completed" }, approve)}
      onSendBack={() => move(task, { status: "On Going" }, sendBack)}
      onChangeReviewer={(reviewer) => move(task, { reviewer }, (task) => setReviewer(task, reviewer))}
      onChangeBucket={(bucket) => move(task, { bucket }, (task) => updateTask(task, { bucket: bucket?.id ?? null }))}
      onChangePriority={(priority) => move(task, { priority }, (task) => updateTask(task, { priority }))}
      isInAddress={() => new URLSearchParams(window.location.search).get("task") === task.id}
      onClose={() => window.history.replaceState(null, "", writeAddress({}))}
      onLateRefusal={(reason) => setRefusal({ task, reason })}
    />
  );
}
