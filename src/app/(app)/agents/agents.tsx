"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { AgentWork } from "@/model";
import { nameAuthor } from "@/ui/author-words";
import { Avatar } from "@/ui/avatar";
import { describeAge } from "@/ui/day";
import { EmptyState } from "@/ui/empty-state";
import { FlagLabel } from "@/ui/flag-label";
import { AgentsIcon } from "@/ui/icons";
import { writeViewAddress } from "../projects/[projectId]/task-address";
import styles from "./agents.module.css";

type AgentsProps = {
  fromServer: AgentWork[];
  /** The id of the person who is looking. */
  viewer: string;
};

/** Every agent with what it is working on, which stays up to date while the screen is open. */
export function Agents({ fromServer, viewer }: AgentsProps) {
  const { agents, isBehind } = useAgentWork(fromServer);
  return (
    <>
      <p role="status" className={styles.behind}>
        {isBehind && "Dandori can’t be reached, so this may be out of date."}
      </p>
      {agents.length === 0 ? (
        <EmptyState icon={<AgentsIcon />} title="No agents yet">
          Create an agent in Settings and add it to a project under Members. What it is working on will show up here.
        </EmptyState>
      ) : (
        <ul className={styles.agents}>
          {agents.map(({ agent, tasks }) => (
            <li key={agent.id} className={styles.agent} data-blocked={tasks.some(({ isBlocked }) => isBlocked) || undefined}>
              <header>
                <Avatar who={agent} />
                <h2>{agent.name}</h2>
                {agent.owner.id !== viewer && <small>Agent of {agent.owner.name}</small>}
              </header>
              {tasks.length === 0 ? (
                <p className={styles.idle}>No task On Going</p>
              ) : (
                <ul className={styles.tasks}>
                  {tasks.map((task) => (
                    <li key={task.id}>
                      <AgentTask task={task} />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** One task that an agent is working on or stuck on, which opens its activity. */
function AgentTask({ task: { id, title, status, project, isBlocked, lastNote } }: { task: AgentWork["tasks"][number] }) {
  return (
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
  );
}

/** How often the open screen looks for what changed, and how long it waits for an answer. */
const pause = 20_000;
const patience = 15_000;

/** The agents as the page was opened with, and then as they are for as long as it stays open. */
function useAgentWork(fromServer: AgentWork[]) {
  const [shown, setShown] = useState({ agents: fromServer, isBehind: false });
  useEffect(() => {
    const closed = new AbortController();
    let last: AbortController | undefined;
    const lookAgain = async () => {
      // Nobody sees a page in the background, which looks again as soon as it is back.
      if (document.hidden) return;
      // An older answer could arrive after a newer one.
      last?.abort();
      const asked = (last = new AbortController());
      const agents = await ask(AbortSignal.any([closed.signal, asked.signal, AbortSignal.timeout(patience)]));
      if (closed.signal.aborted || asked.signal.aborted) return;
      setShown((shown) => (agents ? { agents, isBehind: false } : { ...shown, isBehind: true }));
    };
    const timer = setInterval(lookAgain, pause);
    document.addEventListener("visibilitychange", lookAgain, { signal: closed.signal });
    return () => {
      closed.abort();
      clearInterval(timer);
    };
  }, []);
  return shown;
}

async function ask(signal: AbortSignal): Promise<AgentWork[] | null> {
  try {
    const response = await fetch("/agents/work", { signal });
    // They were signed out, and the page itself knows where to send them.
    if (response.status === 401) window.location.reload();
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}
