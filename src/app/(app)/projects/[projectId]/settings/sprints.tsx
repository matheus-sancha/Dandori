"use client";

import { useState } from "react";
import type { Sprint } from "@/model";
import { Button } from "@/ui/button";
import { ConfirmButton } from "@/ui/confirm-button";
import { formatPeriod } from "@/ui/day";
import { Field } from "@/ui/field";
import { EditIcon } from "@/ui/icons";
import { Refusal } from "@/ui/refusal";
import { createSprint, removeSprint, updateSprint } from "../../actions";
import { attempt } from "../../attempt";
import { useSave } from "../../use-save";
import styles from "./settings.module.css";

type SprintsProps = {
  projectId: string;
  /** First one first. */
  sprints: Sprint[];
};

/** The time boxes that the project's Lead plans in. */
export function Sprints({ projectId, sprints }: SprintsProps) {
  const [editedId, setEditedId] = useState<string | null>(null);
  return (
    <section className={styles.card} aria-label="Sprints">
      <h2>Sprints</h2>
      <p>
        A sprint is a time box for some of the tasks. They aren’t planned to start before it does, and are late when they
        finish after it ends. Put tasks in it on the Board or in their details.
      </p>
      {sprints.length > 0 && (
        <ul>
          {sprints.map((sprint) => {
            const { id, name, start, end } = sprint;
            return (
              <li key={id}>
                <div>
                  <strong>{name}</strong>
                  <span>{formatPeriod(start, end)}</span>
                </div>
                <button
                  type="button"
                  className={styles.edit}
                  aria-label={`Change the sprint ${name}`}
                  aria-expanded={editedId === id}
                  onClick={() => setEditedId(editedId === id ? null : id)}
                >
                  <EditIcon />
                </button>
                {editedId === id && (
                  <SprintForm
                    sprint={sprint}
                    save={(fields) => attempt(updateSprint(projectId, id, fields))}
                    remove={() => attempt(removeSprint(projectId, id))}
                    onDone={() => setEditedId(null)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <SprintForm save={(fields) => attempt(createSprint(projectId, fields))} />
    </section>
  );
}

type SprintFormProps = {
  /** The sprint to change, or none for a new one. */
  sprint?: Sprint;
  /** Each answers why it was refused, or null when it was saved. */
  save: (fields: Omit<Sprint, "id">) => Promise<string | null>;
  remove?: () => Promise<string | null>;
  onDone?: () => void;
};

function SprintForm({ sprint, save: saveSprint, remove, onDone }: SprintFormProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  return (
    <form
      className={styles.form}
      aria-label={sprint ? `Change the sprint ${sprint.name}` : "Add a sprint"}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        const [name, start, end] = ["name", "start", "end"].map((field) => String(fields.get(field))) as [string, string, string];
        save(
          () => saveSprint({ name, start, end }),
          () => (onDone ? onDone() : form.reset()),
        );
      }}
    >
      <Field label={sprint ? "Name" : "New sprint"}>
        <input name="name" defaultValue={sprint?.name} autoComplete="off" autoFocus={sprint !== undefined} required />
      </Field>
      <div className={styles.days}>
        <Field label="Starts">
          <input type="date" name="start" defaultValue={sprint?.start} required />
        </Field>
        <Field label="Ends">
          <input type="date" name="end" defaultValue={sprint?.end} required />
        </Field>
      </div>
      <Refusal reason={refusal} onClose={clearRefusal} />
      <div className={styles.buttons}>
        <Button primary={sprint !== undefined} disabled={isSaving}>
          {sprint ? "Save" : "Add sprint"}
        </Button>
        {sprint && remove && (
          <>
            <Button type="button" onClick={onDone}>
              Cancel
            </Button>
            <ConfirmButton
              action="Remove"
              fullAction={`Remove the sprint ${sprint.name}`}
              consequence="Its tasks stay in the project, without a sprint, and some may be planned earlier."
              disabled={isSaving}
              onConfirm={() => save(remove)}
            />
          </>
        )}
      </div>
    </form>
  );
}
