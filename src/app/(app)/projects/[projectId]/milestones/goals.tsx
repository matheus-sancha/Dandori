import { useState } from "react";
import type { Goal, Milestone } from "@/model";
import { Button } from "@/ui/button";
import { ConfirmButton } from "@/ui/confirm-button";
import { Field } from "@/ui/field";
import { AddIcon, EditIcon, GoalIcon } from "@/ui/icons";
import { createGoal, removeGoal, updateGoal } from "../../actions";
import { attempt } from "../../attempt";
import { useSave } from "../../use-save";
import styles from "./milestones.module.css";

type GoalsProps = {
  projectId: string;
  milestone: Milestone;
  /** Those that this milestone reaches. */
  goals: Goal[];
  /** Every milestone of the project, which a goal can move to. */
  milestones: Milestone[];
  canChange: boolean;
};

/** What a milestone reaches, under it. */
export function Goals({ projectId, milestone, goals, milestones, canChange }: GoalsProps) {
  const [editedId, setEditedId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  if (goals.length === 0 && !canChange) return null;
  const stopEditing = () => setEditedId(null);
  const stopAdding = () => setIsAdding(false);
  return (
    <div className={styles.part}>
      <h4>Goals</h4>
      {goals.length > 0 && (
        <ul aria-label={`Goals of ${milestone.title}`}>
          {goals.map((goal) =>
            canChange && editedId === goal.id ? (
              <li key={goal.id}>
                <GoalForm
                  name={`Change the goal ${goal.statement}`}
                  goal={goal}
                  milestones={milestones}
                  save={(fields) => attempt(updateGoal(projectId, goal.id, fields))}
                  remove={() => attempt(removeGoal(projectId, goal.id))}
                  onDone={stopEditing}
                />
              </li>
            ) : (
              <li key={goal.id} className={styles.row}>
                <GoalIcon />
                <span>{goal.statement}</span>
                {canChange && (
                  <button type="button" className={styles.edit} aria-label={`Change the goal ${goal.statement}`} onClick={() => setEditedId(goal.id)}>
                    <EditIcon />
                  </button>
                )}
              </li>
            ),
          )}
        </ul>
      )}
      {canChange &&
        (isAdding ? (
          <GoalForm
            name={`Add a goal to ${milestone.title}`}
            save={({ statement }) => attempt(createGoal(projectId, { statement, milestone: milestone.id }))}
            onDone={stopAdding}
          />
        ) : (
          <button type="button" className={styles.add} aria-label={`Add a goal to ${milestone.title}`} onClick={() => setIsAdding(true)}>
            <AddIcon />
            Add a goal
          </button>
        ))}
    </div>
  );
}

type GoalFormProps = {
  name: string;
  /** Each answers why it was refused, or null when it was saved. */
  save: (fields: { statement: string; milestone?: string }) => Promise<string | null>;
  onDone: () => void;
} & (
  | { goal?: undefined; milestones?: undefined; remove?: undefined }
  /** The goal to change, and the milestones it can move to. */
  | { goal: Goal; milestones: Milestone[]; remove: () => Promise<string | null> }
);

function GoalForm({ name, goal, milestones, save: saveGoal, remove, onDone }: GoalFormProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  return (
    <form
      className={styles.form}
      aria-label={name}
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const milestone = fields.get("milestone");
        save(() => saveGoal({ statement: String(fields.get("statement")), ...(milestone && { milestone: String(milestone) }) }), onDone);
      }}
      onKeyDown={(event) => event.key === "Escape" && onDone()}
    >
      <Field label="Goal" refusal={{ reason: refusal, onClose: clearRefusal }}>
        <input name="statement" defaultValue={goal?.statement} placeholder="What it reaches, in a sentence" autoComplete="off" autoFocus required />
      </Field>
      {milestones && milestones.length > 1 && (
        <Field label="Reached at">
          <select name="milestone" defaultValue={goal.milestone}>
            {milestones.map(({ id, title }) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className={styles.buttons}>
        <Button primary disabled={isSaving}>
          {goal ? "Save" : "Add goal"}
        </Button>
        <Button type="button" onClick={onDone}>
          Cancel
        </Button>
        {goal && (
          <ConfirmButton
            action="Remove"
            fullAction={`Remove the goal ${goal.statement}`}
            consequence="Its milestone stays in the project."
            disabled={isSaving}
            onConfirm={() => save(remove)}
          />
        )}
      </div>
    </form>
  );
}
