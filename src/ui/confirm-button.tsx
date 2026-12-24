"use client";

import { useRef } from "react";
import { Button } from "./button";
import styles from "./dialog.module.css";

type ConfirmButtonProps = {
  /** What it does, in a word or two. It is asked again before it happens. */
  action: string;
  /** The whole action, for a screen that has the same button more than once. */
  fullAction: string;
  /** What will happen, and what it changes. */
  consequence: string;
  disabled?: boolean;
  onConfirm: () => void;
};

/** A button for something that isn't easy to take back, so it asks first. */
export function ConfirmButton({ action, fullAction, consequence, disabled, onConfirm }: ConfirmButtonProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <Button type="button" aria-label={fullAction} disabled={disabled} onClick={() => dialog.current!.showModal()}>
        {action}
      </Button>
      <dialog ref={dialog} className={styles.dialog} aria-label={fullAction}>
        <h2>{fullAction}?</h2>
        <p>{consequence}</p>
        <form method="dialog" className={styles.actions}>
          <Button>Cancel</Button>
          <Button primary onClick={onConfirm}>
            {action}
          </Button>
        </form>
      </dialog>
    </>
  );
}
