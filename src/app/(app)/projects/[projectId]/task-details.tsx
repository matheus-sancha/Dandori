"use client";

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import type { Flag } from "@/flags";
import {
  isInPlan,
  isMilestone,
  priorities,
  taskStatuses,
  type ActivitySummary,
  type Bucket,
  type Dependency,
  type Goal,
  type Member,
  type Outcome,
  type Priority,
  type Sprint,
  type Tag,
  type Task, TeamRepo,
  type TaskStatus,
} from "@/model";
import { may } from "@/rights";
import { hasStarted, type TaskDates } from "@/schedule";
import { listCountedSubtasks } from "@/subtasks";
import { Avatar, nameWithOwner } from "@/ui/avatar";
import { formatDay } from "@/ui/day";
import { Field } from "@/ui/field";
import { FlagLabel } from "@/ui/flag-label";
import { CloseIcon } from "@/ui/icons";
import { PriorityIcon } from "@/ui/priority-icon";
import { Refusal } from "@/ui/refusal";
import { TaskIcon } from "@/ui/status-icon";
import { Tabs } from "@/ui/tabs";
import {
  addDependency,
  addSubtask,
  changeRecurrence,
  claimTask,
  correctActualDates,
  deleteTask,
  makeRecurring,
  postNote,
  removeDependency,
  stopRecurrence,
  updateDependency,
  updateSubtask,
  updateTag,
  updateTask,
} from "../actions";
import { attempt } from "../attempt";
import { Assignees, findAssignable } from "./assignees";
import { Attachments } from "./attachments";
import { BuildAndReview } from "./build-and-review";
import type { CircleClick } from "./complete";
import { DeleteTask } from "./delete-task";
import { EditableField, parseNumber } from "./editable-field";
import { Fact } from "./fact";
import { GitHubLinks } from "./github-links";
import { LinkedTasks } from "./linked-tasks";
import { MilestoneFields, MilestoneGoals } from "./milestone-details";
import { Repeats } from "./repeats";
import { Review } from "./review";
import { StatusCircle } from "./status-circle";
import { Subtasks } from "./subtasks";
import { Tags } from "./tags";
import { emptyDraft, TaskActivity } from "./task-activity";
import type { TaskTab } from "./task-address";
import styles from "./task-details.module.css";

type TaskDetailsProps = {
  task: Task;
  projectName: string;
  /** The GitHub repos that the project is about. */
  repos: string[];
  /** When it starts and finishes. A Cancelled task has no dates. */
  dates?: TaskDates;
  /** Every task of the project and the links between them. */
  tasks: Task[];
  dependencies: Dependency[];
  /** Those that it reaches, when it is a milestone. */
  goals: Goal[];
  activity: ActivitySummary;
  flags: Flag[];
  today: string;
  /** The side of it that is open, and where the address of each side leads. */
  tab: TaskTab;
  addressOf: (tab: TaskTab) => string;
  onOpenTab: (address: string) => void;
  /** Where the address of another task leads. */
  addressOfTask: (task: string) => string;
  members: Member[];
  buckets: Bucket[];
  sprints: Sprint[];
  allTags: Tag[];
  /** Who is looking at it, which decides what they can change. */
  viewer: Member;
  /** The repos on GitHub that the viewer's own team builds in. */
  teamRepos: TeamRepo[];
  /** Why the last move was refused. */
  moveRefusal: string | null;
  /** Forgets that refusal, and not one that came after it. */
  onCloseMoveRefusal: () => void;
  /** What a click on its circle does. */
  click: CircleClick | null;
  onMove: (status: TaskStatus) => void;
  onHandOver: () => void;
  onApprove: () => void;
  onSendBack: () => void;
  onChangeReviewer: (reviewer: string | null) => void;
  onChangeBucket: (bucket: Bucket | null) => void;
  onChangeSprint: (sprint: Sprint | null) => void;
  onChangePriority: (priority: Priority) => void;
  /** Whether it has its own place beside the view, instead of a window over it. */
  isBeside: boolean;
  /** Whether the address still leads to this task. Back changes that before the details go. */
  isOpen: () => boolean;
  onClose: () => void;
  /** An edit that was still being saved when the details closed was refused. */
  onLateRefusal: (reason: string) => void;
};

/**
 * Everything about one task, in a window over the view it was opened from or in a place beside it, and in the order that
 * Planner has. Each field saves when you leave it. Whoever may not change the task reads it instead. A milestone leaves
 * out what only fits work.
 */
export function TaskDetails({
  task,
  projectName,
  repos,
  dates,
  tasks,
  dependencies,
  goals,
  activity,
  flags,
  today,
  tab,
  addressOf,
  onOpenTab,
  addressOfTask,
  members,
  buckets,
  sprints,
  allTags,
  viewer,
  teamRepos,
  moveRefusal,
  onCloseMoveRefusal,
  click,
  onMove,
  onHandOver,
  onApprove,
  onSendBack,
  onChangeReviewer,
  onChangeBucket,
  onChangeSprint,
  onChangePriority,
  isBeside,
  isOpen,
  onClose,
  onLateRefusal,
}: TaskDetailsProps) {
  const [draft, setDraft] = useState(emptyDraft);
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
  const canPlan = may(viewer, "change the plan");
  const canPickReviewer = may(viewer, "pick a reviewer");
  const possibleReviewers = findAssignable(members).filter(({ id }) => !task.assignees.includes(id));
  const reviewer = members.find(({ id }) => id === task.reviewer);
  const canCorrect = canPlan && task.status !== "Not Started";
  const isStarted = hasStarted(task);
  const canSetProgress = canChange && !isCompleted && listCountedSubtasks(task).length === 0;
  const settle = async (change: Promise<Outcome<unknown>>) => {
    const reason = await attempt(change);
    isClosed.current ||= !isOpen();
    if (!reason) onCloseMoveRefusal();
    else if (isClosed.current) onLateRefusal(reason);
    return reason;
  };
  const save = (fields: Parameters<typeof updateTask>[1]) => settle(updateTask(task, fields));
  const remove = async () => {
    const reason = await settle(deleteTask(task));
    // Someone can have opened another task by then.
    if (!reason && isOpen()) onClose();
    return reason;
  };
  const correct = (dates: Parameters<typeof correctActualDates>[1]) => settle(correctActualDates(task, dates));
  return (
    <Surround
      isBeside={isBeside}
      title={task.title}
      tab={tab}
      onClose={() => {
        isClosed.current = true;
        onCloseMoveRefusal();
        onClose();
      }}
    >
      <div className={styles.content}>
        <header className={styles.header}>
          <span>{projectName}</span>
          {!isBeside && (
            <button type="button" aria-label="Close" onClick={(event) => event.currentTarget.closest("dialog")!.close()}>
              <CloseIcon />
            </button>
          )}
        </header>
        <div className={styles.title}>
          {isMilestone(task) ? (
            <span className={styles.milestone}>
              <TaskIcon task={task} />
            </span>
          ) : (
            <StatusCircle
              status={task.status}
              name="this task"
              click={click}
            />
          )}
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
          <Review
            task={task}
            members={members}
            viewer={viewer}
            since={activity.inReviewSince}
            today={today}
            onHandOver={onHandOver}
            onApprove={onApprove}
            onSendBack={onSendBack}
          />
          <BuildAndReview task={task} teamRepos={teamRepos} />
          {!isMilestone(task) && (
            <Assignees
              task={task}
              members={members}
              viewer={viewer}
              assign={(member) => save({ assign: [member] })}
              unassign={(member) => save({ unassign: [member] })}
              take={() => settle(claimTask(task))}
            />
          )}
          <Tags
            task={task}
            allTags={allTags}
            canChange={canChange}
            add={(name) => save({ tag: [name] })}
            remove={(name) => save({ untag: [name] })}
            change={(tag, fields) => settle(updateTag(task.projectId, tag.id, fields))}
          />
          {isMilestone(task) ? (
            <MilestoneFields
              milestone={task}
              dates={dates}
              isLedTo={dependencies.some(({ successor }) => successor === task.id)}
              canChange={canPlan}
              onMove={onMove}
              setDeadline={(deadline) => save({ deadline })}
              correctDay={(actualFinish) => correct({ actualFinish })}
            />
          ) : (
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
                  {sprints.length > 0 && isInPlan(task) && (
                    <Field label="Sprint">
                      <select
                        value={task.sprint?.id ?? ""}
                        onChange={(event) => onChangeSprint(sprints.find(({ id }) => id === event.target.value) ?? null)}
                      >
                        <option value="">No sprint</option>
                        {sprints.map(({ id, name }) => (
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
                  {canPickReviewer && possibleReviewers.length > 0 && (
                    <div className={styles.pictured} title={reviewer && nameWithOwner(reviewer)}>
                      {reviewer && <Avatar who={reviewer} small />}
                      <Field label="Reviewer">
                        <select value={task.reviewer ?? ""} onChange={(event) => onChangeReviewer(event.target.value || null)}>
                          <option value="">No reviewer</option>
                          {possibleReviewers.map(({ id, name }) => (
                            <option key={id} value={id}>
                              {name}
                            </option>
                          ))}
                        </select>
                      </Field>
                    </div>
                  )}
                  <div className={styles.pictured}>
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
                  {isInPlan(task) && (
                    <>
                      <EditableField
                        label="Earliest start"
                        kind="date"
                        value={task.earliestStart ?? ""}
                        save={(earliestStart) => save({ earliestStart: earliestStart || null })}
                      />
                      <EditableField
                        label="Deadline"
                        kind="date"
                        value={task.deadline ?? ""}
                        save={(deadline) => save({ deadline: deadline || null })}
                      />
                    </>
                  )}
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
              {canCorrect && (
                <EditableField
                  label="Started"
                  kind="date"
                  value={task.actualStart ?? ""}
                  save={(actualStart) => correct({ actualStart })}
                />
              )}
              {canCorrect && task.actualFinish && (
                <EditableField label="Finished" kind="date" value={task.actualFinish} save={(actualFinish) => correct({ actualFinish })} />
              )}
              <dl className={styles.facts}>
                {!canChange && (
                  <>
                    {task.bucket && <Fact name="Bucket">{task.bucket.name}</Fact>}
                    {task.sprint && <Fact name="Sprint">{task.sprint.name}</Fact>}
                    <Fact name="Status">{task.status}</Fact>
                    <Fact name="Priority">
                      <PriorityIcon priority={task.priority} />
                      {task.priority}
                    </Fact>
                    <Fact name="Duration">{task.duration === 1 ? "1 day" : `${task.duration} days`}</Fact>
                    {task.earliestStart && <Fact name="Earliest start">{formatDay(task.earliestStart)}</Fact>}
                    {task.deadline && <Fact name="Deadline">{formatDay(task.deadline)}</Fact>}
                  </>
                )}
                {!canPickReviewer && reviewer && (
                  <Fact name="Reviewer">
                    <Avatar who={reviewer} small />
                    {reviewer.name}
                  </Fact>
                )}
                {!canSetProgress && <Fact name="Progress">{task.progress}%</Fact>}
                {dates && !isStarted && !task.actualFinish && <Fact name="Starts">{formatDay(dates.start)}</Fact>}
                {!canCorrect && isStarted && <Fact name="Started">{formatDay(task.actualStart!)}</Fact>}
                {dates && !task.actualFinish && <Fact name="Due">{formatDay(dates.finish)}</Fact>}
                {!canCorrect && task.actualFinish && <Fact name="Finished">{formatDay(task.actualFinish)}</Fact>}
              </dl>
            </div>
          )}
          {!isMilestone(task) && (
            <Repeats
              task={task}
              dates={dates}
              isLinked={dependencies.some(({ predecessor, successor }) => predecessor === task.id || successor === task.id)}
              viewer={viewer}
              today={today}
              make={(recurrence) => settle(makeRecurring(task, recurrence))}
              change={(recurrence) => settle(changeRecurrence(task, recurrence))}
              stop={() => settle(stopRecurrence(task))}
            />
          )}
          {canChange ? (
            <div className={styles.notes}>
              <EditableField label="Notes" kind="text" value={task.notes} save={(notes) => save({ notes })} />
            </div>
          ) : (
            task.notes && <p className={styles.notes}>{task.notes}</p>
          )}
          {isMilestone(task) ? (
            <MilestoneGoals goals={goals} />
          ) : (
            <Subtasks
              task={task}
              members={members}
              viewer={viewer}
              dates={dates}
              add={(title, assignee) => settle(addSubtask(task, { title, assignees: assignee ? [assignee] : [] }))}
              change={(subtask, fields) => settle(updateSubtask(task, subtask, fields))}
            />
          )}
          <LinkedTasks
            task={task}
            tasks={tasks}
            dependencies={dependencies}
            canChange={canPlan}
            addressOf={addressOfTask}
            add={(link) => settle(addDependency(task.projectId, link))}
            change={(link, fields) => settle(updateDependency(task.projectId, link, fields))}
            remove={(link) => settle(removeDependency(task.projectId, link))}
          />
          <Attachments
            task={task}
            canChange={canChange}
            attach={(file) => save({ attach: [file] })}
            detach={(attachment) => save({ detach: [attachment] })}
          />
          <GitHubLinks
            task={task}
            canChange={canChange}
            repos={repos}
            add={(address) => save({ linkGithub: [address] })}
            remove={(link) => save({ unlinkGithub: [link] })}
          />
          {may(viewer, "delete tasks") && <DeleteTask task={task} tasks={tasks} remove={remove} />}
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
    </Surround>
  );
}

type SurroundProps = Pick<TaskDetailsProps, "isBeside" | "tab" | "onClose"> & { title: string; children: ReactNode };

/** The window that a task opens in, or its place beside the view, which has nothing to close. */
function Surround({ isBeside, title, tab, onClose, children }: SurroundProps) {
  const panel = useRef<HTMLDialogElement>(null);
  useEffect(() => panel.current?.showModal(), [isBeside]);
  if (isBeside) {
    return (
      <section className={styles.beside} data-tab={tab} aria-label={title}>
        {children}
      </section>
    );
  }
  return (
    <dialog
      ref={panel}
      className={styles.panel}
      data-tab={tab}
      aria-label={title}
      onClose={(event) => {
        // A question that is asked in the window closes on its own.
        if (event.target === event.currentTarget) onClose();
      }}
      onPointerDown={(event) => {
        // The shade around the panel belongs to the dialog itself.
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      {children}
    </dialog>
  );
}
