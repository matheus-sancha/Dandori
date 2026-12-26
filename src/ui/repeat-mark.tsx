import type { Repeat } from "@/model";
import { RepeatIcon } from "./icons";
import { describeRecurrence } from "./recurrence-words";

/** Tells a repeat of a recurring task apart from the tasks in the plan, and says how often it comes when you point at it. */
export function RepeatMark({ repeat }: { repeat: Repeat }) {
  const label = `Repeats ${describeRecurrence(repeat.recurrence)}`;
  return (
    <span role="img" aria-label={label} title={label}>
      <RepeatIcon />
    </span>
  );
}
