"use client";

import type { Member, Task } from "@/model";
import { may, mayTake } from "@/rights";
import { Avatar } from "@/ui/avatar";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { CloseIcon, PersonIcon } from "@/ui/icons";
import { Refusal } from "@/ui/refusal";
import { useSave } from "../use-save";
import { TaskSection } from "./task-section";
import styles from "./task-section.module.css";

type AssigneesProps = {
  task: Task;
  members: Member[];
  viewer: Member;
  /** Each answers why it was refused, or null when it was saved. */
  assign: (member: string) => Promise<string | null>;
  unassign: (member: string) => Promise<string | null>;
  take: () => Promise<string | null>;
};

/** Who a task is assigned to, with what the viewer may change about it. */
export function Assignees({ task, members, viewer, assign, unassign, take }: AssigneesProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  const canChange = may(viewer, "change a task", task);
  return (
    <TaskSection title="Assigned to" icon={<PersonIcon />} refusal={refusal} onCloseRefusal={clearRefusal}>
      {task.assignees.length === 0 && !canChange && <p>Nobody yet</p>}
      <AssigneePicker
        work={task}
        kind="task"
        // Nobody reviews their own work.
        members={members.filter(({ id }) => id !== task.reviewer)}
        canChange={canChange}
        assign={assign}
        unassign={unassign}
      />
      {mayTake(viewer, task) && (
        <div className={styles.change}>
          <Button type="button" disabled={isSaving} onClick={() => save(take)}>
            Take this task
          </Button>
        </div>
      )}
    </TaskSection>
  );
}

type AssigneePickerProps = Pick<AssigneesProps, "members" | "assign" | "unassign"> & {
  /** What they are assigned to. */
  work: Pick<Task, "assignees">;
  kind: "task" | "subtask";
  canChange: boolean;
};

/** Who holds a task or subtask, each with a button to take them off, and a list to add someone. */
export function AssigneePicker({ work, kind, members, canChange, assign, unassign }: AssigneePickerProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  const assignees = findAssignees(work, members);
  const others = findAssignable(members).filter(({ id }) => !work.assignees.includes(id));
  return (
    <>
      {assignees.length > 0 && (
        <ul className={styles.chips}>
          {assignees.map((member) => (
            <li key={member.id}>
              <Avatar who={member} small />
              {member.name}
              {canChange && (
                <button
                  type="button"
                  aria-label={`Take ${member.name} off this ${kind}`}
                  disabled={isSaving}
                  onClick={() => save(() => unassign(member.id))}
                >
                  <CloseIcon />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canChange && others.length > 0 && (
        <div className={styles.change}>
          <Field label={kind === "task" ? "Assign to" : "Assign the subtask to"} hideLabel>
            <select
              value=""
              disabled={isSaving}
              onChange={(event) => {
                const member = event.target.value;
                save(() => assign(member));
              }}
            >
              <option value="" disabled>
                Assign to…
              </option>
              {others.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}
      <Refusal reason={refusal} onClose={clearRefusal} />
    </>
  );
}

/** The members a task or subtask is assigned to, in the order they were. */
export const findAssignees = (work: Pick<Task, "assignees">, members: Member[]) =>
  work.assignees.flatMap((assignee) => members.filter(({ id }) => id === assignee));

/** Who a task can be given to. The Sponsor only looks on, so they aren't offered. */
export const findAssignable = (members: Member[]) => members.filter(({ role }) => role !== "Sponsor");
