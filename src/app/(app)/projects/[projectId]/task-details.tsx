"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Flag } from "@/flags";
import {
  priorities,
  taskStatuses,
  type Bucket,
  type Member,
  type Outcome,
  type Priority,
  type Tag,
  type Task,
  type TaskActivity as Activity,
  type TaskStatus,
} from "@/model";
import { may } from "@/rights";
import { listCountedSubtasks } from "@/subtasks";
import { formatDay } from "@/ui/day";
import { Field } from "@/ui/field";
import { FlagLabel } from "@/ui/flag-label";
import { CloseIcon } from "@/ui/icons";
import { PriorityIcon } from "@/ui/priority-icon";
import { Refusal } from "@/ui/refusal";
import { Tabs } from "@/ui/tabs";
import { addSubtask, claimTask, postNote, updateSubtask, updateTag, updateTask } from "../actions";
import { attempt } from "../attempt";
import { Assignees } from "./assignees";
import { Attachments } from "./attachments";
import type { TaskTab } from "./board/groupings";
import { EditableField, parseNumber } from "./editable-field";
import { StatusCircle } from "./status-circle";
import { Subtasks } from "./subtasks";
import { Tags } from "./tags";
import { emptyDraft, TaskActivity } from "./task-activity";
import styles from "./task-details.module.css";

type TaskDetailsProps = {
  task: Task;
  projectName: string;
  dueDate: string | null;
  activity: Activity;
  flags: Flag[];
  today: string;
  /** The side of it that is open, and where the address of each side leads. */
  tab: TaskTab;
  addressOf: (tab: TaskTab) => string;
  onOpenTab: (address: string) => void;
  members: Member[];
  buckets: Bucket[];
  allTags: Tag[];
  /** Who is looking at it, which decides what they can change. */
  viewer: Member;
  /** Why the last move was refused. */
  moveRefusal: string | null;
  /** Forgets that refusal, and not one that came after it. */
  onCloseMoveRefusal: () => void;
  onMove: (status: TaskStatus) => void;
  onChangeBucket: (bucket: Bucket | null) => void;
  onChangePriority: (priority: Priority) => void;
  /** Whether the address still names this task. Back changes that before the details go. */
  isInAddress: () => boolean;
  onClose: () => void;
  /** An edit that was still being saved when the details closed was refused. */
  onLateRefusal: (reason: string) => void;
};

/**
 * Everything about one task, in a window over the view it was opened from and in the order that Planner has. Each field
 * saves when you leave it. Whoever may not change the task reads it instead.
 */
export function TaskDetails({
  task,
  projectName,
  dueDate,
  activity,
  flags,
  today,
  tab,
  addressOf,
  onOpenTab,
  members,
  buckets,
  allTags,
  viewer,
  moveRefusal,
  onCloseMoveRefusal,
  onMove,
  onChangeBucket,
  onChangePriority,
  isInAddress,
  onClose,
  onLateRefusal,
}: TaskDetailsProps) {
  const [draft, setDraft] = useState(emptyDraft);
  const panel = useRef<HTMLDialogElement>(null);
  useEffect(() => panel.current!.showModal(), []);
  // What was read here doesn't come back on the view behind. Back closes the details without telling the dialog.
  const isClosed = useRef(false);
  const leave = useEffectEvent(() => {
    if (!isClosed.current) onCloseMoveRefusal();
  });
  useEffect(() => () => leave(), []);

  const tabs = [
    { name: "Details", path: addressOf("details") },
    { name: activity.notes > 0 ? `Activity ${activity.notes}` : "Activity", path: addressOf("activity") },
  ];
  const isCompleted = task.status === "Completed";
  const canChange = may(viewer, "change a task", task);
  const canComplete = canChange && !isCompleted && task.status !== "Cancelled";
  const canSetProgress = canChange && !isCompleted && listCountedSubtasks(task).length === 0;
  const settle = async (change: Promise<Outcome<unknown>>) => {
    const reason = await attempt(change);
    isClosed.current ||= !isInAddress();
    if (!reason) onCloseMoveRefusal();
    else if (isClosed.current) onLateRefusal(reason);
    return reason;
  };
  const save = (fields: Parameters<typeof updateTask>[1]) => settle(updateTask(task, fields));
  return (
    <dialog
      ref={panel}
      className={styles.panel}
      data-tab={tab}
      aria-label={task.title}
      onClose={() => {
        isClosed.current = true;
        onCloseMoveRefusal();
        onClose();
      }}
      onPointerDown={(event) => {
        // The shade around the panel belongs to the dialog itself.
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className={styles.content}>
        <header className={styles.header}>
          <span>{projectName}</span>
          <button type="button" aria-label="Close" onClick={() => panel.current!.close()}>
            <CloseIcon />
          </button>
        </header>
        <div className={styles.title}>
          <StatusCircle
            status={task.status}
            complete={canComplete ? { label: "Complete this task", run: () => onMove("Completed") } : null}
          />
          {canChange ? (
            <EditableField label="Title" hideLabel kind="line" value={task.title} save={(title) => save({ title })} />
          ) : (
            <h2>{task.title}</h2>
          )}
        </div>
        <Refusal reason={moveRefusal} onClose={onCloseMoveRefusal} />
        <div className={styles.tabs}>
          <Tabs label="Task views" tabs={tabs} openPath={addressOf(tab)} onOpen={onOpenTab} />
        </div>
        <div className={styles.details} hidden={tab !== "details"}>
          {flags.map((flag) =>
            flag.name === "Blocked" ? (
              <div key={flag.name} className={styles.blocked}>
                <FlagLabel flag={flag} />
                <p>{activity.blockedBy}</p>
              </div>
            ) : (
              <FlagLabel key={flag.name} flag={flag} />
            ),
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
            change={(tag, fields) => settle(updateTag(task.projectId, tag.id, fields))}
          />
          <div className={styles.fields}>
            {canChange && (
              <>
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
                <Field label="Status">
                  <select value={task.status} onChange={(event) => onMove(event.target.value as TaskStatus)}>
                    {taskStatuses.map((status) => (
                      <option key={status}>{status}</option>
                    ))}
                  </select>
                </Field>
                <div className={styles.priority}>
                  <PriorityIcon priority={task.priority} />
                  <Field label="Priority">
                    <select value={task.priority} onChange={(event) => onChangePriority(event.target.value as Priority)}>
                      {priorities.map((priority) => (
                        <option key={priority}>{priority}</option>
                      ))}
                    </select>
                  </Field>
                </div>
                <EditableField
                  label="Duration in days"
                  kind="number"
                  value={String(task.duration)}
                  save={(duration) => save({ duration: parseNumber(duration) })}
                />
                {canSetProgress && (
                  <EditableField
                    label="Progress in %"
                    kind="number"
                    value={String(task.progress)}
                    save={(progress) => save({ progress: parseNumber(progress) })}
                  />
                )}
              </>
            )}
            <dl className={styles.facts}>
              {!canChange && (
                <>
                  {task.bucket && <Fact name="Bucket">{task.bucket.name}</Fact>}
                  <Fact name="Status">{task.status}</Fact>
                  <Fact name="Priority">
                    <PriorityIcon priority={task.priority} />
                    {task.priority}
                  </Fact>
                  <Fact name="Duration">{task.duration === 1 ? "1 day" : `${task.duration} days`}</Fact>
                </>
              )}
              {!canSetProgress && <Fact name="Progress">{task.progress}%</Fact>}
              {dueDate && !task.actualFinish && <Fact name="Due">{formatDay(dueDate)}</Fact>}
              {task.actualStart && <Fact name="Started">{formatDay(task.actualStart)}</Fact>}
              {task.actualFinish && <Fact name="Finished">{formatDay(task.actualFinish)}</Fact>}
            </dl>
          </div>
          {canChange ? (
            <div className={styles.notes}>
              <EditableField label="Notes" kind="text" value={task.notes} save={(notes) => save({ notes })} />
            </div>
          ) : (
            task.notes && <p className={styles.notes}>{task.notes}</p>
          )}
          <Subtasks
            task={task}
            members={members}
            viewer={viewer}
            add={(title, assignee) => settle(addSubtask(task, { title, assignees: assignee ? [assignee] : [] }))}
            change={(subtask, fields) => settle(updateSubtask(task, subtask, fields))}
          />
          <Attachments
            task={task}
            canChange={canChange}
            attach={(file) => save({ attach: [file] })}
            detach={(attachment) => save({ detach: [attachment] })}
          />
        </div>
        {tab === "activity" && (
          <TaskActivity
            task={task}
            lastEntry={activity.lastEntry}
            viewer={viewer}
            today={today}
            draft={draft}
            onDraft={setDraft}
            post={(note) => settle(postNote(task, note))}
          />
        )}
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
