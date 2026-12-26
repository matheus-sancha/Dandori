"use client";

import { isMilestone, type Task } from "@/model";
import { ConfirmButton } from "@/ui/confirm-button";
import { Refusal } from "@/ui/refusal";
import { useSave } from "../use-save";
import styles from "./task-details.module.css";

type DeleteTaskProps = {
  task: Task;
  /** Every task of the project, which have the other repeats of a recurring one. */
  tasks: Task[];
  /** Answers why it was refused, or null when it is gone. */
  remove: () => Promise<string | null>;
};

/** Deletes a task or a milestone for good, after it says what goes with it. */
export function DeleteTask({ task, tasks, remove }: DeleteTaskProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  const { repeat } = task;
  const stopsRepeating =
    repeat?.next && !tasks.some((other) => other.repeat?.series === repeat.series && other.repeat.date > repeat.date);
  const what = isMilestone(task) ? "Its goals, notes, links and history go" : "Its subtasks, notes, links and history go";
  return (
    <div className={styles.delete}>
      <ConfirmButton
        action="Delete"
        fullAction={`Delete “${task.title}”`}
        consequence={`${what} with it, also from the baselines.${stopsRepeating ? " It also stops repeating." : ""} This can’t be undone. To keep a record of it, set its status to Cancelled instead.`}
        disabled={isSaving}
        onConfirm={() => save(remove)}
      />
      <Refusal reason={refusal} onClose={clearRefusal} />
    </div>
  );
}
