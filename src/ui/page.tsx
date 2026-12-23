import type { ReactNode } from "react";
import styles from "./page.module.css";

/** A screen inside the app frame: its title, and content that scrolls under it. */
export function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <header className={styles.header}>
        <h1>{title}</h1>
      </header>
      <div className={styles.content}>{children}</div>
    </>
  );
}
