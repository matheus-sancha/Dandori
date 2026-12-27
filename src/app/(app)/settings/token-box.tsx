"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import styles from "./agents.module.css";

type TokenBoxProps = {
  /** What it is the token of. */
  label: string;
  token: string;
  /** What the button that copies it says. */
  copy: string;
  onClose: () => void;
  /** What someone has to know before they close it. */
  children: ReactNode;
};

/** A new token, which is shown only this once. */
export function TokenBox({ label, token, copy, onClose, children }: TokenBoxProps) {
  const [isCopied, setIsCopied] = useState(false);
  return (
    <div className={styles.token} role="group" aria-label={label}>
      <p>{children}</p>
      <Field label={label} hideLabel>
        <input value={token} readOnly autoFocus onFocus={(event) => event.target.select()} />
      </Field>
      <div className={styles.buttons}>
        <Button
          type="button"
          primary
          // Where the browser doesn't allow it, the token can still be selected and copied by hand.
          onClick={() => navigator.clipboard.writeText(token).then(() => setIsCopied(true), () => setIsCopied(false))}
        >
          {copy}
        </Button>
        <Button type="button" onClick={onClose}>
          Done
        </Button>
        <span role="status">{isCopied && "Copied"}</span>
      </div>
    </div>
  );
}
