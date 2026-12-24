import type { Priority } from "@/model";
import { ImportantIcon, LowIcon, MediumIcon, UrgentIcon } from "./icons";
import styles from "./priority-icon.module.css";

const icons = { Urgent: UrgentIcon, Important: ImportantIcon, Medium: MediumIcon, Low: LowIcon } satisfies Record<Priority, unknown>;

/** A task's priority as Planner draws it. Say the priority itself in words nearby. */
export function PriorityIcon({ priority }: { priority: Priority }) {
  const Icon = icons[priority];
  return (
    <span className={styles.icon} data-priority={priority}>
      <Icon />
    </span>
  );
}
