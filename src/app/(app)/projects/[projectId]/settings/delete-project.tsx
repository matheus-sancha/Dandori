"use client";

import type { Project } from "@/model";
import { ConfirmButton } from "@/ui/confirm-button";
import { Refusal } from "@/ui/refusal";
import { deleteProject } from "../../actions";
import { attempt } from "../../attempt";
import { useSave } from "../../use-save";
import styles from "./settings.module.css";

type DeleteProjectProps = {
  project: Project;
  /** How many it has, with the milestones. */
  tasks: number;
  members: number;
};

/** Deletes the project for good, once its name is typed. */
export function DeleteProject({ project: { id, name }, tasks, members }: DeleteProjectProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  const count = (number: number, what: string) => `${number} ${what}${number === 1 ? "" : "s"}`;
  return (
    <section className={styles.card} aria-label="Delete the project">
      <h2>Delete the project</h2>
      <p>Everything in it goes too, for all its members: the tasks with their notes and history, the milestones, the goals and the baselines.</p>
      <div className={styles.buttons}>
        <ConfirmButton
          action="Delete"
          fullAction={`Delete ${name}`}
          consequence={`This deletes ${count(tasks, "task")} for ${count(members, "member")}. It can’t be undone.`}
          typeFirst={name}
          disabled={isSaving}
          onConfirm={() => save(() => attempt(deleteProject(id)))}
        />
      </div>
      <Refusal reason={refusal} onClose={clearRefusal} />
    </section>
  );
}
