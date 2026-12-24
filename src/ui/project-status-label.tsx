import type { ProjectStatus } from "@/project-status";
import { CheckmarkIcon, CircleIcon, ErrorIcon, WarningIcon } from "./icons";
import styles from "./project-status-label.module.css";

const icons = {
  "Off track": ErrorIcon,
  "At risk": WarningIcon,
  "On track": CheckmarkIcon,
  "Not started": CircleIcon,
  Completed: CheckmarkIcon,
} satisfies Record<ProjectStatus["name"], unknown>;

/** How a project is doing, with the reason under it. */
export function ProjectStatusLabel({ status: { name, reason } }: { status: ProjectStatus }) {
  const Icon = icons[name];
  return (
    <span className={styles.status} data-status={name}>
      <Icon />
      <span>
        <span>{name}</span> <small>{reason}</small>
      </span>
    </span>
  );
}
