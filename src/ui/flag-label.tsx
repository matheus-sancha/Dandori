import type { Flag } from "@/flags";
import { BlockedIcon, LateIcon, PersonWarningIcon, QuietIcon, UnplacedIcon } from "./icons";
import styles from "./flag-label.module.css";

const icons = {
  Blocked: BlockedIcon,
  "Needs reviewer": PersonWarningIcon,
  Quiet: QuietIcon,
  Late: LateIcon,
  Unplaced: UnplacedIcon,
} satisfies Record<Flag["name"], unknown>;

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
