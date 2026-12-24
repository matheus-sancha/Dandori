"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ActivityEntry, ActivityPage, Member, Task } from "@/model";
import { may } from "@/rights";
import { nameAuthor } from "@/ui/author-words";
import { Avatar, nameWithOwner } from "@/ui/avatar";
import { Button } from "@/ui/button";
import { groupByDay, nameDay } from "@/ui/day";
import { Field } from "@/ui/field";
import { SendIcon } from "@/ui/icons";
import { readActivity } from "../actions";
import { useSave } from "../use-save";
import styles from "./task-activity.module.css";

/** A note that is being written. */
export type NoteDraft = { text: string; isBlocked: boolean };
export const emptyDraft: NoteDraft = { text: "", isBlocked: false };

type TaskActivityProps = {
  task: Task;
  /** The id of its last entry, which changes when there is something new to read. */
  lastEntry: string;
  viewer: Member;
  today: string;
  /** Kept by whoever shows this, so that it is still there after a look at the details. */
  draft: NoteDraft;
  onDraft: (change: (latest: NoteDraft) => NoteDraft) => void;
  /** Answers why it was refused, or null when it was saved. */
  post: (note: NoteDraft) => Promise<string | null>;
};

/** What happened to a task, as a chat: notes are messages, and changes are small lines between them. */
export function TaskActivity({ task, lastEntry, viewer, today, draft, onDraft, post }: TaskActivityProps) {
  const { projectId, id } = task;
  const [activity, setActivity] = useState<ActivityPage | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const { isSaving, refusal, save, clearRefusal } = useSave();
  const chat = useRef<HTMLDivElement>(null);
  /** How far above its end the chat should be: at the end for new entries, and where it was for older ones. */
  const fromEnd = useRef(0);

  useEffect(() => {
    let isCurrent = true;
    readActivity({ projectId, id }).then(
      (latest) => {
        if (!isCurrent) return;
        setHasFailed(false);
        fromEnd.current = 0;
        setActivity((shown) => addLatest(shown, latest));
      },
      () => isCurrent && setHasFailed(true),
    );
    return () => void (isCurrent = false);
  }, [projectId, id, lastEntry, tries]);

  useLayoutEffect(() => {
    chat.current!.scrollTop = chat.current!.scrollHeight - fromEnd.current;
  }, [activity]);

  async function showOlder({ entries }: ActivityPage) {
    const oldest = entries.at(-1)!.id;
    try {
      const older = await readActivity({ projectId, id }, oldest);
      if (chat.current) fromEnd.current = chat.current.scrollHeight - chat.current.scrollTop;
      // A second click asks for the same entries, which are there by the time it is answered.
      setActivity((shown) =>
        shown?.entries.at(-1)?.id === oldest ? { entries: [...shown.entries, ...older.entries], hasOlder: older.hasOlder } : shown,
      );
    } catch {
      setHasFailed(true);
    }
  }

  return (
    <div className={styles.activity}>
      <div ref={chat} className={styles.chat} role="log" aria-label="Activity" aria-busy={!activity && !hasFailed} tabIndex={0}>
        {hasFailed && (
          <div className={styles.failed}>
            <p role="alert">The activity couldn’t be loaded. Check your connection.</p>
            <Button type="button" onClick={() => setTries(tries + 1)}>
              Try again
            </Button>
          </div>
        )}
        {activity?.hasOlder && !hasFailed && (
          <button type="button" className={styles.older} onClick={() => showOlder(activity)}>
            Show older activity
          </button>
        )}
        {activity &&
          groupByDay(activity.entries.toReversed()).map(([day, entries]) => (
            <section key={day}>
              <h3>{nameDay(day, today)}</h3>
              <ul>
                {entries.map((entry) =>
                  entry.kind === "note" ? (
                    <Note key={entry.id} note={entry} isOwn={entry.author.id === viewer.id} />
                  ) : (
                    <li key={entry.id} className={styles.change}>
                      <Avatar who={entry.author} small />
                      <span>
                        <span title={nameWithOwner(entry.author)}>{nameAuthor(entry)}</span> {entry.text}, {entry.time}
                      </span>
                    </li>
                  ),
                )}
              </ul>
            </section>
          ))}
      </div>
      {may(viewer, "post notes") && (
        <form
          className={styles.composer}
          onSubmit={(event) => {
            event.preventDefault();
            if (isSaving) return;
            save(
              () => post(draft),
              () => onDraft((latest) => (latest === draft ? emptyDraft : latest)),
            );
          }}
        >
          <Field label="New note" hideLabel refusal={{ reason: refusal, onClose: clearRefusal }}>
            <textarea
              value={draft.text}
              placeholder="What’s done, what’s next, what’s in the way?"
              onChange={({ target }) => onDraft((latest) => ({ ...latest, text: target.value }))}
              // A note can't be taken back, so Enter alone only starts a new line.
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) event.currentTarget.form!.requestSubmit();
              }}
              required
            />
          </Field>
          <label>
            <input
              type="checkbox"
              checked={draft.isBlocked}
              onChange={({ target }) => onDraft((latest) => ({ ...latest, isBlocked: target.checked }))}
            />
            Mark as blocked
          </label>
          <Button primary disabled={isSaving}>
            <SendIcon />
            Post
          </Button>
        </form>
      )}
    </div>
  );
}

function Note({ note, isOwn }: { note: ActivityEntry & { kind: "note" }; isOwn: boolean }) {
  return (
    <li className={styles.note} data-own={isOwn} data-blocked={note.isBlocked}>
      {!isOwn && <Avatar who={note.author} />}
      <div>
        <p className={styles.byline}>
          {nameAuthor(note)}, {note.isBlocked && <><strong>blocked</strong>, </>}
          {note.time}
        </p>
        <p className={styles.bubble}>{note.text}</p>
      </div>
    </li>
  );
}

/** Puts new entries before the ones that are shown, or in their place when there may be others in between. */
function addLatest(shown: ActivityPage | null, latest: ActivityPage): ActivityPage {
  const meeting = shown?.entries.findIndex(({ id }) => id === latest.entries.at(-1)?.id) ?? -1;
  if (!shown || meeting < 0) return latest;
  return { entries: [...latest.entries, ...shown.entries.slice(meeting + 1)], hasOlder: shown.hasOlder };
}
