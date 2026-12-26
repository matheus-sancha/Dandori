"use client";

import { useOptimistic } from "react";
import { isDueOutside } from "@/flags";
import { subtaskStatuses, type Member, type Subtask, type SubtaskStatus, type Task } from "@/model";
import { may, mayChangeSubtask } from "@/rights";
import type { TaskDates } from "@/schedule";
import { listOpenSubtasks } from "@/subtasks";
import { Avatar, nameWithOwner } from "@/ui/avatar";
import { Button } from "@/ui/button";
import { formatDay } from "@/ui/day";
import { Field } from "@/ui/field";
import { CalendarIcon, ChevronRightIcon } from "@/ui/icons";
import { Refusal } from "@/ui/refusal";
import type { updateSubtask } from "../actions";
import { useSave } from "../use-save";
import { AssigneePicker, findAssignable, findAssignees } from "./assignees";
import type { CircleClick } from "./complete";
import { EditableField, parseNumber } from "./editable-field";
import { StatusCircle } from "./status-circle";
import { TaskSection } from "./task-section";
import sectionStyles from "./task-section.module.css";
import styles from "./subtasks.module.css";

type SubtasksProps = {
  task: Task;
  members: Member[];
  viewer: Member;
  /** The task's own. */
  dates?: TaskDates;
  /** Each answers why it was refused, or null when it was saved. */
  add: (title: string, assignee?: string) => Promise<string | null>;
  change: (subtask: string, fields: Parameters<typeof updateSubtask>[2]) => Promise<string | null>;
};

/** The parts a task is split into. Each opens to change it, for whoever may. */
export function Subtasks({ task, members, viewer, dates, add, change }: SubtasksProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  const canAdd = may(viewer, "add tasks");
  // Whoever can't open the new subtask to say who does it, says so while adding it.
  const mustAssignNow = !may(viewer, "change a task", task);
  if (!canAdd && task.subtasks.length === 0) return null;
  return (
    <TaskSection title="Subtasks" refusal={refusal} onCloseRefusal={clearRefusal}>
      {task.subtasks.length > 0 && (
        <ul className={styles.list}>
          {task.subtasks.map((subtask) => {
            const isOpen = listOpenSubtasks(task).includes(subtask);
            return (
              <SubtaskItem
                key={subtask.id}
                subtask={subtask}
                isOpen={isOpen}
                isOutside={isOpen && isDueOutside(subtask, dates)}
                members={members}
                canChange={mayChangeSubtask(viewer, task, subtask)}
                change={(fields) => change(subtask.id, fields)}
              />
            );
          })}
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
  /** Whether it is due outside its task's dates. */
  isOutside: boolean;
  members: Member[];
  canChange: boolean;
  change: (fields: Parameters<typeof updateSubtask>[2]) => Promise<string | null>;
};

function SubtaskItem({ subtask, isOpen, isOutside, members, canChange, change }: SubtaskItemProps) {
  const { refusal, save, clearRefusal } = useSave();
  const [status, showStatus] = useOptimistic(subtask.status);
  const move = (status: SubtaskStatus) =>
    save(() => {
      showStatus(status);
      return change({ status });
    });
  const click: CircleClick | null = isOpen
    ? { does: "Complete", run: () => move("Completed") }
    : subtask.status === "Completed"
      ? { does: "Reopen", run: () => move("Not Started") }
      : null;
  const summary = <Summary subtask={{ ...subtask, status }} isOutside={isOutside} assignees={findAssignees(subtask, members)} />;
  return (
    <li className={styles.subtask} data-status={status}>
      <StatusCircle
        status={status}
        name={subtask.title}
        click={canChange ? click : null}
      />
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
      <Refusal reason={refusal} onClose={clearRefusal} />
    </li>
  );
}

function Summary({ subtask, isOutside, assignees }: { subtask: Subtask; isOutside: boolean; assignees: Member[] }) {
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
          {isOutside && <span className={styles.outside}>Outside the task’s dates</span>}
        </span>
      </span>
      {assignees.map((member) => (
        <span key={member.id} role="img" aria-label={`Assigned to ${nameWithOwner(member)}`} title={nameWithOwner(member)}>
          <Avatar who={member} small />
        </span>
      ))}
    </span>
  );
}
