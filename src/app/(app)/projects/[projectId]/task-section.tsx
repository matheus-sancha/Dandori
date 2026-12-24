import type { ReactNode } from "react";
import { Refusal } from "@/ui/refusal";
import styles from "./task-section.module.css";

type TaskSectionProps = {
  title: string;
  /** Stands in for the heading, which screen readers still say. */
  icon?: ReactNode;
  /** Why the last change to it was refused. */
  refusal: string | null;
  onCloseRefusal: () => void;
  children: ReactNode;
};

/** One part of a task's details, under its own small heading or beside an icon. */
export const TaskSection = ({ title, icon, refusal, onCloseRefusal, children }: TaskSectionProps) => (
  <section className={icon ? styles.row : styles.section} aria-label={title}>
    {icon ?? <h3>{title}</h3>}
    <div className={styles.content}>{children}</div>
    <Refusal reason={refusal} onClose={onCloseRefusal} />
  </section>
);
