"use client";

import Link from "next/link";
import { useState } from "react";
import { dependencyTypes, isInPlan, isMilestone, type Dependency, type DependencyType, type Task } from "@/model";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { CloseIcon, EditIcon } from "@/ui/icons";
import { describeLink } from "@/ui/link-words";
import { TaskIcon } from "@/ui/status-icon";
import { useSave } from "../use-save";
import { parseNumber } from "./editable-field";
import { openInPage } from "./task-address";
import { TaskSection } from "./task-section";
import sectionStyles from "./task-section.module.css";
import styles from "./linked-tasks.module.css";

/** Each answers why it was refused, or null when it was saved. */
type LinkChanges = {
  add: (link: Pick<Dependency, "predecessor" | "successor">) => Promise<string | null>;
  change: (link: string, fields: Pick<Dependency, "type" | "delay">) => Promise<string | null>;
  remove: (link: string) => Promise<string | null>;
};

type LinkedTasksProps = LinkChanges & {
  task: Task;
  /** Every task of the project, and the links between them. */
  tasks: Task[];
  dependencies: Dependency[];
  canChange: boolean;
  /** Where the address of a task leads. */
  addressOf: (task: string) => string;
};

/** The tasks that can still be linked to a task. */
export function findFree(task: Task, tasks: Task[], dependencies: Dependency[]): Task[] {
  const linked = dependencies.filter(({ predecessor, successor }) => predecessor === task.id || successor === task.id);
  const taken = new Set([task.id, ...linked.flatMap(({ predecessor, successor }) => [predecessor, successor])]);
  return isInPlan(task) ? tasks.filter((other) => !taken.has(other.id) && isInPlan(other)) : [];
}

/** The tasks that a task waits on, and those that wait on it. */
export function LinkedTasks({ task, tasks, dependencies, canChange, add, ...others }: LinkedTasksProps) {
  const linksIn = dependencies.filter(({ successor }) => successor === task.id);
  const linksOut = dependencies.filter(({ predecessor }) => predecessor === task.id);
  const free = findFree(task, tasks, dependencies);
  if (linksIn.length + linksOut.length === 0 && (!canChange || free.length === 0)) return null;
  const shared = { task, tasks, free, canChange, ...others };
  return (
    <div className={styles.sides}>
      <LinkList
        title="Waits on"
        prompt="Add a task it waits on"
        links={linksIn}
        otherEnd="predecessor"
        add={(other) => add({ predecessor: other, successor: task.id })}
        {...shared}
      />
      <LinkList
        title="Leads to"
        prompt="Add a task that waits on it"
        links={linksOut}
        otherEnd="successor"
        add={(other) => add({ predecessor: task.id, successor: other })}
        {...shared}
      />
    </div>
  );
}

type LinkListProps = Pick<LinkedTasksProps, "task" | "tasks" | "canChange" | "addressOf" | "change" | "remove"> & {
  title: string;
  /** What choosing a task does. */
  prompt: string;
  links: Dependency[];
  /** Which end of these links is the other task. */
  otherEnd: "predecessor" | "successor";
  /** The tasks that aren't linked to this one yet. */
  free: Task[];
  add: (task: string) => Promise<string | null>;
};

function LinkList({ title, prompt, links, otherEnd, task, tasks, free, canChange, addressOf, add, change, remove }: LinkListProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  const [editedId, setEditedId] = useState<string | null>(null);
  return (
    <TaskSection title={title} refusal={refusal} onCloseRefusal={clearRefusal}>
      {links.length === 0 && <p className={styles.none}>Nothing</p>}
      {links.length > 0 && (
        <ul className={styles.links}>
          {links.map((link) => {
            const other = tasks.find(({ id }) => id === link[otherEnd])!;
            const address = addressOf(other.id);
            return (
              <li key={link.id}>
                <TaskIcon task={other} />
                <span>
                  <Link href={address} prefetch={false} onNavigate={openInPage(address)}>
                    {other.title}
                  </Link>
                  <span className={styles.kind}>{describeLink(link)}</span>
                </span>
                {canChange && (
                  <>
                    <button
                      type="button"
                      aria-label={`Change the link with ${other.title}`}
                      aria-expanded={editedId === link.id}
                      onClick={() => setEditedId(editedId === link.id ? null : link.id)}
                    >
                      <EditIcon />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove the link with ${other.title}`}
                      disabled={isSaving}
                      onClick={() => save(() => remove(link.id))}
                    >
                      <CloseIcon />
                    </button>
                  </>
                )}
                {canChange && editedId === link.id && (
                  <LinkForm
                    link={link}
                    first={otherEnd === "predecessor" ? other : task}
                    second={otherEnd === "predecessor" ? task : other}
                    save={(fields) => change(link.id, fields)}
                    onDone={() => setEditedId(null)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canChange && free.length > 0 && (
        <Field label={prompt} hideLabel>
          <select
            value=""
            disabled={isSaving}
            onChange={(event) => {
              const other = event.target.value;
              save(() => add(other));
            }}
          >
            <option value="" disabled>
              {prompt}…
            </option>
            {free.map(({ id, title }) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        </Field>
      )}
    </TaskSection>
  );
}

type LinkFormProps = {
  link: Dependency;
  /** The task that comes first, and the one that waits on it. */
  first: Task;
  second: Task;
  save: (fields: Pick<Dependency, "type" | "delay">) => Promise<string | null>;
  onDone: () => void;
};

/** How one task waits on the other. */
export function LinkForm({ link, first, second, save: change, onDone }: LinkFormProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  const [type, setType] = useState(link.type);
  const [delay, setDelay] = useState(String(link.delay));
  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save(() => change({ type, delay: parseNumber(delay) }), onDone);
      }}
    >
      {!isMilestone(second) && (
        <Field label="Type">
          <select value={type} autoFocus onChange={(event) => setType(event.target.value as DependencyType)}>
            {dependencyTypes.map((type) => (
              <option key={type}>{type}</option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Delay in days" refusal={{ reason: refusal, onClose: clearRefusal }}>
        <input type="number" value={delay} autoFocus={isMilestone(second)} onChange={(event) => setDelay(event.target.value)} />
      </Field>
      <p>
        Without a delay, {explainLink(type, first, second)} With one below 0 it can {isMilestone(second) ? "fall" : "start"} earlier.
      </p>
      <div className={sectionStyles.change}>
        <Button primary disabled={isSaving}>
          Save
        </Button>
        <Button type="button" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function explainLink(type: DependencyType, first: Task, second: Task): string {
  if (isMilestone(second)) return `“${second.title}” falls on the day “${first.title}” finishes.`;
  if (type === "Finish to Start") return `“${second.title}” starts the day after “${first.title}” finishes.`;
  return `“${second.title}” starts on the same day as “${first.title}”.`;
}
