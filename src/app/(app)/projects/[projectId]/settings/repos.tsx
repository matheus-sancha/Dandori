"use client";

import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { CloseIcon } from "@/ui/icons";
import { Refusal } from "@/ui/refusal";
import { addRepo, removeRepo } from "../../actions";
import { attempt } from "../../attempt";
import { useSave } from "../../use-save";
import styles from "./settings.module.css";

type ReposProps = {
  projectId: string;
  /** Each written as owner/name, in the order they were added. */
  repos: string[];
};

/** The GitHub repos that a project is about, which its Lead lists. */
export function Repos({ projectId, repos }: ReposProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  return (
    <section className={styles.card} aria-label="GitHub repos">
      <h2>GitHub repos</h2>
      <p>The repos that this project is about, if there are any. A task can link to issues and pull requests in any repo, also one that isn’t here.</p>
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
                onClick={() => save(() => attempt(removeRepo(projectId, repo)))}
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
            () => attempt(addRepo(projectId, String(new FormData(form).get("repo")))),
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
