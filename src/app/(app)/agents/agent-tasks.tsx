import Link from "next/link";
import type { ReactNode } from "react";
import type { AgentWork } from "@/model";
import { findNextSubtask, listCountedSubtasks } from "@/subtasks";
import { nameAuthor } from "@/ui/author-words";
import { describeAge } from "@/ui/day";
import { FlagLabel } from "@/ui/flag-label";
import { SubtasksIcon } from "@/ui/icons";
import { writeViewAddress } from "../projects/[projectId]/task-address";
import styles from "./agent-tasks.module.css";

type AgentTasksProps = Pick<AgentWork, "tasks" | "lastReport"> & {
  /** What goes below a task. */
  children?: (task: AgentWork["tasks"][number]) => ReactNode;
};

/**
 * What an agent is working on or stuck on, with how far each task is and the last note on it. A task opens its activity.
 * Without any it says when the agent last reported.
 */
export function AgentTasks({ tasks, lastReport, children }: AgentTasksProps) {
  if (tasks.length === 0) {
    return (
      <div className={styles.none}>
        <p>No task On Going</p>
        <small>{lastReport === null ? "No report in your projects yet" : `Last reported ${describeAge(lastReport).toLowerCase()}`}</small>
      </div>
    );
  }
  return (
    <ul className={styles.tasks}>
      {tasks.map((task) => {
        const { id, title, status, project, isBlocked, subtasks, lastNote } = task;
        return (
          <li key={id}>
            <Link href={writeViewAddress(`/projects/${project.id}/board`, { task: id, tab: "activity" })} className={styles.task} prefetch={false}>
              <strong>{title}</strong>
              <small>{status === "On Going" ? project.name : `${project.name} · ${status}`}</small>
              {isBlocked && <FlagLabel flag={{ name: "Blocked", label: "Blocked" }} />}
              <Progress subtasks={subtasks} />
              {lastNote ? (
                <span className={styles.note}>
                  <span className={styles.text}>{lastNote.text}</span>
                  <small>
                    {nameAuthor(lastNote)} · {describeAge(lastNote.age)}
                  </small>
                </span>
              ) : (
                <small>No notes yet</small>
              )}
            </Link>
            {children?.(task)}
          </li>
        );
      })}
    </ul>
  );
}

/** How many subtasks are done of those that count, and which one comes next. */
function Progress({ subtasks }: Pick<AgentWork["tasks"][number], "subtasks">) {
  const counted = listCountedSubtasks({ subtasks });
  const next = findNextSubtask({ subtasks });
  if (counted.length === 0) return null;
  return (
    <span className={styles.progress}>
      <small>
        <SubtasksIcon />
        {counted.filter(({ status }) => status === "Completed").length} of {counted.length} done
      </small>
      {next && (
        <span>
          <span className={styles.word}>{next.status === "On Going" ? "Now:" : "Next:"}</span> {next.title}
        </span>
      )}
    </span>
  );
}
