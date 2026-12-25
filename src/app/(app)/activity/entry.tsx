import Link from "next/link";
import type { ComponentProps } from "react";
import type { ActivityEntry } from "@/model";
import { nameAuthor } from "@/ui/author-words";
import { Avatar } from "@/ui/avatar";
import { FlagLabel } from "@/ui/flag-label";
import styles from "./entry.module.css";

type EntryProps = {
  entry: ActivityEntry;
  /** Where the task's activity is. */
  address: string;
  /** What it happened to, and when. */
  place: string;
} & Pick<ComponentProps<typeof Link>, "onNavigate">;

/** One thing that happened to a task, which opens that task. */
export const Entry = ({ entry, address, place, onNavigate }: EntryProps) => (
  <Link href={address} className={styles.link} prefetch={false} onNavigate={onNavigate}>
    <Avatar who={entry.author} />
    <span className={styles.entry}>
      <span>
        <strong>{nameAuthor(entry)}</strong> {entry.kind === "note" ? "posted a note" : entry.text}
      </span>
      {entry.kind === "note" && (
        <span className={styles.note}>
          {entry.isBlocked && <FlagLabel flag={{ name: "Blocked", label: "Blocked" }} />}
          <span className={styles.text}>{entry.text}</span>
        </span>
      )}
      <span className={styles.place}>{place}</span>
    </span>
  </Link>
);
