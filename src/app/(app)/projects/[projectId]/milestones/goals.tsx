import Link from "next/link";
import { useState } from "react";
import { findLate } from "@/flags";
import type { Goal } from "@/model";
import { Button } from "@/ui/button";
import { ConfirmButton } from "@/ui/confirm-button";
import { Field } from "@/ui/field";
import { FlagLabel } from "@/ui/flag-label";
import { EditIcon } from "@/ui/icons";
import { TaskIcon } from "@/ui/status-icon";
import { createGoal, removeGoal, updateGoal } from "../../actions";
import { attempt } from "../../attempt";
import { useSave } from "../../use-save";
import { openInPage } from "../task-address";
import type { PlannedMilestone } from "./milestones";
import styles from "./milestones.module.css";

type GoalsProps = {
  projectId: string;
  goals: Goal[];
  /** Every milestone of the project, of which there is at least one. */
  planned: PlannedMilestone[];
  canChange: boolean;
};

/** What a project is for, each with the milestone that reaches it. */
export function Goals({ projectId, goals, planned, canChange }: GoalsProps) {
  const [editedId, setEditedId] = useState<string | null>(null);
  if (goals.length === 0 && !canChange) return null;
  return (
    <section className={styles.card} aria-label="Goals">
      <h2>Goals</h2>
      {goals.length > 0 && (
        <ul>
          {goals.map((goal) => {
            const { milestone, day, flags, address } = planned.find(({ milestone }) => milestone.id === goal.milestone)!;
            const late = findLate(flags);
            return (
              <li key={goal.id}>
                <TaskIcon task={milestone} />
                <div className={styles.words}>
                  <strong>{goal.statement}</strong>
                  <Link href={address} prefetch={false} onNavigate={openInPage(address)}>
                    {milestone.title}
                  </Link>
                  {late && <FlagLabel flag={late} />}
                </div>
                <span className={styles.day}>{day}</span>
                {canChange && (
                  <button
                    type="button"
                    className={styles.edit}
                    aria-label={`Change the goal ${goal.statement}`}
                    aria-expanded={editedId === goal.id}
                    onClick={() => setEditedId(editedId === goal.id ? null : goal.id)}
                  >
                    <EditIcon />
                  </button>
                )}
                {canChange && editedId === goal.id && (
                  <GoalForm
                    goal={goal}
                    planned={planned}
                    save={(fields) => attempt(updateGoal(projectId, goal.id, fields))}
                    remove={() => attempt(removeGoal(projectId, goal.id))}
                    onDone={() => setEditedId(null)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canChange && <GoalForm planned={planned} save={(fields) => attempt(createGoal(projectId, fields))} />}
    </section>
  );
}

type GoalFormProps = Pick<GoalsProps, "planned"> & {
  /** The goal to change, or none for a new one. */
  goal?: Goal;
  /** Each answers why it was refused, or null when it was saved. */
  save: (fields: Pick<Goal, "statement" | "milestone">) => Promise<string | null>;
  remove?: () => Promise<string | null>;
  onDone?: () => void;
};

function GoalForm({ goal, planned, save: saveGoal, remove, onDone }: GoalFormProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  return (
    <form
      className={styles.form}
      aria-label={goal ? `Change the goal ${goal.statement}` : "Add a goal"}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        save(
          () => saveGoal({ statement: String(fields.get("statement")), milestone: String(fields.get("milestone")) }),
          () => (onDone ? onDone() : form.reset()),
        );
      }}
    >
      <Field label={goal ? "Goal" : "New goal"} refusal={{ reason: refusal, onClose: clearRefusal }}>
        <input name="statement" defaultValue={goal?.statement} autoComplete="off" autoFocus={goal !== undefined} required />
      </Field>
      <Field label="Reached at">
        <select name="milestone" defaultValue={goal?.milestone}>
          {planned.map(({ milestone: { id, title } }) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
        </select>
      </Field>
      <div className={styles.buttons}>
        <Button primary disabled={isSaving}>
          {goal ? "Save" : "Add goal"}
        </Button>
        {goal && remove && (
          <>
            <Button type="button" onClick={onDone}>
              Cancel
            </Button>
            <ConfirmButton
              action="Remove"
              fullAction={`Remove the goal ${goal.statement}`}
              consequence="Its milestone stays in the project."
              disabled={isSaving}
              onConfirm={() => save(remove)}
            />
          </>
        )}
      </div>
    </form>
  );
}
