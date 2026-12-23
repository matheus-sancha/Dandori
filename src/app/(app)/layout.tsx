import type { ReactNode } from "react";
import { getVisitor } from "@/server/people";
import { AccountMenu } from "./account-menu";
import styles from "./frame.module.css";
import { Navigation } from "./navigation";

/** The frame every screen sits in. */
export default async function Frame({ children }: { children: ReactNode }) {
  const visitor = await getVisitor();
  // The page sends them to sign in, because only it knows where to come back to.
  if (visitor.status !== "allowed") return children;

  return (
    <div className={styles.frame}>
      <header className={styles.title}>
        <strong>Dandori</strong>
        <AccountMenu person={visitor.person} />
      </header>
      <Navigation />
      <main className={styles.screen}>{children}</main>
    </div>
  );
}
