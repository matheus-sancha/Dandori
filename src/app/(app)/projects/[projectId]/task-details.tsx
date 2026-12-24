"use client";

import { startTransition, useEffect, useEffectEvent, useRef, useState } from "react";
import { taskStatuses, type Bucket, type Member, type Outcome, type Tag, type Task, type TaskStatus } from "@/model";
import { may } from "@/rights";
import { formatDay } from "@/ui/day";
import { Field } from "@/ui/field";
import { CloseIcon } from "@/ui/icons";
import { Refusal } from "@/ui/refusal";
import { StatusIcon } from "@/ui/status-icon";
import { claimTask, updateTask } from "../actions";
import { attempt } from "../attempt";
import { Assignees } from "./assignees";
import { Attachments } from "./attachments";
import { Tags } from "./tags";
import styles from "./task-details.module.css";

type TaskDetailsProps = {
  task: Task;
  members: Member[];
  buckets: Bucket[];
  allTags: Tag[];
  /** Who is looking at it, which decides what they can change. */
  viewer: Member;
  /** Why the last move was refused. */
  moveRefusal: string | null;
  onMove: (status: TaskStatus) => void;
  onChangeBucket: (bucket: Bucket | null) => void;
  onClose: () => void;
  /** An edit that was still being saved when the details closed was refused. */
  onLateRefusal: (reason: string) => void;
};

/**
 * Everything about one task, on a panel over the view it was opened from. Each field saves when you leave it. Whoever
 * may not change the task reads it instead.
 */
export function TaskDetails({
  task,
  members,
  buckets,
  allTags,
  viewer,
  moveRefusal,
  onMove,
  onChangeBucket,
  onClose,
  onLateRefusal,
}: TaskDetailsProps) {
  const panel = useRef<HTMLDialogElement>(null);
  useEffect(() => panel.current!.showModal(), []);

  const isCompleted = task.status === "Completed";
  const canChange = may(viewer, "change a task", task);
  const settle = async (change: Promise<Outcome<Task>>) => {
    const reason = await attempt(change);
    if (reason && !panel.current?.open) onLateRefusal(reason);
    return reason;
  };
  const save = (fields: Parameters<typeof updateTask>[1]) => settle(updateTask(task, fields));
  return (
    <dialog
      ref={panel}
      className={styles.panel}
      aria-label={task.title}
      onClose={onClose}
      onPointerDown={(event) => {
        // The shade around the panel belongs to the dialog itself.
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className={styles.content}>
        <header className={styles.header}>
          <StatusIcon status={task.status} />
          {canChange ? (
            <select aria-label="Status" value={task.status} onChange={(event) => onMove(event.target.value as TaskStatus)}>
              {taskStatuses.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          ) : (
            <strong>{task.status}</strong>
          )}
          <button type="button" aria-label="Close" onClick={() => panel.current!.close()}>
            <CloseIcon />
          </button>
        </header>
        <Refusal reason={moveRefusal} />
        {canChange ? (
          <>
            <EditableField label="Title" kind="line" value={task.title} save={(title) => save({ title })} />
            <div className={styles.numbers}>
              <EditableField
                label="Duration in days"
                kind="number"
                value={String(task.duration)}
                save={(duration) => save({ duration: parseNumber(duration) })}
              />
              {!isCompleted && (
                <EditableField
                  label="Progress in %"
                  kind="number"
                  value={String(task.progress)}
                  save={(progress) => save({ progress: parseNumber(progress) })}
                />
              )}
            </div>
            {buckets.length > 0 && (
              <Field label="Bucket">
                <select
                  value={task.bucket?.id ?? ""}
                  onChange={(event) => onChangeBucket(buckets.find(({ id }) => id === event.target.value) ?? null)}
                >
                  <option value="">No bucket</option>
                  {buckets.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </>
        ) : (
          <h2>{task.title}</h2>
        )}
        <Assignees
          task={task}
          members={members}
          viewer={viewer}
          assign={(member) => save({ assign: [member] })}
          unassign={(member) => save({ unassign: [member] })}
          take={() => settle(claimTask(task))}
        />
        <Tags
          task={task}
          allTags={allTags}
          canChange={canChange}
          add={(name) => save({ tag: [name] })}
          remove={(name) => save({ untag: [name] })}
        />
        {canChange ? (
          <EditableField label="Notes" kind="text" value={task.notes} save={(notes) => save({ notes })} />
        ) : (
          task.notes && <p className={styles.notes}>{task.notes}</p>
        )}
        <Attachments
          task={task}
          canChange={canChange}
          attach={(file) => save({ attach: [file] })}
          detach={(attachment) => save({ detach: [attachment] })}
        />
        <dl className={styles.facts}>
          {!canChange && task.bucket && <Fact name="Bucket">{task.bucket.name}</Fact>}
          {!canChange && <Fact name="Duration">{task.duration === 1 ? "1 day" : `${task.duration} days`}</Fact>}
          {(isCompleted || !canChange) && <Fact name="Progress">{task.progress}%</Fact>}
          {task.actualStart && <Fact name="Started">{formatDay(task.actualStart)}</Fact>}
          {task.actualFinish && <Fact name="Finished">{formatDay(task.actualFinish)}</Fact>}
        </dl>
      </div>
    </dialog>
  );
}

const Fact = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <div>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </div>
);

/** An empty field isn't the number 0. */
const parseNumber = (text: string) => (text.trim() ? Number(text) : NaN);

type EditableFieldProps = {
  label: string;
  kind: "line" | "number" | "text";
  value: string;
  /** Answers why the new value was refused, or null when it was saved. */
  save: (text: string) => Promise<string | null>;
};

/** A field that saves when the person leaves it, presses Enter in a single line, or closes what it is in. */
function EditableField({ label, kind, value, save }: EditableFieldProps) {
  /** What was typed and isn't saved, or null when the field shows the saved value. */
  const [draft, setDraft] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  /** What was typed last. It is sent once, and again after it was refused. */
  const lastEdit = useRef({ text: value, isSent: true });

  function send() {
    const edit = lastEdit.current;
    if (edit.isSent) return;
    edit.isSent = true;
    startTransition(async () => {
      const reason = await save(edit.text);
      // Something newer was typed since, and what comes of that is what counts.
      if (lastEdit.current !== edit) return;
      edit.isSent = reason === null;
      startTransition(() => {
        setRefusal(reason);
        if (!reason) setDraft(null);
      });
    });
  }

  const sendOnClose = useEffectEvent(send);
  useEffect(() => () => sendOnClose(), []);

  const field = {
    value: draft ?? value,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const text = kind === "line" ? event.target.value.replace(/\s*\n\s*/g, " ") : event.target.value;
      setDraft(text);
      lastEdit.current = { text, isSent: false };
    },
    onBlur: send,
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key !== "Enter" || kind === "text" || event.nativeEvent.isComposing) return;
      event.preventDefault();
      send();
    },
  };
  return (
    <Field label={label} reason={refusal}>
      {kind === "number" ? <input type="number" {...field} /> : <textarea data-kind={kind} rows={1} {...field} />}
    </Field>
  );
}
