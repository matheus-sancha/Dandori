import type { ReactNode } from "react";
import { Refusal } from "./refusal";
import styles from "./field.module.css";

type FieldProps = {
  label: string;
  /** Why the last value wasn't taken. */
  reason?: string | null;
  /** The input, select or textarea. */
  children: ReactNode;
};

/** Something to fill in, under its label. */
export function Field({ label, reason, children }: FieldProps) {
  return (
    <div className={styles.field}>
      <label>
        <span className={styles.label}>{label}</span>
        {children}
      </label>
      <Refusal reason={reason} />
    </div>
  );
}
