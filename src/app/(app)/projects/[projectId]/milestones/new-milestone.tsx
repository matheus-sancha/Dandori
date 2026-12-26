import { useEffect, useRef, useState } from "react";
import { Button } from "@/ui/button";
import dialogStyles from "@/ui/dialog.module.css";
import { Field } from "@/ui/field";
import { AddIcon } from "@/ui/icons";
import { Refusal } from "@/ui/refusal";
import { createMilestone } from "../../actions";
import { attempt } from "../../attempt";
import { useSave } from "../../use-save";
import styles from "./milestones.module.css";

type NewMilestoneProps = {
  projectId: string;
  onClose: () => void;
};

/** Asks for a milestone together with the goals that it reaches. */
export function NewMilestone({ projectId, onClose }: NewMilestoneProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current!.showModal(), []);
  const { isSaving, refusal, save, clearRefusal } = useSave();
  const [goalCount, setGoalCount] = useState(1);
  const close = () => dialog.current?.close();
  return (
    <dialog ref={dialog} className={`${dialogStyles.dialog} ${styles.dialog}`} aria-label="Add a milestone" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const title = String(fields.get("title"));
          const deadline = String(fields.get("deadline")) || undefined;
          const goals = fields.getAll("goal").map(String).filter((goal) => goal.trim());
          save(() => attempt(createMilestone(projectId, { title, deadline, goals })), close);
        }}
      >
        <h2>Add a milestone</h2>
        <Field label="Title">
          <input name="title" placeholder="Such as an opening day" autoComplete="off" autoFocus required />
        </Field>
        <Field label="Deadline, if it has one">
          <input type="date" name="deadline" />
        </Field>
        <fieldset className={styles.newGoals}>
          <legend>Goals it reaches</legend>
          {Array.from({ length: goalCount }, (_, index) => (
            <Field key={index} label={`Goal ${index + 1}`} hideLabel>
              {/* The first one is there from the start, and whoever asks for another one wants to type it. */}
              <input name="goal" placeholder="What it reaches, in a sentence" autoComplete="off" autoFocus={index > 0} />
            </Field>
          ))}
          <button type="button" className={styles.add} onClick={() => setGoalCount(goalCount + 1)}>
            <AddIcon />
            Another goal
          </button>
        </fieldset>
        <p>Open it afterwards to choose the tasks it waits on.</p>
        <Refusal reason={refusal} onClose={clearRefusal} />
        <div className={dialogStyles.actions}>
          <Button type="button" onClick={close}>
            Cancel
          </Button>
          <Button primary disabled={isSaving}>
            Add milestone
          </Button>
        </div>
      </form>
    </dialog>
  );
}
