import type { Agent, AgentIcon, Person } from "@/model";
import styles from "./avatar.module.css";
import {
  BookSearchIcon,
  BotIcon,
  ClipboardCheckmarkIcon,
  ClipboardTasksIcon,
  CodeIcon,
  GraduationIcon,
  PenIcon,
  TrendIcon,
} from "./icons";

type Pictured = Pick<Person, "kind" | "name"> | Pick<Agent, "kind" | "name" | "icon" | "owner">;

const agentIcons: Record<AgentIcon, () => React.ReactNode> = {
  Assistant: BotIcon,
  Engineer: CodeIcon,
  Researcher: BookSearchIcon,
  Reviewer: ClipboardCheckmarkIcon,
  Planner: ClipboardTasksIcon,
  Writer: PenIcon,
  Teacher: GraduationIcon,
  Analyst: TrendIcon,
};

/**
 * A person, as a circle with the first letter of their name, or an agent, as a hexagon with its icon, which names its owner
 * when it is pointed at. Put the name itself beside it.
 */
export function Avatar({ who, small }: { who: Pictured; small?: boolean }) {
  const size = small ? `${styles.avatar} ${styles.small}` : styles.avatar;
  if (who.kind === "agent") {
    return (
      <span className={size} title={nameWithOwner(who)} aria-hidden="true">
        <AgentPicture icon={who.icon} />
      </span>
    );
  }
  const [initial] = who.name;
  return (
    <span className={size} aria-hidden="true">
      {initial?.toUpperCase()}
    </span>
  );
}

/** The hexagon alone, for an agent that doesn't exist yet. */
export function AgentPicture({ icon }: { icon: AgentIcon }) {
  const Icon = agentIcons[icon];
  return (
    <span className={styles.agent}>
      <svg viewBox="0 0 24 24">
        <path d="M12 2.6 20.2 7.3v9.4L12 21.4 3.8 16.7V7.3z" />
      </svg>
      <Icon />
    </span>
  );
}

/** For where someone is named by a picture alone, or an agent by its name alone. */
export const nameWithOwner = (who: Pictured) => (who.kind === "agent" ? `${who.name} (agent of ${who.owner.name})` : who.name);
