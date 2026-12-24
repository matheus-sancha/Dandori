import type { MouseEvent } from "react";
import { CloseIcon } from "./icons";
import styles from "./refusal.module.css";

type RefusalProps = {
  reason?: string | null;
  /** Takes the message away. */
  onClose: () => void;
};

/** A field sends what was typed when the focus leaves it, and closing the message about it shouldn't do that. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/** Says why a change wasn't made until someone closes it, and nothing when there is no reason. */
export function Refusal({ reason, onClose }: RefusalProps) {
  return reason ? (
    <div className={styles.refusal}>
      <p role="alert">{reason}</p>
      <button type="button" aria-label="Dismiss this message" onMouseDown={keepFocus} onClick={onClose}>
        <CloseIcon />
      </button>
    </div>
  ) : null;
}
