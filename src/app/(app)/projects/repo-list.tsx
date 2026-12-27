"use client";

import type { ReactNode } from "react";
import type { Outcome } from "@/model";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { CloseIcon } from "@/ui/icons";
import { Refusal } from "@/ui/refusal";
import styles from "./[projectId]/settings/settings.module.css";
import { attempt } from "./attempt";
import { useSave } from "./use-save";

type RepoListProps = {
  title: string;
  /** Each written as owner/name, in the order they were added. */
  repos: string[];
  add: (repo: string) => Promise<Outcome<unknown>>;
  remove: (repo: string) => Promise<Outcome<unknown>>;
  /** What the list is for. */
  children: ReactNode;
};

/** A section of a settings page that lists GitHub repos. */
export function RepoList({ title, repos, add, remove, children }: RepoListProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  return (
    <section className={styles.card} aria-label={title}>
      <h2>{title}</h2>
      <p>{children}</p>
      {repos.length > 0 && (
        <ul>
          {repos.map((repo) => (
            <li key={repo}>
              <a href={`https://github.com/${repo}`} target="_blank" rel="noreferrer">
                {repo}
              </a>
              <button
                type="button"
                className={styles.edit}
                aria-label={`Take ${repo} off the list`}
                disabled={isSaving}
                onClick={() => save(() => attempt(remove(repo)))}
              >
                <CloseIcon />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className={styles.form}
        aria-label="Add a repo"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          save(
            () => attempt(add(String(new FormData(form).get("repo")))),
            () => form.reset(),
          );
        }}
      >
        <Field label="New repo">
          <input name="repo" placeholder="owner/repo" autoComplete="off" autoCapitalize="none" spellCheck={false} required />
        </Field>
        <Refusal reason={refusal} onClose={clearRefusal} />
        <div className={styles.buttons}>
          <Button disabled={isSaving}>Add repo</Button>
        </div>
      </form>
    </section>
  );
}
