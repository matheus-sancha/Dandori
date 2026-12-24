"use client";

import { useRef, useState } from "react";
import type { Bucket } from "@/model";
import { Button } from "@/ui/button";
import { ConfirmButton } from "@/ui/confirm-button";
import dialogStyles from "@/ui/dialog.module.css";
import { Field } from "@/ui/field";
import { AddIcon, MoreIcon } from "@/ui/icons";
import { Refusal } from "@/ui/refusal";
import { addBucket, removeBucket, updateBucket } from "../../actions";
import { attempt } from "../../attempt";
import { useSave } from "../../use-save";
import styles from "./board.module.css";

type BucketMenuProps = {
  projectId: string;
  bucket: Bucket;
  /** Its place among the buckets, where 1 is the first. */
  position: number;
  isLast: boolean;
};

/** What the Lead can do with a bucket, behind a button in its column's header. */
export function BucketMenu({ projectId, bucket, position, isLast }: BucketMenuProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { isSaving, refusal, save } = useSave();
  const move = (position: number) => save(() => attempt(updateBucket(projectId, bucket.id, { position })));
  const label = `Change the bucket ${bucket.name}`;
  return (
    <>
      <button type="button" className={styles.menu} aria-label={label} onClick={() => dialog.current!.showModal()}>
        <MoreIcon />
      </button>
      <dialog ref={dialog} className={dialogStyles.dialog} aria-label={label}>
        <div className={styles.bucketMenu}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const name = String(new FormData(event.currentTarget).get("name"));
              save(() => attempt(updateBucket(projectId, bucket.id, { name })), () => dialog.current?.close());
            }}
          >
            <Field label="Name of the bucket">
              <input key={bucket.name} name="name" defaultValue={bucket.name} autoComplete="off" required />
            </Field>
            <Button primary disabled={isSaving}>
              Save
            </Button>
          </form>
          <div className={styles.bucketTools}>
            <Button type="button" disabled={isSaving || position === 1} onClick={() => move(position - 1)}>
              Move left
            </Button>
            <Button type="button" disabled={isSaving || isLast} onClick={() => move(position + 1)}>
              Move right
            </Button>
            <ConfirmButton
              action="Remove"
              fullAction={`Remove the bucket ${bucket.name}`}
              consequence="Its tasks stay in the project, without a bucket."
              disabled={isSaving}
              onConfirm={() => save(() => attempt(removeBucket(projectId, bucket.id)))}
            />
          </div>
          <Refusal reason={refusal} />
          <div className={dialogStyles.actions}>
            <Button type="button" onClick={() => dialog.current!.close()}>
              Close
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}

/** A button after the last bucket that turns into a field, and stays open to add one bucket after another. */
export function NewBucket({ projectId }: { projectId: string }) {
  const { isSaving, refusal, save } = useSave();
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className={styles.column}>
      {isOpen ? (
        <form
          className={styles.newTask}
          onKeyDown={(event) => event.key === "Escape" && setIsOpen(false)}
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const name = String(new FormData(form).get("name"));
            save(() => attempt(addBucket(projectId, name)), () => form.reset());
          }}
        >
          <Field label="Name of the new bucket" hideLabel reason={refusal}>
            <input name="name" placeholder="Name the bucket" autoComplete="off" autoFocus required />
          </Field>
          <div className={styles.bucketTools}>
            <Button primary disabled={isSaving}>
              Add bucket
            </Button>
            <Button type="button" onClick={() => setIsOpen(false)}>
              Close
            </Button>
          </div>
        </form>
      ) : (
        <button type="button" className={styles.addTask} onClick={() => setIsOpen(true)}>
          <AddIcon />
          Add bucket
        </button>
      )}
    </div>
  );
}
