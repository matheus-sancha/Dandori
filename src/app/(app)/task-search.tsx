"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import type { FoundTasks } from "@/model";
import { BackIcon, SearchIcon } from "@/ui/icons";
import { TaskIcon } from "@/ui/status-icon";
import { writeBoardAddress } from "./projects/[projectId]/board/groupings";
import styles from "./task-search.module.css";

/** How long someone has to stop typing before their text is looked up. */
const pause = 150;

/** Finds tasks by title in all of someone's projects, while they type. On a phone it opens from an icon and fills the screen. */
export function TaskSearch() {
  const [text, setText] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  /** The last answer, which stays until the next one is there. It has nothing when the search failed. */
  const [answer, setAnswer] = useState<{ title: string; found: FoundTasks | null } | null>(null);
  const search = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const title = text.trim();

  useEffect(() => {
    if (!title) return;
    const request = new AbortController();
    const timer = setTimeout(async () => {
      const found = await find(title, request.signal);
      if (!request.signal.aborted) setAnswer({ title, found });
    }, pause);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [title]);

  useEffect(() => {
    if (!isOpen) return;
    const closeOutside = ({ target }: PointerEvent) => {
      if (!search.current?.contains(target as Node)) setIsOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [isOpen]);

  const clear = () => {
    setText("");
    setAnswer(null);
    setIsOpen(false);
  };
  const cancel = () => {
    flushSync(clear);
    // Only a phone has it.
    opener.current?.focus();
  };

  /** The arrows move through the results, and up from the first one is the box again. */
  const moveByKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
      return;
    }
    const links = [...search.current!.querySelectorAll("a")];
    const place = links.indexOf(document.activeElement as HTMLAnchorElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      links[Math.min(place + 1, links.length - 1)]?.focus();
    } else if (event.key === "ArrowUp" && place >= 0) {
      event.preventDefault();
      (links[place - 1] ?? input.current!).focus();
    } else if (event.key === "Enter" && place < 0 && event.target === input.current && answer?.title === title) {
      links[0]?.click();
    }
  };

  return (
    <div
      ref={search}
      role="search"
      className={styles.search}
      onKeyDown={moveByKey}
      onBlur={({ relatedTarget }) => {
        // Nothing gets the focus when a phone's keyboard is put away, or when the window is left.
        if (relatedTarget && !search.current!.contains(relatedTarget)) setIsOpen(false);
      }}
    >
      <button
        ref={opener}
        type="button"
        className={styles.opener}
        aria-label="Search tasks"
        onClick={() => {
          // A phone only shows its keyboard for a field that gets the focus during the tap.
          flushSync(() => setIsOpen(true));
          input.current!.focus();
        }}
      >
        <SearchIcon />
      </button>
      <div className={styles.panel} data-open={isOpen}>
        <div className={styles.box}>
          <button type="button" className={styles.back} aria-label="Close the search" onClick={cancel}>
            <BackIcon />
          </button>
          <SearchIcon />
          <input
            ref={input}
            type="search"
            aria-label="Search tasks"
            placeholder="Search tasks"
            autoComplete="off"
            enterKeyHint="search"
            value={text}
            onFocus={() => setIsOpen(true)}
            onChange={(event) => {
              setText(event.target.value);
              // Escape closes the results while the focus stays here.
              setIsOpen(true);
            }}
          />
        </div>
        {isOpen && title && answer && (
          <div className={styles.results}>
            <Results {...answer} onOpen={clear} />
          </div>
        )}
      </div>
    </div>
  );
}

function Results({ title, found, onOpen }: { title: string; found: FoundTasks | null; onOpen: () => void }) {
  if (!found) return <p role="alert">The search didn’t work. Reload the page and try again.</p>;
  if (found.tasks.length === 0) return <p role="status">No task has “{title}” in its title.</p>;
  return (
    <>
      <ul aria-label="Tasks found">
        {found.tasks.map((task) => (
          <li key={task.id}>
            <Link
              href={writeBoardAddress(`/projects/${task.project.id}/board`, { task: task.id })}
              className={styles.result}
              data-status={task.status}
              prefetch={false}
              onNavigate={onOpen}
            >
              <TaskIcon task={task} />
              <span className={styles.name}>{task.title}</span>
              <span className={styles.place}>
                {task.project.name} · {task.status}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {found.hasMore && <p>There are more. Type more of the title to find them.</p>}
    </>
  );
}

/** The tasks with this in their title, or null when they can't be read. */
async function find(title: string, signal: AbortSignal): Promise<FoundTasks | null> {
  try {
    const response = await fetch(`/search?${new URLSearchParams({ title })}`, { signal, cache: "no-store" });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}
