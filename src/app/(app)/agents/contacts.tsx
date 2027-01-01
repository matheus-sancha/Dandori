import type { AgentContact, AgentWork } from "@/model";
import { describeAge } from "@/ui/day";

/** The ids of the agents that are in touch with another one, from either side. */
export const listInTouch = (agents: AgentWork[]) =>
  new Set(agents.flatMap(({ agent, contacts }) => contacts.flatMap(({ to }) => [agent.id, to])));

/** Says what an agent had to do with another one last, or nothing when that is a while ago. */
export function LastContact({ work, agents }: { work: AgentWork; agents: AgentWork[] }) {
  const [last] = work.contacts;
  const other = agents.find(({ agent }) => agent.id === last?.to)?.agent;
  return last && other && <small>{`${describe(last, other.name)} · ${describeAge(last.age)}`}</small>;
}

const describe = ({ kind }: AgentContact, name: string) => (kind === "handed over" ? `Handed work to ${name}` : `Worked with ${name}`);
