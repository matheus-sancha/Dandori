"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import type { AgentWork } from "@/model";
import { Avatar } from "@/ui/avatar";
import { CloseIcon } from "@/ui/icons";
import { AgentTasks } from "../agent-tasks";
import { Answer } from "./answer";
import type { Attendee } from "./people";
import styles from "./people-words.module.css";
import { WorkLink } from "./work-link";

type PeopleProps = {
  attendees: Attendee[];
  agents: AgentWork[];
  /** The id of who is looking. */
  viewer: string;
  /** What the Lead does, in a few words. */
  watch: string;
  /** Who was clicked. */
  chosen: Attendee | null;
  onChoose: (mark: string | null) => void;
  /** Called when the viewer wrote to an agent. */
  onAnswered: () => void;
  /** Whether names have little place. */
  isSmall: boolean;
};

/** The name of everyone over their head. A click on someone opens what they are doing, which goes along when they walk. */
export function People({ attendees, agents, viewer, watch, chosen, onChoose, onAnswered, isSmall }: PeopleProps) {
  const list = useRef<HTMLUListElement>(null);
  const isOpen = chosen !== null;
  /** What was written but not posted yet, by the id of the task. It is still there when the panel opens again. */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [posted, setPosted] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const closeOutside = ({ target }: PointerEvent) => !list.current!.contains(target as Node) && onChoose(null);
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [isOpen, onChoose]);

  const close = () => {
    list.current!.querySelector<HTMLElement>("[aria-expanded=true]")?.focus();
    onChoose(null);
  };
  return (
    <ul ref={list} className={styles.people} aria-label="Agents in the office" data-small={isSmall || undefined} onKeyDown={({ key }) => key === "Escape" && close()}>
      {attendees.map((attendee) => {
        const isChosen = attendee === chosen;
        const { figure, room, trouble } = attendee;
        return (
          <li key={attendee.mark}>
            <button type="button" data-mark={attendee.mark} aria-expanded={isChosen} onClick={() => {
                setPosted(null);
                onChoose(isChosen ? null : attendee.mark);
              }}>
              <span data-trouble={trouble ?? undefined}>{figure.name}</span>
              <small>
                {attendee.mark === "lead" ? watch : (room?.name ?? "Lounge")}
                {trouble && `: ${trouble}`}
              </small>
            </button>
            {isChosen && (
              <Doings attendee={attendee} work={agents.find(({ agent }) => agent.id === figure.id)} viewer={viewer} watch={watch} onClose={close}>
                {(task) => (
                  <Answer
                    task={task}
                    to={figure.name}
                    draft={drafts[task.id] ?? ""}
                    onDraft={(text) => setDrafts((latest) => ({ ...latest, [task.id]: text }))}
                    isPosted={posted === task.id}
                    onPosted={() => {
                      setPosted(task.id);
                      onAnswered();
                    }}
                  />
                )}
              </Doings>
            )}
          </li>
        );
      })}
    </ul>
  );
}

type DoingsProps = Pick<PeopleProps, "viewer" | "watch"> & {
  attendee: Attendee;
  /** What they do in Dandori. None for who isn't an agent there. */
  work: AgentWork | undefined;
  onClose: () => void;
  /** What goes below a task in Dandori. */
  children: ComponentProps<typeof AgentTasks>["children"];
};

/** What someone is doing: on GitHub in the room that they are in, and everywhere in Dandori. */
function Doings({ attendee: { mark, figure, room }, work, viewer, watch, onClose, children }: DoingsProps) {
  const onGitHub = room?.works.filter(({ isOnGitHub, maker, reviewers }) => isOnGitHub && [maker, ...reviewers].some(({ id }) => id === figure.id)) ?? [];
  return (
    <section className={styles.doings} data-beside={mark} aria-label={`What ${figure.name} is doing`}>
      <header>
        {work && <Avatar who={work.agent} />}
        <div>
          <h2>{figure.name}</h2>
          <small>{mark === "lead" ? watch : room ? `In ${room.name}` : "In the lounge"}</small>
          {work && work.agent.owner.id !== viewer && <small>Agent of {work.agent.owner.name}</small>}
        </div>
        <button type="button" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
      </header>
      {onGitHub.length > 0 && (
        <>
          <h3>On GitHub</h3>
          <ul className={styles.works}>
            {onGitHub.map((work) => (
              <li key={work.id}>
                <WorkLink work={work} />
              </li>
            ))}
          </ul>
          <h3>In Dandori</h3>
        </>
      )}
      {work ? <AgentTasks tasks={work.tasks} lastReport={work.lastReport}>{children}</AgentTasks> : <p className={styles.unknown}>None of your agents in Dandori does this kind of work, so there is nothing more to show.</p>}
    </section>
  );
}
