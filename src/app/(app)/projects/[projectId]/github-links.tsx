"use client";

import { useEffect, useState } from "react";
import { nameGitHubItem, writeGitHubAddress } from "@/github-address";
import type { CheckedGitHubLink, GitHubLink, GitHubState, Task } from "@/model";
import { Button } from "@/ui/button";
import { formatDay } from "@/ui/day";
import { Field } from "@/ui/field";
import { CloseIcon } from "@/ui/icons";
import { useSave } from "../use-save";
import { TaskSection } from "./task-section";
import sectionStyles from "./task-section.module.css";
import styles from "./github-links.module.css";

type GitHubLinksProps = {
  task: Task;
  canChange: boolean;
  /** The repos that the project is about. */
  repos: string[];
  /** Each answers why it was refused, or null when it was saved. */
  add: (address: string) => Promise<string | null>;
  remove: (link: string) => Promise<string | null>;
};

const stateNames: Record<GitHubState, string> = { open: "Open", draft: "Draft", merged: "Merged", closed: "Closed" };

/** The issues and pull requests that a task is about, with how each is on GitHub. That is checked when the task opens, and stays up to date while it is open. */
export function GitHubLinks({ task, canChange, repos, add, remove }: GitHubLinksProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  const [isAdding, setIsAdding] = useState(false);
  const { checked, isChecking } = useCheckedLinks(task);
  if (!canChange && task.githubLinks.length === 0) return null;
  return (
    <TaskSection title="GitHub" refusal={refusal} onCloseRefusal={clearRefusal}>
      {task.githubLinks.length > 0 && (
        <ul className={`${sectionStyles.files} ${styles.links}`}>
          {task.githubLinks.map((saved) => {
            const link = checked.find(({ id }) => id === saved.id) ?? { ...saved, lastKnown: null };
            const name = nameGitHubItem(link);
            return (
              <li key={link.id}>
                <div>
                  <a href={writeGitHubAddress(link)} target="_blank" rel="noreferrer">
                    {link.title ?? name}
                  </a>
                  <small>
                    <State link={link} isChecking={isChecking} />
                    {link.title && <span>{name}</span>}
                    {link.lastKnown && (
                      <span>
                        GitHub can’t be reached, checked {formatDay(link.lastKnown.day)} at {link.lastKnown.time}
                      </span>
                    )}
                  </small>
                </div>
                {canChange && (
                  <button type="button" aria-label={`Remove the link to ${name}`} disabled={isSaving} onClick={() => save(() => remove(link.id))}>
                    <CloseIcon />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canChange && !isAdding && (
        <div className={sectionStyles.change}>
          <Button type="button" onClick={() => setIsAdding(true)}>
            Link an issue or pull request
          </Button>
        </div>
      )}
      {canChange && isAdding && (
        <form
          className={sectionStyles.newFile}
          onSubmit={(event) => {
            event.preventDefault();
            const address = String(new FormData(event.currentTarget).get("address"));
            save(
              () => add(address),
              () => setIsAdding(false),
            );
          }}
        >
          <Field label="Its address on GitHub, or its repo and number">
            <input name="address" placeholder={`${repos[0] ?? "owner/repo"}#12`} autoComplete="off" autoCapitalize="none" spellCheck={false} autoFocus required />
          </Field>
          <div className={sectionStyles.change}>
            <Button primary disabled={isSaving}>
              Add link
            </Button>
            <Button
              type="button"
              onClick={() => {
                clearRefusal();
                setIsAdding(false);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
    </TaskSection>
  );
}

/** How a link is on GitHub, in a word. */
function State({ link: { state }, isChecking }: { link: GitHubLink; isChecking: boolean }) {
  if (state) return <span className={styles.state} data-state={state}>{stateNames[state]}</span>;
  return <span className={styles.state}>{isChecking ? "Checking…" : "State not available"}</span>;
}

/** How often an open task looks for what GitHub sent since. */
const pause = 10_000;

/**
 * What GitHub says about a task's links: asked when the task opens, and then what it sends for as long as the task is open.
 * Until it answers, and when the question gets lost, the last known state shows.
 */
function useCheckedLinks({ id, githubLinks }: Task) {
  const [answer, setAnswer] = useState<{ asked: string; links: CheckedGitHubLink[] }>({ asked: "", links: [] });
  const asked = githubLinks.map(({ id }) => id).join();
  useEffect(() => {
    if (!asked) return;
    const closed = new AbortController();
    const { signal } = closed;
    ask<CheckedGitHubLink>("POST", id, signal).then((links) => {
      if (!signal.aborted) setAnswer((last) => ({ asked, links: links ?? last.links }));
    });
    const lookAgain = async () => {
      // Nobody sees a page in the background, which looks again as soon as it is back.
      if (document.hidden) return;
      const links = await ask<GitHubLink>("GET", id, signal);
      if (links && !signal.aborted) setAnswer((last) => ({ ...last, links: addNews(last.links, links) }));
    };
    const timer = setInterval(lookAgain, pause);
    document.addEventListener("visibilitychange", lookAgain, { signal });
    return () => {
      closed.abort();
      clearInterval(timer);
    };
  }, [id, asked]);
  return { checked: answer.links, isChecking: answer.asked !== asked };
}

/** The links with what GitHub told later than what they show. */
function addNews(shown: CheckedGitHubLink[], links: GitHubLink[]): CheckedGitHubLink[] {
  const checkedAt = (link: GitHubLink | undefined) => Date.parse(link?.checkedAt ?? "") || 0;
  return links.map((link) => {
    const known = shown.find(({ id }) => id === link.id);
    return known && checkedAt(known) >= checkedAt(link) ? known : { ...link, lastKnown: null };
  });
}

async function ask<Link>(method: "GET" | "POST", taskId: string, signal: AbortSignal): Promise<Link[] | null> {
  try {
    const response = await fetch(`/github-links?task=${taskId}`, { method, signal });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}
