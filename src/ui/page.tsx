import type { ReactNode } from "react";
import styles from "./page.module.css";

type PageProps = {
  title: string;
  /** What sits beside the title, such as tabs or the screen's main action. */
  tools?: ReactNode;
  /** Whether the content takes the whole space and does its own scrolling. */
  fill?: boolean;
  children: ReactNode;
};

/** A screen inside the app frame: its title, and content that scrolls under it. */
export function Page({ title, tools, fill, children }: PageProps) {
  return (
    <>
      <header className={styles.header}>
        <h1>{title}</h1>
        {tools}
      </header>
      <div className={fill ? styles.fill : styles.content}>{children}</div>
    </>
  );
}
