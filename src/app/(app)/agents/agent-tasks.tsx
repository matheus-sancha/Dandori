import Link from "next/link";
import type { AgentWork } from "@/model";
import { nameAuthor } from "@/ui/author-words";
import { describeAge } from "@/ui/day";
import { FlagLabel } from "@/ui/flag-label";
import { writeViewAddress } from "../projects/[projectId]/task-address";
import styles from "./agent-tasks.module.css";

/** What an agent is working on or stuck on, with the last note on each task. A task opens its activity. */
export function AgentTasks({ tasks }: Pick<AgentWork, "tasks">) {
  if (tasks.length === 0) return <p className={styles.none}>No task On Going</p>;
  return (
    <ul className={styles.tasks}>
      {tasks.map(({ id, title, status, project, isBlocked, lastNote }) => (
        <li key={id}>
          <Link href={writeViewAddress(`/projects/${project.id}/board`, { task: id, tab: "activity" })} className={styles.task} prefetch={false}>
            <strong>{title}</strong>
            <small>{status === "On Going" ? project.name : `${project.name} · ${status}`}</small>
            {isBlocked && <FlagLabel flag={{ name: "Blocked", label: "Blocked" }} />}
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
        </li>
      ))}
    </ul>
  );
}
