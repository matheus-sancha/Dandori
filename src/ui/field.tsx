import type { ReactNode } from "react";
import { Refusal } from "./refusal";
import styles from "./field.module.css";

type FieldProps = {
  label: string;
  /** For a field that is clear without its label. Screen readers still say it. */
  hideLabel?: boolean;
  /** Why the last value wasn't taken, and what takes that message away. */
  refusal?: { reason: string | null; onClose: () => void };
  /** The input, select or textarea. */
  children: ReactNode;
};

/** Something to fill in, under its label. */
export function Field({ label, hideLabel, refusal, children }: FieldProps) {
  return (
    <div className={styles.field}>
      <label>
        <span className={hideLabel ? styles.hiddenLabel : styles.label}>{label}</span>
        {children}
      </label>
      {refusal && <Refusal {...refusal} />}
    </div>
  );
}
