import type { ReactNode } from "react";
import styles from "./dialog-page.module.css";

/** A page outside the app frame that says or asks one thing, such as signing in. */
export function DialogPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className={styles.page}>
      <p className={styles.brand}>Dandori</p>
      <div className={styles.card}>
        <h1>{title}</h1>
        {children}
      </div>
    </main>
  );
}
