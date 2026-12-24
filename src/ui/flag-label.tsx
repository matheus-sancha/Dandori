import type { Flag } from "@/flags";
import { BlockedIcon, QuietIcon, UnplacedIcon } from "./icons";
import styles from "./flag-label.module.css";

const icons = { Blocked: BlockedIcon, Quiet: QuietIcon, Unplaced: UnplacedIcon } satisfies Record<Flag["name"], unknown>;

/** One of a task's flags, in its colour. */
export const FlagLabel = ({ flag: { name, label } }: { flag: Flag }) => {
  const Icon = icons[name];
  return (
    <span className={styles.flag} data-flag={name}>
      <Icon />
      {label}
    </span>
  );
};
