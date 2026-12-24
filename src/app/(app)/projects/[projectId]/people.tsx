import type { Member } from "@/model";
import { Avatar, nameWithOwner } from "@/ui/avatar";
import { PersonAddIcon } from "@/ui/icons";
import styles from "./people.module.css";

/** As many people as fit on a card and in a row. */
const mostPeople = 4;

/** Who a task is assigned to, or a sign that nobody holds it. */
export function People({ assignees }: { assignees: Member[] }) {
  const names = assignees.map(nameWithOwner).join(", ");
  const label = names ? `Assigned to ${names}` : "Not assigned";
  // The last place says how many more there are.
  const shown = assignees.length > mostPeople ? assignees.slice(0, mostPeople - 1) : assignees;
  return (
    <span className={styles.people} role="img" aria-label={label} title={label}>
      {shown.map((member) => (
        <Avatar key={member.id} who={member} small />
      ))}
      {assignees.length > shown.length && <span>+{assignees.length - shown.length}</span>}
      {assignees.length === 0 && <PersonAddIcon />}
    </span>
  );
}
