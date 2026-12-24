"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { startTransition, useEffect, useEffectEvent, useOptimistic, useRef, useState, type SubmitEvent } from "react";
import { flushSync } from "react-dom";
import { taskStatuses, type Member, type Project, type Task, type TaskStatus } from "@/model";
import { may } from "@/rights";
import { findDueDate } from "@/schedule";
import { Avatar } from "@/ui/avatar";
import { Button } from "@/ui/button";
import { formatDay } from "@/ui/day";
import { Field } from "@/ui/field";
import { AddIcon, CalendarIcon, ChevronRightIcon, PersonAddIcon } from "@/ui/icons";
import { Refusal } from "@/ui/refusal";
import { StatusIcon } from "@/ui/status-icon";
import { createTask, setTaskStatus } from "../../actions";
import { attempt } from "../../attempt";
import { findAssignable, findAssignees } from "../assignees";
import { TaskDetails } from "../task-details";
import styles from "./board.module.css";

type BoardProps = {
  project: Project;
  tasks: Task[];
  members: Member[];
  /** Who is looking at it, which decides what they can change. */
  viewer: Member;
  today: string;
};

/** A project's tasks as cards, in one column per status. Dragging a card to another column changes its status. */
export function Board({ project, tasks: savedTasks, members, viewer, today }: BoardProps) {
  const [tasks, showMove] = useOptimistic(savedTasks, (tasks, { id, status }: Pick<Task, "id" | "status">) =>
    tasks.map((task) => (task.id === id ? { ...task, status } : task)),
  );
  /** Why the last change to a task wasn't made, unless the task's own field says it. */
  const [refusal, setRefusal] = useState<{ task: Task; reason: string } | null>(null);
  const [draggedTask, setDraggedTask] = useState<Task | null>(null);

  // The open task is in the address, so that a link can open it and Back closes it.
  const pathname = usePathname();
  const openTaskId = useSearchParams().get("task");
  const openTask = tasks.find(({ id }) => id === openTaskId);

  const move = (task: Task, status: TaskStatus) =>
    startTransition(async () => {
      showMove({ id: task.id, status });
      const reason = await attempt(setTaskStatus(task, status));
      startTransition(() => setRefusal(reason ? { task, reason } : null));
    });

  return (
    <>
      {refusal && !openTask && (
        <div className={styles.refusal}>
          <Refusal reason={`${refusal.task.title}: ${refusal.reason}`} />
        </div>
      )}
      <div className={styles.board}>
        {taskStatuses.map((status) => (
          <Column
            key={status}
            status={status}
            tasks={tasks.filter((task) => task.status === status)}
            canDrop={draggedTask !== null && draggedTask.status !== status}
            onDrop={() => {
              if (draggedTask) move(draggedTask, status);
              // The card leaves its column at once, and then Chrome doesn't say that the drag ended.
              setDraggedTask(null);
            }}
            cardOf={(task) => (
              <Card
                key={task.id}
                task={task}
                dueDate={findDueDate(task, project.startDate, today)}
                assignees={findAssignees(task, members)}
                canMove={may(viewer, "change a task", task)}
                onDrag={setDraggedTask}
              />
            )}
          >
            {status === "Not Started" && may(viewer, "add tasks") && <NewTask projectId={project.id} members={members} />}
          </Column>
        ))}
      </div>
      {openTask && (
        <TaskDetails
          key={openTask.id}
          task={openTask}
          members={members}
          viewer={viewer}
          moveRefusal={refusal?.task.id === openTask.id ? refusal.reason : null}
          onMove={(status) => move(openTask, status)}
          onClose={() => window.history.replaceState(null, "", pathname)}
          onLateRefusal={(reason) => setRefusal({ task: openTask, reason })}
        />
      )}
    </>
  );
}

type ColumnProps = {
  status: TaskStatus;
  tasks: Task[];
  canDrop: boolean;
  onDrop: () => void;
  cardOf: (task: Task) => React.ReactNode;
  children: React.ReactNode;
};

function Column({ status, tasks, canDrop, onDrop, cardOf, children }: ColumnProps) {
  const [isOver, setIsOver] = useState(false);
  const cards = tasks.map(cardOf);
  return (
    <section
      className={styles.column}
      aria-label={status}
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
        <h2>{status}</h2>
        {tasks.length > 0 && <span className={styles.count}>{tasks.length}</span>}
      </header>
      {children}
      {status === "Completed" && cards.length > 0 ? (
        <details className={styles.fold}>
          <summary>
            <ChevronRightIcon />
            Completed tasks
          </summary>
          {cards}
        </details>
      ) : (
        cards
      )}
    </section>
  );
}

type CardProps = {
  task: Task;
  dueDate: string | null;
  assignees: Member[];
  canMove: boolean;
  /** The card is being dragged, or no longer is. */
  onDrag: (task: Task | null) => void;
};

function Card({ task, dueDate, assignees, canMove, onDrag }: CardProps) {
  const address = `${usePathname()}?task=${task.id}`;
  const dateName = task.actualFinish ? "Finished" : "Due";
  return (
    <Link
      href={address}
      prefetch={false}
      className={styles.card}
      data-status={task.status}
      // A link can be dragged unless it says otherwise.
      draggable={canMove}
      onDragStart={() => onDrag(task)}
      onDragEnd={() => onDrag(null)}
      onNavigate={(event) => {
        // The task is already here, so there is nothing to fetch.
        event.preventDefault();
        window.history.pushState(null, "", address);
      }}
    >
      <span className={styles.body}>
        <StatusIcon status={task.status} />
        <span>
          <span className={styles.title}>{task.title}</span>
          <span className={styles.facts}>
            <span>{task.duration === 1 ? "1 day" : `${task.duration} days`}</span>
            {task.status !== "Completed" && task.progress > 0 && <span>{task.progress}%</span>}
          </span>
        </span>
      </span>
      <span className={styles.footer}>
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

/** A button that turns into a field for a title, and stays open to add one task after another. */
function NewTask({ projectId, members }: { projectId: string; members: Member[] }) {
  const [isOpen, setIsOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);

  function add(event: SubmitEvent) {
    event.preventDefault();
    // Emptied at once, so that the next title can be typed while this one is saved.
    setTitle("");
    startTransition(async () => {
      const reason = await attempt(createTask(projectId, { title, assignees: assignee ? [assignee] : [] }));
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
    setAssignee("");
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
      <Field label="Title of the new task" hideLabel reason={refusal}>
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
