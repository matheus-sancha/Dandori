"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { startTransition, useOptimistic, useState, type SubmitEvent } from "react";
import { taskStatuses, type Task, type TaskStatus } from "@/model";
import { Button } from "@/ui/button";
import { ChevronRightIcon } from "@/ui/icons";
import { Refusal } from "@/ui/refusal";
import { StatusIcon } from "@/ui/status-icon";
import { createTask, setTaskStatus } from "../../actions";
import { attempt } from "../../attempt";
import { TaskDetails } from "../task-details";
import styles from "./board.module.css";

/** A project's tasks as cards, in one column per status. Dragging a card to another column changes its status. */
export function Board({ projectId, tasks: savedTasks }: { projectId: string; tasks: Task[] }) {
  const [tasks, showMove] = useOptimistic(savedTasks, (tasks, { id, status }: Pick<Task, "id" | "status">) =>
    tasks.map((task) => (task.id === id ? { ...task, status } : task)),
  );
  const [refusal, setRefusal] = useState<string | null>(null);
  const [draggedTask, setDraggedTask] = useState<Task | null>(null);

  // The open task is in the address, so that a link can open it and Back closes it.
  const pathname = usePathname();
  const openTaskId = useSearchParams().get("task");
  const openTask = tasks.find(({ id }) => id === openTaskId);

  const move = (task: Task, status: TaskStatus) =>
    startTransition(async () => {
      showMove({ id: task.id, status });
      const reason = await attempt(setTaskStatus(task, status));
      startTransition(() => setRefusal(reason));
    });

  return (
    <>
      {refusal && !openTask && (
        <div className={styles.refusal}>
          <Refusal reason={refusal} />
        </div>
      )}
      <div className={styles.board}>
        {taskStatuses.map((status) => (
          <Column
            key={status}
            status={status}
            tasks={tasks.filter((task) => task.status === status)}
            canDrop={draggedTask !== null && draggedTask.status !== status}
            onDrop={() => draggedTask && move(draggedTask, status)}
            onDrag={setDraggedTask}
          >
            {status === "Not Started" && <NewTask projectId={projectId} />}
          </Column>
        ))}
      </div>
      {openTask && (
        <TaskDetails
          key={openTask.id}
          task={openTask}
          moveRefusal={refusal}
          onMove={(status) => move(openTask, status)}
          onClose={() => window.history.replaceState(null, "", pathname)}
          onLateRefusal={setRefusal}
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
  children: React.ReactNode;
};

function Column({ status, tasks, canDrop, onDrop, onDrag, children }: ColumnProps) {
  const [isOver, setIsOver] = useState(false);
  const cards = tasks.map((task) => <Card key={task.id} task={task} onDrag={onDrag} />);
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

function Card({ task, onDrag }: { task: Task; onDrag: (task: Task | null) => void }) {
  const address = `${usePathname()}?task=${task.id}`;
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
      <StatusIcon status={task.status} />
      <span>
        <strong>{task.title}</strong>
        <span className={styles.facts}>
          <span>{task.duration === 1 ? "1 day" : `${task.duration} days`}</span>
          {task.status !== "Completed" && task.progress > 0 && <span>{task.progress}% done</span>}
        </span>
      </span>
    </Link>
  );
}

function NewTask({ projectId }: { projectId: string }) {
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
        if (reason) setTitle((next) => next || title);
      });
    });
  }

  return (
    <form className={styles.newTask} onSubmit={add}>
      <input
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        placeholder="Add a task"
        aria-label="Title of the new task"
        autoComplete="off"
        required
      />
      <Button>Add</Button>
      <Refusal reason={refusal} />
    </form>
  );
}
