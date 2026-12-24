import styles from "./refusal.module.css";

/** Says why a change wasn't made, and nothing when there is no reason. */
export function Refusal({ reason }: { reason?: string | null }) {
  return reason ? (
    <p role="alert" className={styles.refusal}>
      {reason}
    </p>
  ) : null;
}
