"use client";

import { useOptimistic } from "react";
import { subtaskStatuses, type Member, type Subtask, type SubtaskStatus, type Task } from "@/model";
import { may, mayChangeSubtask } from "@/rights";
import { listOpenSubtasks } from "@/subtasks";
import { Avatar } from "@/ui/avatar";
import { Button } from "@/ui/button";
import { formatDay } from "@/ui/day";
import { Field } from "@/ui/field";
import { CalendarIcon, ChevronRightIcon } from "@/ui/icons";
import { Refusal } from "@/ui/refusal";
import { StatusIcon } from "@/ui/status-icon";
import type { updateSubtask } from "../actions";
import { useSave } from "../use-save";
import { AssigneePicker, findAssignable, findAssignees } from "./assignees";
import { EditableField, parseNumber } from "./editable-field";
import { TaskSection } from "./task-section";
import sectionStyles from "./task-section.module.css";
import styles from "./subtasks.module.css";

type SubtasksProps = {
  task: Task;
  members: Member[];
  viewer: Member;
  /** Each answers why it was refused, or null when it was saved. */
  add: (title: string, assignee?: string) => Promise<string | null>;
  change: (subtask: string, fields: Parameters<typeof updateSubtask>[2]) => Promise<string | null>;
};

/** The parts a task is split into. Each opens to change it, for whoever may. */
export function Subtasks({ task, members, viewer, add, change }: SubtasksProps) {
  const { isSaving, refusal, save } = useSave();
  const canAdd = may(viewer, "add tasks");
  // Whoever can't open the new subtask to say who does it, says so while adding it.
  const mustAssignNow = !may(viewer, "change a task", task);
  if (!canAdd && task.subtasks.length === 0) return null;
  return (
    <TaskSection title="Subtasks" refusal={refusal}>
      {task.subtasks.length > 0 && (
        <ul className={styles.list}>
          {task.subtasks.map((subtask) => (
            <SubtaskItem
              key={subtask.id}
              subtask={subtask}
              isOpen={listOpenSubtasks(task).includes(subtask)}
              members={members}
              canChange={mayChangeSubtask(viewer, task, subtask)}
              change={(fields) => change(subtask.id, fields)}
            />
          ))}
        </ul>
      )}
      {canAdd && (
        <form
          className={sectionStyles.change}
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const fields = new FormData(form);
            const assignee = String(fields.get("assignee") ?? "");
            save(() => add(String(fields.get("title")), assignee || undefined), () => form.reset());
          }}
        >
          <Field label="New subtask" hideLabel>
            <input name="title" placeholder="Add a subtask" autoComplete="off" required />
          </Field>
          {mustAssignNow && (
            <Field label="Assign the new subtask to" hideLabel>
              <select name="assignee">
                <option value="">Assign to nobody yet</option>
                {findAssignable(members).map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Button disabled={isSaving}>Add subtask</Button>
        </form>
      )}
    </TaskSection>
  );
}

type SubtaskItemProps = {
  subtask: Subtask;
  isOpen: boolean;
  members: Member[];
  canChange: boolean;
  change: (fields: Parameters<typeof updateSubtask>[2]) => Promise<string | null>;
};

function SubtaskItem({ subtask, isOpen, members, canChange, change }: SubtaskItemProps) {
  const { refusal, save } = useSave();
  const [status, showStatus] = useOptimistic(subtask.status);
  const move = (status: SubtaskStatus) =>
    save(() => {
      showStatus(status);
      return change({ status });
    });
  const summary = <Summary subtask={{ ...subtask, status }} assignees={findAssignees(subtask, members)} />;
  return (
    <li className={styles.subtask} data-status={status}>
      {canChange && isOpen ? (
        <button type="button" className={styles.circle} aria-label={`Complete ${subtask.title}`} onClick={() => move("Completed")}>
          <StatusIcon status={status} />
        </button>
      ) : (
        <span className={styles.circle}>
          <StatusIcon status={status} />
        </span>
      )}
      {canChange ? (
        <details>
          <summary>
            {summary}
            <ChevronRightIcon />
          </summary>
          <div className={styles.fields} role="group" aria-label={`Change ${subtask.title}`}>
            <EditableField label="Title" kind="line" value={subtask.title} save={(title) => change({ title })} />
            <div className={styles.pair}>
              <Field label="Status">
                <select value={status} onChange={(event) => move(event.target.value as SubtaskStatus)}>
                  {subtaskStatuses.map((status) => (
                    <option key={status}>{status}</option>
                  ))}
                </select>
              </Field>
              <EditableField
                label="Due date"
                kind="date"
                value={subtask.dueDate ?? ""}
                save={(dueDate) => change({ dueDate: dueDate || null })}
              />
              {status !== "Completed" && (
                <EditableField
                  label="Progress in %"
                  kind="number"
                  value={String(subtask.progress)}
                  save={(progress) => change({ progress: parseNumber(progress) })}
                />
              )}
            </div>
            <AssigneePicker
              work={subtask}
              kind="subtask"
              members={members}
              canChange
              assign={(member) => change({ assign: [member] })}
              unassign={(member) => change({ unassign: [member] })}
            />
          </div>
        </details>
      ) : (
        summary
      )}
      <Refusal reason={refusal} />
    </li>
  );
}

function Summary({ subtask, assignees }: { subtask: Subtask; assignees: Member[] }) {
  const { title, status, progress, dueDate, actualFinish } = subtask;
  const [date, dateName] = actualFinish ? [actualFinish, "Finished"] : [dueDate, "Due"];
  return (
    <span className={styles.summary}>
      <span>
        <span className={styles.title}>{title}</span>
        <span className={styles.facts}>
          <span>{status}</span>
          {status !== "Completed" && progress > 0 && <span>{progress}%</span>}
          {date && (
            <span className={styles.date}>
              <span role="img" aria-label={dateName} title={dateName}>
                <CalendarIcon />
              </span>
              {formatDay(date)}
            </span>
          )}
        </span>
      </span>
      {assignees.map(({ id, name }) => (
        <span key={id} role="img" aria-label={`Assigned to ${name}`} title={name}>
          <Avatar name={name} small />
        </span>
      ))}
    </span>
  );
}
