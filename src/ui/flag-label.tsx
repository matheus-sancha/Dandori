import type { Flag } from "@/flags";
import { BlockedIcon, QuietIcon } from "./icons";
import styles from "./flag-label.module.css";

/** One of a task's flags, in its colour. */
export const FlagLabel = ({ flag: { name, label } }: { flag: Flag }) => (
  <span className={styles.flag} data-flag={name}>
    {name === "Blocked" ? <BlockedIcon /> : <QuietIcon />}
    {label}
  </span>
);
