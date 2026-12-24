"use client";

import type { Tag, Task } from "@/model";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { CloseIcon } from "@/ui/icons";
import { tagColor } from "@/ui/tag-color";
import { useSave } from "../use-save";
import { TaskSection } from "./task-section";
import styles from "./task-section.module.css";

type TagsProps = {
  task: Task;
  /** Every tag there is, to choose from. */
  allTags: Tag[];
  canChange: boolean;
  /** Each answers why it was refused, or null when it was saved. */
  add: (name: string) => Promise<string | null>;
  remove: (name: string) => Promise<string | null>;
};

/** A task's tags. Typing one that doesn't exist creates it, for all projects. */
export function Tags({ task, allTags, canChange, add, remove }: TagsProps) {
  const { isSaving, refusal, save } = useSave();
  const suggestions = allTags.filter(({ id }) => !task.tags.some((tag) => tag.id === id));
  if (!canChange && task.tags.length === 0) return null;
  return (
    <TaskSection title="Tags" refusal={refusal}>
      {task.tags.length > 0 && (
        <ul className={styles.chips}>
          {task.tags.map(({ id, name, color }) => (
            <li key={id} className={styles.tag} style={tagColor(color)}>
              {name}
              {canChange && (
                <button type="button" aria-label={`Remove the tag ${name}`} disabled={isSaving} onClick={() => save(() => remove(name))}>
                  <CloseIcon />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canChange && (
        <form
          className={styles.change}
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const name = String(new FormData(form).get("tag"));
            save(() => add(name), () => form.reset());
          }}
        >
          <Field label="New tag" hideLabel>
            <input name="tag" list="all-tags" placeholder="Add a tag" autoComplete="off" required />
          </Field>
          <datalist id="all-tags">
            {suggestions.map(({ id, name }) => (
              <option key={id} value={name} />
            ))}
          </datalist>
          <Button disabled={isSaving}>Add tag</Button>
        </form>
      )}
    </TaskSection>
  );
}
