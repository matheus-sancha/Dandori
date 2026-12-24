"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { startTransition, useEffect, useEffectEvent, useRef, useState, type SubmitEvent } from "react";
import { flushSync } from "react-dom";
import { findLate, type Flag } from "@/flags";
import { isMilestone, type Member, type Task } from "@/model";
import { may, mayReview, mayTake } from "@/rights";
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
  SubtasksIcon,
} from "@/ui/icons";
import { Picker } from "@/ui/picker";
import { PriorityIcon } from "@/ui/priority-icon";
import { StatusIcon } from "@/ui/status-icon";
import { tagColor } from "@/ui/tag-color";
import { createTask } from "../../actions";
import { attempt } from "../../attempt";
import { findAssignable, findAssignees } from "../assignees";
import { OpenTask } from "../open-task";
import { People } from "../people";
import { describeWait } from "../review";
import { openInPage } from "../task-address";
import { useProjectTasks, type ProjectView } from "../use-project-tasks";
import { BucketDialog, NewBucket } from "./buckets";
import {
  groupings,
  listColumns,
  readGrouping,
  writeBoardAddress,
  type BoardColumn,
  type Grouping,
} from "./groupings";
import styles from "./board.module.css";

/** A project's tasks as cards, with a column per status, bucket or member. Dragging a card to another column changes that. */
export function Board(view: ProjectView) {
  const { project, buckets, members, viewer } = view;
  const projectTasks = useProjectTasks(view);
  const { dates, activityOf, flagsOf, move } = projectTasks;
  // A milestone isn't work that someone moves along.
  const tasks = projectTasks.tasks.filter((task) => !isMilestone(task));
  /** The card being dragged, and the key of the column it comes from. */
  const [dragged, setDragged] = useState<{ task: Task; from: string } | null>(null);
  const [openBucketId, setOpenBucketId] = useState<string | null>(null);

  // The grouping and the open task are in the address, so that a link can open them and Back closes the task.
  const pathname = usePathname();
  const query = useSearchParams();
  const grouping = readGrouping(query.get("group"));
  const columns = listColumns(grouping, buckets, members, viewer);
  const canManage = may(viewer, "manage the project");
  const openBucket = buckets.find(({ id }) => id === openBucketId);

  return (
    <>
      <OpenTask view={view} tasks={projectTasks} writeAddress={(open) => writeBoardAddress(pathname, { group: grouping, ...open })} />
      <div className={styles.grouping}>
        <Picker
          label="Group by"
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
        </Picker>
      </div>
      <div className={styles.board}>
        {columns.map((column) => (
          <Column
            key={column.key}
            name={column.name}
            member={column.member}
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
                wait={task.status === "In Review" ? describeWait(activityOf(task).inReviewSince, view.today) : null}
                flags={flagsOf(task)}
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
    </>
  );
}

const groupingNames: Record<Grouping, string> = { status: "Status", bucket: "Bucket", priority: "Priority", member: "Member" };

/**
 * With a column per member, whoever may take a free task can also drag it to themselves. With one per status, a reviewer
 * approves a task by dragging it.
 */
const canMove = (task: Task, grouping: Grouping, viewer: Member) =>
  may(viewer, "change a task", task) ||
  (grouping === "status" && mayReview(viewer, task)) ||
  (grouping === "member" && mayTake(viewer, task));

type ColumnProps = {
  name: string;
  /** Whose tasks it holds, when it is about someone. */
  member?: Member;
  /** What can be done with the column itself. */
  menu: React.ReactNode;
  tasks: Task[];
  canDrop: boolean;
  onDrop: () => void;
  cardOf: (task: Task) => React.ReactNode;
  children: React.ReactNode;
};

function Column({ name, member, menu, tasks, canDrop, onDrop, cardOf, children }: ColumnProps) {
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
        {member && <Avatar who={member} small />}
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
  /** How long it has been In Review, in words. */
  wait: string | null;
  /** Most pressing first. The card shows that one, and is also red at the date when the task is late. */
  flags: Flag[];
  canMove: boolean;
  /** The card is being dragged, or no longer is. */
  onDrag: (isDragged: boolean) => void;
};

function Card({ task, address, dueDate, assignees, notes, wait, flags, canMove, onDrag }: CardProps) {
  const [flag] = flags;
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
      onNavigate={openInPage(address)}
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
          {wait && <span className={styles.wait}>{wait}</span>}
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
          <span className={styles.date} data-late={findLate(flags) !== undefined}>
            <span role="img" aria-label={dateName} title={dateName}>
              <CalendarIcon />
            </span>
            {formatDay(dueDate)}
          </span>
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
