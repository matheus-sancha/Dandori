import { startTransition, useEffect, useEffectEvent, useRef, useState, type SubmitEvent } from "react";
import { flushSync } from "react-dom";
import type { Member } from "@/model";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { AddIcon } from "@/ui/icons";
import { createTask } from "../../actions";
import { attempt } from "../../attempt";
import { findAssignable } from "../assignees";
import type { BoardColumn } from "./groupings";
import styles from "./board.module.css";

type NewTaskProps = {
  projectId: string;
  members: Member[];
  /** What puts the task in the column it is added to. */
  start: NonNullable<BoardColumn["start"]>;
};

/** A button that turns into a field for a title, and stays open to add one task after another. */
export function NewTask({ projectId, members, start }: NewTaskProps) {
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
      const { bucket, sprint, priority } = start;
      const reason = await attempt(createTask(projectId, { title, assignees: assignee ? [assignee] : [], bucket, sprint, priority }));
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
