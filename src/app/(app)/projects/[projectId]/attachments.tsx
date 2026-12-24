"use client";

import { useState } from "react";
import type { Attachment, Task } from "@/model";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { AttachIcon, CloseIcon } from "@/ui/icons";
import { useSave } from "../use-save";
import { TaskSection } from "./task-section";
import styles from "./task-section.module.css";

type AttachmentsProps = {
  task: Task;
  canChange: boolean;
  /** Each answers why it was refused, or null when it was saved. */
  attach: (file: Omit<Attachment, "id">) => Promise<string | null>;
  detach: (attachment: string) => Promise<string | null>;
};

/** The files that belong to a task, as links to where they are kept. */
export function Attachments({ task, canChange, attach, detach }: AttachmentsProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  const [isAdding, setIsAdding] = useState(false);
  if (!canChange && task.attachments.length === 0) return null;
  return (
    <TaskSection title="Files" refusal={refusal} onCloseRefusal={clearRefusal}>
      {task.attachments.length > 0 && (
        <ul className={styles.files}>
          {task.attachments.map(({ id, name, url }) => (
            <li key={id}>
              <AttachIcon />
              <a href={url} title={url} target="_blank" rel="noreferrer">
                {name}
              </a>
              {canChange && (
                <button type="button" aria-label={`Remove the link to ${name}`} disabled={isSaving} onClick={() => save(() => detach(id))}>
                  <CloseIcon />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canChange && !isAdding && (
        <div className={styles.change}>
          <Button type="button" onClick={() => setIsAdding(true)}>
            Link a file
          </Button>
        </div>
      )}
      {canChange && isAdding && (
        <form
          className={styles.newFile}
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            save(
              () => attach({ name: String(form.get("name")), url: String(form.get("url")) }),
              () => setIsAdding(false),
            );
          }}
        >
          <Field label="Name of the file">
            <input name="name" autoComplete="off" autoFocus required />
          </Field>
          <Field label="Its address">
            <input name="url" inputMode="url" placeholder="https://" autoComplete="off" required />
          </Field>
          <div className={styles.change}>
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
