"use client";

import { useState } from "react";
import type { Baseline } from "@/model";
import { Button } from "@/ui/button";
import { ConfirmButton } from "@/ui/confirm-button";
import { describeShift, formatDay } from "@/ui/day";
import { Field } from "@/ui/field";
import { EditIcon } from "@/ui/icons";
import { Refusal } from "@/ui/refusal";
import { deleteBaseline, pickBaseline, renameBaseline, takeBaseline } from "../../actions";
import { attempt } from "../../attempt";
import { useSave } from "../../use-save";
import styles from "./baselines.module.css";

type BaselinesProps = {
  projectId: string;
  /** Oldest first, each with how many days the project's finish has moved since. That is null when there is no finish to compare. */
  baselines: (Omit<Baseline, "tasks"> & { drift: number | null })[];
};

/** The plans that the project's Lead saved, and which of them the project is measured against. */
export function Baselines({ projectId, baselines }: BaselinesProps) {
  const [editedId, setEditedId] = useState<string | null>(null);
  const { isSaving, refusal, save, clearRefusal } = useSave();
  return (
    <section className={styles.card} aria-label="Baselines">
      <h2>Baselines</h2>
      <p>A baseline is a copy of the plan as it is today. Add one, and you can see later how far the plan has moved.</p>
      <Refusal reason={refusal} onClose={clearRefusal} />
      {baselines.length > 0 && (
        <div role="radiogroup" aria-label="Measure the project against">
          <p aria-hidden="true">Measure the project against:</p>
          <ul>
            {baselines.map((baseline) => {
              const { id, name, takenOn, isPicked, drift } = baseline;
              return (
                <li key={id}>
                  <label>
                    <input
                      type="radio"
                      name="picked"
                      checked={isPicked}
                      disabled={isSaving}
                      onChange={() => save(() => attempt(pickBaseline(projectId, id)))}
                    />
                    <span>
                      <strong>{name}</strong>
                      <span>
                        From {formatDay(takenOn)}.{drift !== null && ` The project now finishes ${describeShift(drift)}.`}
                      </span>
                    </span>
                  </label>
                  <button
                    type="button"
                    className={styles.edit}
                    aria-label={`Change the baseline ${name}`}
                    aria-expanded={editedId === id}
                    onClick={() => setEditedId(editedId === id ? null : id)}
                  >
                    <EditIcon />
                  </button>
                  {editedId === id && (
                    <BaselineForm
                      baseline={baseline}
                      consequence={
                        isPicked && baselines.length > 1
                          ? "The plan stays as it is. The project is then measured against the oldest baseline that is left."
                          : "The plan stays as it is."
                      }
                      save={(name) => attempt(renameBaseline(projectId, id, name))}
                      remove={() => attempt(deleteBaseline(projectId, id))}
                      onDone={() => setEditedId(null)}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <BaselineForm save={(name) => attempt(takeBaseline(projectId, name))} />
    </section>
  );
}

type BaselineFormProps = {
  /** The baseline to change, or none for a new one. */
  baseline?: Pick<Baseline, "name">;
  /** What deleting it does. */
  consequence?: string;
  /** Each answers why it was refused, or null when it was saved. */
  save: (name: string) => Promise<string | null>;
  remove?: () => Promise<string | null>;
  onDone?: () => void;
};

function BaselineForm({ baseline, consequence = "", save: saveBaseline, remove, onDone }: BaselineFormProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  return (
    <form
      className={styles.form}
      aria-label={baseline ? `Change the baseline ${baseline.name}` : "Add a baseline"}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const name = String(new FormData(form).get("name"));
        save(
          () => saveBaseline(name),
          () => (onDone ? onDone() : form.reset()),
        );
      }}
    >
      <Field label={baseline ? "Name" : "New baseline"} refusal={{ reason: refusal, onClose: clearRefusal }}>
        <input name="name" defaultValue={baseline?.name} autoComplete="off" autoFocus={baseline !== undefined} required />
      </Field>
      <div className={styles.buttons}>
        <Button primary={baseline !== undefined} disabled={isSaving}>
          {baseline ? "Save" : "Add baseline"}
        </Button>
        {baseline && remove && (
          <>
            <Button type="button" onClick={onDone}>
              Cancel
            </Button>
            <ConfirmButton
              action="Delete"
              fullAction={`Delete the baseline ${baseline.name}`}
              consequence={consequence}
              disabled={isSaving}
              onConfirm={() => save(remove)}
            />
          </>
        )}
      </div>
    </form>
  );
}
