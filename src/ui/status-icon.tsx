import { isMilestone, type Task, type TaskStatus } from "@/model";
import { CancelIcon, CheckmarkIcon, CircleIcon, EyeIcon, HalfCircleIcon, MilestoneFilledIcon, MilestoneIcon, PauseIcon } from "./icons";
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

/** A task's status, or a diamond for a milestone, which is filled once it is reached. */
export function TaskIcon({ task }: { task: Pick<Task, "status" | "duration"> }) {
  if (!isMilestone(task) || task.status === "Cancelled") return <StatusIcon status={task.status} />;
  const isReached = task.status === "Completed";
  return (
    <span className={styles.icon} role="img" aria-label={isReached ? "Reached milestone" : "Milestone"}>
      {isReached ? <MilestoneFilledIcon /> : <MilestoneIcon />}
    </span>
  );
}
