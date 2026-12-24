import { CloseIcon } from "./icons";
import styles from "./refusal.module.css";

type RefusalProps = {
  reason?: string | null;
  /** Takes the message away. */
  onClose: () => void;
};

/** Says why a change wasn't made until someone closes it, and nothing when there is no reason. */
export function Refusal({ reason, onClose }: RefusalProps) {
  return reason ? (
    <div className={styles.refusal}>
      <p role="alert">{reason}</p>
      <button type="button" aria-label="Dismiss this message" onClick={onClose}>
        <CloseIcon />
      </button>
    </div>
  ) : null;
}
