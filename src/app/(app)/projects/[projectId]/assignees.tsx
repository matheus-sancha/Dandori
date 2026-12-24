"use client";

import { useState, useTransition } from "react";
import type { Member, Task } from "@/model";
import { may } from "@/rights";
import { Avatar } from "@/ui/avatar";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { CloseIcon } from "@/ui/icons";
import { Refusal } from "@/ui/refusal";
import styles from "./assignees.module.css";

type AssigneesProps = {
  task: Task;
  members: Member[];
  viewer: Member;
  /** Both answer why it was refused, or null when it was saved. */
  assign: (assignees: string[]) => Promise<string | null>;
  take: () => Promise<string | null>;
};

/** Who a task is assigned to, with what the viewer may change about it. */
export function Assignees({ task, members, viewer, assign, take }: AssigneesProps) {
  const [isSaving, startSaving] = useTransition();
  const [refusal, setRefusal] = useState<string | null>(null);
  const save = (change: () => Promise<string | null>) =>
    startSaving(async () => {
      const reason = await change();
      startSaving(() => setRefusal(reason));
    });

  const canChange = may(viewer, "change a task", task);
  const assignees = findAssignees(task, members);
  const others = findAssignable(members).filter(({ id }) => !task.assignees.includes(id));
  return (
    <section className={styles.assignees} aria-label="Assigned to">
      <h3>Assigned to</h3>
      {assignees.length > 0 ? (
        <ul>
          {assignees.map(({ id, name }) => (
            <li key={id}>
              <Avatar name={name} small />
              {name}
              {canChange && (
                <button
                  type="button"
                  aria-label={`Take ${name} off this task`}
                  disabled={isSaving}
                  onClick={() => save(() => assign(task.assignees.filter((assignee) => assignee !== id)))}
                >
                  <CloseIcon />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>Nobody yet</p>
      )}
      <div className={styles.change}>
        {canChange && others.length > 0 && (
          <Field label="Assign to" hideLabel>
            <select
              value=""
              disabled={isSaving}
              onChange={(event) => {
                const assignee = event.target.value;
                save(() => assign([...task.assignees, assignee]));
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
        )}
        {assignees.length === 0 && may(viewer, "take a task") && (
          <Button type="button" disabled={isSaving} onClick={() => save(take)}>
            Take this task
          </Button>
        )}
      </div>
      <Refusal reason={refusal} />
    </section>
  );
}

/** The members a task is assigned to, in the order they were. */
export const findAssignees = (task: Task, members: Member[]) =>
  task.assignees.flatMap((assignee) => members.filter(({ id }) => id === assignee));

/** Who a task can be given to. The Sponsor only looks on, so they aren't offered. */
export const findAssignable = (members: Member[]) => members.filter(({ role }) => role !== "Sponsor");
