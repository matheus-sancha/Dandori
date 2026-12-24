import type { TaskStatus } from "@/model";
import { CancelIcon, CheckmarkIcon, CircleIcon, EyeIcon, HalfCircleIcon, PauseIcon } from "./icons";
import styles from "./status-icon.module.css";

const icons = {
  "Not Started": CircleIcon,
  "On Going": HalfCircleIcon,
  "In Review": EyeIcon,
  Completed: CheckmarkIcon,
  Paused: PauseIcon,
  Cancelled: CancelIcon,
} satisfies Record<TaskStatus, unknown>;

/** A task's status as a small circle. Say the status itself in words nearby. */
export function StatusIcon({ status }: { status: TaskStatus }) {
  const Icon = icons[status];
  return (
    <span className={styles.icon} data-status={status}>
      <Icon />
    </span>
  );
}
