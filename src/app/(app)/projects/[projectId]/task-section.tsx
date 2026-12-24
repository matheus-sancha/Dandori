import type { ReactNode } from "react";
import { Refusal } from "@/ui/refusal";
import styles from "./task-section.module.css";

type TaskSectionProps = {
  title: string;
  /** Why the last change to it was refused. */
  refusal: string | null;
  children: ReactNode;
};

/** One part of a task's details, under its own small heading. */
export const TaskSection = ({ title, refusal, children }: TaskSectionProps) => (
  <section className={styles.section} aria-label={title}>
    <h3>{title}</h3>
    {children}
    <Refusal reason={refusal} />
  </section>
);
