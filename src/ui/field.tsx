import type { ReactNode } from "react";
import { Refusal } from "./refusal";
import styles from "./field.module.css";

type FieldProps = {
  label: string;
  /** For a field that is clear without its label. Screen readers still say it. */
  hideLabel?: boolean;
  /** Why the last value wasn't taken. */
  reason?: string | null;
  /** The input, select or textarea. */
  children: ReactNode;
};

/** Something to fill in, under its label. */
export function Field({ label, hideLabel, reason, children }: FieldProps) {
  return (
    <div className={styles.field}>
      <label>
        <span className={hideLabel ? styles.hiddenLabel : styles.label}>{label}</span>
        {children}
      </label>
      <Refusal reason={reason} />
    </div>
  );
}
