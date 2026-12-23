import type { Person } from "@/server/people";
import { Avatar } from "@/ui/avatar";
import { Button } from "@/ui/button";
import { ChevronDownIcon } from "@/ui/icons";
import { signOut } from "../actions";
import styles from "./frame.module.css";

/** Who is signed in, and the way to sign out. */
export function AccountMenu({ person }: { person: Person }) {
  return (
    <>
      <button type="button" className={styles.account} popoverTarget="account-menu" aria-label={`Account: ${person.name}`}>
        <span className={styles.accountName}>{person.name}</span>
        <Avatar name={person.name} />
        <ChevronDownIcon />
      </button>
      <div id="account-menu" popover="auto" className={styles.accountMenu}>
        <p>
          <strong>{person.name}</strong>
        </p>
        <p className={styles.githubLogin}>{person.githubLogin} on GitHub</p>
        <form action={signOut}>
          <Button>Sign out</Button>
        </form>
      </div>
    </>
  );
}
