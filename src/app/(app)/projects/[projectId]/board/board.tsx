"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { startTransition, useEffect, useEffectEvent, useOptimistic, useRef, useState, type SubmitEvent } from "react";
import { flushSync } from "react-dom";
import { listFlags, type Flag } from "@/flags";
import type { Bucket, Dependency, Member, Outcome, Project, Tag, Task, ActivitySummary } from "@/model";
import { may, mayTake } from "@/rights";
import { scheduleTasks } from "@/schedule";
import { listCountedSubtasks, listOpenSubtasks } from "@/subtasks";
import { Avatar } from "@/ui/avatar";
import { Button } from "@/ui/button";
import { formatDay } from "@/ui/day";
import { Field } from "@/ui/field";
import { FlagLabel } from "@/ui/flag-label";
import {
  AddIcon,
  AttachIcon,
  CalendarIcon,
  ChevronRightIcon,
  CommentIcon,
  MoreIcon,
  PersonAddIcon,
  SubtasksIcon,
} from "@/ui/icons";
import { PriorityIcon } from "@/ui/priority-icon";
import { Refusal } from "@/ui/refusal";
import { StatusIcon } from "@/ui/status-icon";
import { tagColor } from "@/ui/tag-color";
import { createTask, setTaskStatus, updateTask } from "../../actions";
import { attempt } from "../../attempt";
import { findAssignable, findAssignees } from "../assignees";
import { TaskDetails } from "../task-details";
import { BucketDialog, NewBucket } from "./buckets";
import {
  groupings,
  listColumns,
  readGrouping,
  readTaskTab,
  writeBoardAddress,
  type BoardColumn,
  type Grouping,
  type TaskTab,
} from "./groupings";
import styles from "./board.module.css";

type BoardProps = {
  project: Project;
  tasks: Task[];
  dependencies: Dependency[];
  /** By the task's id. */
  activity: Record<string, ActivitySummary>;
  buckets: Bucket[];
  allTags: Tag[];
  members: Member[];
  /** Who is looking at it, which decides what they can change. */
  viewer: Member;
  today: string;
};

/** A project's tasks as cards, with a column per status, bucket or member. Dragging a card to another column changes that. */
export function Board({ project, tasks: savedTasks, dependencies, activity, buckets, allTags, members, viewer, today }: BoardProps) {
  const [tasks, showMove] = useOptimistic(savedTasks, (tasks, { id, ...fields }: Pick<Task, "id"> & Partial<Task>) =>
    tasks.map((task) => (task.id === id ? { ...task, ...fields } : task)),
  );
  /** Why the last change to a task wasn't made, unless the task's own field says it. */
  const [refusal, setRefusal] = useState<{ task: Task; reason: string } | null>(null);
  /** The card being dragged, and the key of the column it comes from. */
  const [dragged, setDragged] = useState<{ task: Task; from: string } | null>(null);
  const [openBucketId, setOpenBucketId] = useState<string | null>(null);

  // The grouping and the open task are in the address, so that a link can open them and Back closes the task.
  const pathname = usePathname();
  const query = useSearchParams();
  const grouping = readGrouping(query.get("group"));
  const openTask = tasks.find(({ id }) => id === query.get("task"));
  const columns = listColumns(grouping, buckets, members, viewer);
  const canManage = may(viewer, "manage the project");
  const openBucket = buckets.find(({ id }) => id === openBucketId);

  // A task that was added a moment ago may not have any yet.
  const activityOf = (task: Task) => activity[task.id] ?? { notes: 0, blockedBy: null, lastDay: today, lastEntry: "0" };
  const linked = new Set(dependencies.flatMap(({ predecessor, successor }) => [predecessor, successor]));
  const flagsOf = (task: Task) =>
    listFlags({ ...task, ...activityOf(task), isLinked: linked.has(task.id) }, project.quietDays, today);
  const dates = scheduleTasks(project, tasks, dependencies, today);

  /** Shows a change to a task at once, and takes it back when it is refused. */
  const move = (task: Task, fields: Partial<Task>, save: (task: Task) => Promise<Outcome<Task>>) =>
    startTransition(async () => {
      showMove({ id: task.id, ...fields });
      const reason = await attempt(save(task));
      startTransition(() => setRefusal(reason ? { task, reason } : null));
    });

  return (
    <>
      {refusal && !openTask && (
        <div className={styles.refusal}>
          <Refusal reason={`${refusal.task.title}: ${refusal.reason}`} onClose={() => setRefusal(null)} />
        </div>
      )}
      <label className={styles.grouping}>
        Group by
        <select
          value={grouping}
          onChange={(event) => {
            const group = event.target.value as Grouping;
            window.history.replaceState(null, "", writeBoardAddress(pathname, { group }));
          }}
        >
          {groupings.map((grouping) => (
            <option key={grouping} value={grouping}>
              {groupingNames[grouping]}
            </option>
          ))}
        </select>
      </label>
      <div className={styles.board}>
        {columns.map((column) => (
          <Column
            key={column.key}
            name={column.name}
            menu={
              canManage &&
              column.bucket && (
                <button
                  type="button"
                  className={styles.menu}
                  aria-label={`Change the bucket ${column.name}`}
                  onClick={() => setOpenBucketId(column.key)}
                >
                  <MoreIcon />
                </button>
              )
            }
            tasks={tasks.filter(column.holds)}
            // Another column can hold the task too, and dropping it there has to say why it can't move.
            canDrop={dragged !== null && dragged.from !== column.key}
            onDrop={() => {
              if (dragged) move(dragged.task, column.shows, column.take);
              // The card leaves its column at once, and then Chrome doesn't say that the drag ended.
              setDragged(null);
            }}
            cardOf={(task) => (
              <Card
                key={task.id}
                task={task}
                address={writeBoardAddress(pathname, { group: grouping, task: task.id })}
                dueDate={dates.get(task.id)?.finish}
                assignees={findAssignees(task, members)}
                notes={activityOf(task).notes}
                flag={flagsOf(task)[0]}
                canMove={canMove(task, grouping, viewer)}
                onDrag={(isDragged) => setDragged(isDragged ? { task, from: column.key } : null)}
              />
            )}
          >
            {column.start && may(viewer, "add tasks") && (
              <NewTask projectId={project.id} members={members} start={column.start} />
            )}
          </Column>
        ))}
        {grouping === "bucket" && canManage && <NewBucket projectId={project.id} />}
      </div>
      {openBucket && (
        // Outside the columns, because Chrome lets go of an open dialog that moves along with its column.
        <BucketDialog
          key={openBucket.id}
          projectId={project.id}
          bucket={openBucket}
          position={buckets.indexOf(openBucket) + 1}
          isLast={openBucket === buckets.at(-1)}
          onClose={() => setOpenBucketId(null)}
        />
      )}
      {openTask && (
        <TaskDetails
          key={openTask.id}
          task={openTask}
          projectName={project.name}
          dates={dates.get(openTask.id)}
          tasks={tasks}
          dependencies={dependencies}
          activity={activityOf(openTask)}
          flags={flagsOf(openTask)}
          today={today}
          tab={readTaskTab(query.get("tab"))}
          addressOf={(tab: TaskTab) => writeBoardAddress(pathname, { group: grouping, task: openTask.id, tab })}
          addressOfTask={(task) => writeBoardAddress(pathname, { group: grouping, task })}
          onOpenTab={(address) => window.history.replaceState(null, "", address)}
          members={members}
          buckets={buckets}
          allTags={allTags}
          viewer={viewer}
          moveRefusal={refusal?.task.id === openTask.id ? refusal.reason : null}
          onCloseMoveRefusal={() => setRefusal((latest) => (latest === refusal && latest?.task.id === openTask.id ? null : latest))}
          onMove={(status) => move(openTask, { status }, (task) => setTaskStatus(task, status))}
          onChangeBucket={(bucket) => move(openTask, { bucket }, (task) => updateTask(task, { bucket: bucket?.id ?? null }))}
          onChangePriority={(priority) => move(openTask, { priority }, (task) => updateTask(task, { priority }))}
          isInAddress={() => new URLSearchParams(window.location.search).get("task") === openTask.id}
          onClose={() => window.history.replaceState(null, "", writeBoardAddress(pathname, { group: grouping }))}
          onLateRefusal={(reason) => setRefusal({ task: openTask, reason })}
        />
      )}
    </>
  );
}

const groupingNames: Record<Grouping, string> = { status: "Status", bucket: "Bucket", priority: "Priority", member: "Member" };

/** Whoever may take a free task can also drag it to themselves, on the Board with a column per member. */
const canMove = (task: Task, grouping: Grouping, viewer: Member) =>
  may(viewer, "change a task", task) ||
  (grouping === "member" && mayTake(viewer, task));

type ColumnProps = {
  name: string;
  /** What can be done with the column itself. */
  menu: React.ReactNode;
  tasks: Task[];
  canDrop: boolean;
  onDrop: () => void;
  cardOf: (task: Task) => React.ReactNode;
  children: React.ReactNode;
};

function Column({ name, menu, tasks, canDrop, onDrop, cardOf, children }: ColumnProps) {
  const [isOver, setIsOver] = useState(false);
  const completed = tasks.filter(({ status }) => status === "Completed");
  return (
    <section
      className={styles.column}
      aria-label={name}
      data-over={canDrop && isOver}
      onDragOver={(event) => {
        if (!canDrop) return;
        event.preventDefault();
        setIsOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setIsOver(false);
        onDrop();
      }}
    >
      <header>
        <h2>{name}</h2>
        {tasks.length > 0 && <span className={styles.count}>{tasks.length}</span>}
        {menu}
      </header>
      {children}
      {tasks.filter((task) => !completed.includes(task)).map(cardOf)}
      {completed.length > 0 && (
        <details className={styles.fold}>
          <summary>
            <ChevronRightIcon />
            Completed tasks
          </summary>
          {completed.map(cardOf)}
        </details>
      )}
    </section>
  );
}

type CardProps = {
  task: Task;
  /** The Board with this task open. */
  address: string;
  /** A Cancelled task has none. */
  dueDate?: string;
  assignees: Member[];
  /** How many notes were posted on it. */
  notes: number;
  /** The most pressing one, if it has any. */
  flag?: Flag;
  canMove: boolean;
  /** The card is being dragged, or no longer is. */
  onDrag: (isDragged: boolean) => void;
};

function Card({ task, address, dueDate, assignees, notes, flag, canMove, onDrag }: CardProps) {
  const dateName = task.actualFinish ? "Finished" : "Due";
  return (
    <Link
      href={address}
      prefetch={false}
      className={styles.card}
      data-status={task.status}
      // A link can be dragged unless it says otherwise.
      draggable={canMove}
      onDragStart={() => onDrag(true)}
      onDragEnd={() => onDrag(false)}
      onNavigate={(event) => {
        // The task is already here, so there is nothing to fetch.
        event.preventDefault();
        window.history.pushState(null, "", address);
      }}
    >
      {task.tags.length > 0 && (
        <span className={styles.tags}>
          {task.tags.map(({ id, name, color }) => (
            <span key={id} style={tagColor(color)}>{name}</span>
          ))}
        </span>
      )}
      <span className={styles.body}>
        <StatusIcon status={task.status} />
        <span>
          <span className={styles.title}>{task.title}</span>
          {flag && (
            <span className={styles.flag}>
              <FlagLabel flag={flag} />
            </span>
          )}
          <span className={styles.facts}>
            <span>{task.duration === 1 ? "1 day" : `${task.duration} days`}</span>
            {task.status !== "Completed" && task.progress > 0 && <span>{task.progress}%</span>}
            <SubtaskCount task={task} />
            <FileCount count={task.attachments.length} />
            <NoteCount count={notes} />
          </span>
          <OpenSubtasks task={task} />
        </span>
      </span>
      <span className={styles.footer}>
        {(task.priority === "Urgent" || task.priority === "Important") && (
          <span role="img" aria-label={task.priority} title={task.priority}>
            <PriorityIcon priority={task.priority} />
          </span>
        )}
        {dueDate && (
          <>
            <span role="img" aria-label={dateName} title={dateName}>
              <CalendarIcon />
            </span>
            {formatDay(dueDate)}
          </>
        )}
        <People assignees={assignees} />
      </span>
    </Link>
  );
}

/** How many subtasks a card names. */
const mostSubtasks = 3;

function OpenSubtasks({ task }: { task: Task }) {
  const open = listOpenSubtasks(task);
  return (
    open.length > 0 && (
      <span className={styles.subtasks}>
        {open.slice(0, mostSubtasks).map(({ id, title, status }) => (
          <span key={id}>
            <StatusIcon status={status} />
            {title}
          </span>
        ))}
        {open.length > mostSubtasks && <span>+{open.length - mostSubtasks} more</span>}
      </span>
    )
  );
}

function SubtaskCount({ task }: { task: Task }) {
  const counted = listCountedSubtasks(task);
  const done = counted.length - listOpenSubtasks(task).length;
  const label = `${done} of ${counted.length} subtasks completed`;
  return (
    counted.length > 0 && (
      <span className={styles.fact} role="img" aria-label={label} title={label}>
        <SubtasksIcon />
        {done}/{counted.length}
      </span>
    )
  );
}

function FileCount({ count }: { count: number }) {
  const label = count === 1 ? "1 file" : `${count} files`;
  return (
    count > 0 && (
      <span className={styles.fact} role="img" aria-label={label} title={label}>
        <AttachIcon />
        {count}
      </span>
    )
  );
}

function NoteCount({ count }: { count: number }) {
  const label = count === 1 ? "1 note posted" : `${count} notes posted`;
  return (
    count > 0 && (
      <span className={styles.fact} role="img" aria-label={label} title={label}>
        <CommentIcon />
        {count}
      </span>
    )
  );
}

/** As many people as fit beside the date. */
const mostPeople = 4;

/** Who a card's task is assigned to, or a sign that nobody holds it. */
function People({ assignees }: { assignees: Member[] }) {
  const names = assignees.map(({ name }) => name).join(", ");
  const label = names ? `Assigned to ${names}` : "Not assigned";
  // The last place says how many more there are.
  const shown = assignees.length > mostPeople ? assignees.slice(0, mostPeople - 1) : assignees;
  return (
    <span className={styles.people} role="img" aria-label={label} title={label}>
      {shown.map(({ id, name }) => (
        <Avatar key={id} name={name} small />
      ))}
      {assignees.length > shown.length && <span>+{assignees.length - shown.length}</span>}
      {assignees.length === 0 && <PersonAddIcon />}
    </span>
  );
}

type NewTaskProps = {
  projectId: string;
  members: Member[];
  /** What puts the task in the column it is added to. */
  start: NonNullable<BoardColumn["start"]>;
};

/** A button that turns into a field for a title, and stays open to add one task after another. */
function NewTask({ projectId, members, start }: NewTaskProps) {
  const [isOpen, setIsOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState(start.assignee ?? "");
  const [refusal, setRefusal] = useState<string | null>(null);

  function add(event: SubmitEvent) {
    event.preventDefault();
    // Emptied at once, so that the next title can be typed while this one is saved.
    setTitle("");
    startTransition(async () => {
      const { bucket, priority } = start;
      const reason = await attempt(createTask(projectId, { title, assignees: assignee ? [assignee] : [], bucket, priority }));
      startTransition(() => {
        setRefusal(reason);
        if (!reason) return;
        setTitle((next) => next || title);
        // It may have been closed while the task was being saved.
        setIsOpen(true);
      });
    });
  }

  function close() {
    setAssignee(start.assignee ?? "");
    setIsOpen(false);
  }

  function giveUp() {
    setTitle("");
    setRefusal(null);
    flushSync(close);
    button.current?.focus();
  }

  // Closing it moves the cards up, so it waits for the whole click. On blur, a pressed card would slip away.
  const closeWhenEmpty = useEffectEvent((event: MouseEvent) => {
    if (!title && !refusal && !form.current?.contains(event.target as Node)) close();
  });
  useEffect(() => {
    if (!isOpen) return;
    const onClick = (event: MouseEvent) => closeWhenEmpty(event);
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [isOpen]);

  if (!isOpen) {
    return (
      <button ref={button} type="button" className={styles.addTask} onClick={() => setIsOpen(true)}>
        <AddIcon />
        Add task
      </button>
    );
  }
  return (
    <form
      ref={form}
      className={styles.newTask}
      onSubmit={add}
      onKeyDown={(event) => event.key === "Escape" && giveUp()}
    >
      <Field label="Title of the new task" hideLabel refusal={{ reason: refusal, onClose: () => setRefusal(null) }}>
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Name the task"
          autoComplete="off"
          autoFocus
          required
        />
      </Field>
      <Field label="Assign the new task to" hideLabel>
        <select value={assignee} onChange={(event) => setAssignee(event.target.value)}>
          <option value="">Assign to nobody yet</option>
          {findAssignable(members).map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </Field>
      <Button primary>Add task</Button>
    </form>
  );
}
