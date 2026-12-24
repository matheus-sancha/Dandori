"use client";

import type { Person } from "@/model";
import { Avatar } from "@/ui/avatar";
import { Button, ButtonLink } from "@/ui/button";
import { ChevronDownIcon } from "@/ui/icons";
import { signOut } from "../actions";
import styles from "./frame.module.css";

/** Who is signed in, the way to their settings and the way to sign out. */
export function AccountMenu({ person }: { person: Person }) {
  return (
    <>
      <button type="button" className={styles.account} popoverTarget="account-menu" aria-label={`Account: ${person.name}`}>
        <span className={styles.accountName}>{person.name}</span>
        <Avatar who={person} />
        <ChevronDownIcon />
      </button>
      <div id="account-menu" popover="auto" className={styles.accountMenu}>
        <p>
          <strong>{person.name}</strong>
        </p>
        <p className={styles.githubLogin}>{person.githubLogin} on GitHub</p>
        <div className={styles.accountActions}>
          {/* The menu would stay open over the next page. */}
          <ButtonLink href="/settings" onClick={(event) => event.currentTarget.closest<HTMLElement>("[popover]")!.hidePopover()}>
            Settings
          </ButtonLink>
          <form action={signOut}>
            <Button>Sign out</Button>
          </form>
        </div>
      </div>
    </>
  );
}
