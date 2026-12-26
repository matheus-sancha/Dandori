import type { ReactNode } from "react";
import { needsYou } from "@/server/brief";
import { getVisitor } from "@/server/people";
import { Logo } from "@/ui/logo";
import { AccountMenu } from "./account-menu";
import { FollowAddress } from "./follow-address";
import styles from "./frame.module.css";
import { Navigation } from "./navigation";
import { NeedsYouCount } from "./needs-you-count";
import { TaskSearch } from "./task-search";

/** The frame every screen sits in. */
export default async function Frame({ children }: { children: ReactNode }) {
  const visitor = await getVisitor();
  // The page sends them to sign in, because only it knows where to come back to.
  if (visitor.status !== "allowed") return children;

  const { length: count } = await needsYou(visitor.person);
  return (
    <NeedsYouCount fromServer={{ count }}>
      <FollowAddress />
      <div className={styles.frame}>
        <header className={styles.title}>
          <Logo height={22} />
          <TaskSearch />
          <AccountMenu person={visitor.person} />
        </header>
        <Navigation />
        <main className={styles.screen}>{children}</main>
      </div>
    </NeedsYouCount>
  );
}
