import type { Attention, Flag } from "@/flags";
import { BlockedIcon, EyeIcon, LateIcon, PersonWarningIcon, QuietIcon, UnplacedIcon } from "./icons";
import styles from "./flag-label.module.css";

const icons = {
  Blocked: BlockedIcon,
  "Needs reviewer": PersonWarningIcon,
  Quiet: QuietIcon,
  Late: LateIcon,
  Unplaced: UnplacedIcon,
  "In Review": EyeIcon,
} satisfies Record<(Flag | Attention)["name"], unknown>;

/** One of a task's flags, or why it needs attention, in its colour. */
export const FlagLabel = ({ flag: { name, label } }: { flag: Flag | Attention }) => {
  const Icon = icons[name];
  return (
    <span className={styles.flag} data-flag={name}>
      <Icon />
      {label}
    </span>
  );
};
