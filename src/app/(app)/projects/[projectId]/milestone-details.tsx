import type { Goal, Milestone, TaskStatus } from "@/model";
import type { TaskDates } from "@/schedule";
import { formatDay } from "@/ui/day";
import { Field } from "@/ui/field";
import { EditableField } from "./editable-field";
import { Fact } from "./fact";
import sectionStyles from "./task-section.module.css";
import styles from "./task-details.module.css";

type MilestoneFieldsProps = {
  milestone: Milestone;
  /** A Cancelled milestone has none. */
  dates?: TaskDates;
  /** Whether it waits on anything yet. Without that, all that is known is its deadline. */
  isLedTo: boolean;
  canChange: boolean;
  onMove: (status: TaskStatus) => void;
  /** Each answers why it was refused, or null when it was saved. */
  setDeadline: (deadline: string | null) => Promise<string | null>;
  correctDay: (day: string) => Promise<string | null>;
};

/** When a milestone falls and has to, in place of what a task has for the work on it. */
export function MilestoneFields({ milestone, dates, isLedTo, canChange, onMove, setDeadline, correctDay }: MilestoneFieldsProps) {
  const { status, deadline, actualFinish } = milestone;
  const fallsOnDeadline = !isLedTo && dates?.finish === deadline;
  return (
    <>
      <div className={styles.fields}>
        {canChange && (
          <>
            <Field label="Status">
              <select value={status} onChange={(event) => onMove(event.target.value as TaskStatus)}>
                <option>{status === "Completed" ? "Completed" : "Not Started"}</option>
                <option>Cancelled</option>
              </select>
            </Field>
            <EditableField label="Deadline" kind="date" value={deadline ?? ""} save={(day) => setDeadline(day || null)} />
            {actualFinish && <EditableField label="Reached" kind="date" value={actualFinish} save={correctDay} />}
          </>
        )}
        <dl className={styles.facts}>
          {!canChange && <Fact name="Status">{status}</Fact>}
          {!canChange && deadline && <Fact name="Deadline">{formatDay(deadline)}</Fact>}
          {!canChange && actualFinish && <Fact name="Reached">{formatDay(actualFinish)}</Fact>}
          {dates && !actualFinish && (isLedTo || fallsOnDeadline) && <Fact name="Falls on">{formatDay(dates.finish)}</Fact>}
        </dl>
      </div>
      {status === "Not Started" && (
        <p className={styles.explanation}>
          {isLedTo
            ? "A milestone completes by itself, once everything it waits on is done."
            : `No task leads to it yet${fallsOnDeadline ? ", so it falls on its deadline" : ""}. Once it waits on tasks, it falls on the day the last of them finishes.`}
        </p>
      )}
    </>
  );
}

/** What a milestone is for. The Milestones screen is where goals are changed. */
export const MilestoneGoals = ({ goals }: { goals: Goal[] }) =>
  goals.length > 0 && (
    <section className={sectionStyles.section} aria-label="Goals">
      <h3>Goals</h3>
      <ul className={styles.goals}>
        {goals.map(({ id, statement }) => (
          <li key={id}>{statement}</li>
        ))}
      </ul>
    </section>
  );
