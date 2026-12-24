import type { TaskStatus } from "@/model";
import { StatusIcon } from "@/ui/status-icon";
import styles from "./status-circle.module.css";

type StatusCircleProps = {
  status: TaskStatus;
  /** What a click does, in words, and doing it. Left out where nothing can be completed. */
  complete?: { label: string; run: () => void } | null;
};

/** The circle before the title of a task or subtask, which completes it, as in Planner. */
export const StatusCircle = ({ status, complete }: StatusCircleProps) =>
  complete ? (
    <button type="button" className={styles.circle} aria-label={complete.label} onClick={complete.run}>
      <StatusIcon status={status} />
    </button>
  ) : (
    <span className={styles.circle}>
      <StatusIcon status={status} />
    </span>
  );
