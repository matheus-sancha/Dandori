"use client";

import { useRef, useState } from "react";
import { Button } from "./button";
import { Field } from "./field";
import styles from "./dialog.module.css";

type ConfirmButtonProps = {
  /** What it does, in a word or two. It is asked again before it happens. */
  action: string;
  /** The whole action, for a screen that has the same button more than once. */
  fullAction: string;
  /** What will happen, and what it changes. */
  consequence: string;
  /** What someone has to type first, for something that can't be taken back at all. */
  typeFirst?: string;
  disabled?: boolean;
  onConfirm: () => void;
};

/** A button for something that isn't easy to take back, so it asks first. */
export function ConfirmButton({ action, fullAction, consequence, typeFirst, disabled, onConfirm }: ConfirmButtonProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState("");
  const isReady = typeFirst === undefined || typed.trim() === typeFirst;
  return (
    <>
      <Button type="button" aria-label={fullAction} disabled={disabled} onClick={() => dialog.current!.showModal()}>
        {action}
      </Button>
      <dialog ref={dialog} className={styles.dialog} aria-label={fullAction} onClose={() => setTyped("")}>
        <h2>{fullAction}?</h2>
        <p>{consequence}</p>
        {typeFirst !== undefined && (
          <div className={styles.typed}>
            <Field label={`Type “${typeFirst}” to go on`}>
              <input value={typed} autoComplete="off" onChange={(event) => setTyped(event.target.value)} />
            </Field>
          </div>
        )}
        <form method="dialog" className={styles.actions}>
          <Button>Cancel</Button>
          <Button primary disabled={!isReady} onClick={onConfirm}>
            {action}
          </Button>
        </form>
      </dialog>
    </>
  );
}
