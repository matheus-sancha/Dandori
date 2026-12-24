"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { startTransition, useEffect, useEffectEvent, useOptimistic, useRef, useState, type SubmitEvent } from "react";
import { flushSync } from "react-dom";
import { taskStatuses, type Project, type Task, type TaskStatus } from "@/model";
import { findDueDate } from "@/schedule";
import { Button } from "@/ui/button";
import { formatDay } from "@/ui/day";
import { Field } from "@/ui/field";
import { AddIcon, CalendarIcon, ChevronRightIcon } from "@/ui/icons";
import { Refusal } from "@/ui/refusal";
import { StatusIcon } from "@/ui/status-icon";
import { createTask, setTaskStatus } from "../../actions";
import { attempt } from "../../attempt";
import { TaskDetails } from "../task-details";
import styles from "./board.module.css";

/** A project's tasks as cards, in one column per status. Dragging a card to another column changes its status. */
export function Board({ project, tasks: savedTasks, today }: { project: Project; tasks: Task[]; today: string }) {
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
            onDrag={setDraggedTask}
            dueDateOf={(task) => findDueDate(task, project.startDate, today)}
          >
            {status === "Not Started" && <NewTask projectId={project.id} />}
          </Column>
        ))}
      </div>
      {openTask && (
        <TaskDetails
          key={openTask.id}
          task={openTask}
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
  /** A card of this column is being dragged, or no longer is. */
  onDrag: (task: Task | null) => void;
  dueDateOf: (task: Task) => string | null;
  children: React.ReactNode;
};

function Column({ status, tasks, canDrop, onDrop, onDrag, dueDateOf, children }: ColumnProps) {
  const [isOver, setIsOver] = useState(false);
  const cards = tasks.map((task) => <Card key={task.id} task={task} dueDate={dueDateOf(task)} onDrag={onDrag} />);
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

type CardProps = { task: Task; dueDate: string | null; onDrag: (task: Task | null) => void };

function Card({ task, dueDate, onDrag }: CardProps) {
  const address = `${usePathname()}?task=${task.id}`;
  const dateName = task.status === "Completed" ? "Finished" : "Due";
  return (
    <Link
      href={address}
      prefetch={false}
      className={styles.card}
      data-status={task.status}
      draggable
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
      {dueDate && (
        <span className={styles.footer}>
          <span role="img" aria-label={dateName} title={dateName}>
            <CalendarIcon />
          </span>
          {formatDay(dueDate)}
        </span>
      )}
    </Link>
  );
}

/** A button that turns into a field for a title, and stays open to add one task after another. */
function NewTask({ projectId }: { projectId: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [title, setTitle] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);

  function add(event: SubmitEvent) {
    event.preventDefault();
    // Emptied at once, so that the next title can be typed while this one is saved.
    setTitle("");
    startTransition(async () => {
      const reason = await attempt(createTask(projectId, title));
      startTransition(() => {
        setRefusal(reason);
        if (!reason) return;
        setTitle((next) => next || title);
        // It may have been closed while the task was being saved.
        setIsOpen(true);
      });
    });
  }

  function giveUp() {
    setTitle("");
    setRefusal(null);
    flushSync(() => setIsOpen(false));
    button.current?.focus();
  }

  // Closing it moves the cards up, so it waits for the whole click. On blur, a pressed card would slip away.
  const closeWhenEmpty = useEffectEvent((event: MouseEvent) => {
    if (!title && !refusal && !form.current?.contains(event.target as Node)) setIsOpen(false);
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
      <Button primary>Add task</Button>
    </form>
  );
}
