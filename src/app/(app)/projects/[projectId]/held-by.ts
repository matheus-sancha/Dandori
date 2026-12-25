import type { Member, Task } from "@/model";
import { findAssignees } from "./assignees";

/** Whose tasks the views of a project can be limited to. */
const holders = { people: "person", agents: "agent" } as const satisfies Record<string, Member["kind"]>;
export type HeldBy = keyof typeof holders;

/** Reads whose tasks an address limits a view to, or undefined when it shows all of them. */
export const readHeldBy = (value: unknown): HeldBy | undefined => (value === "people" || value === "agents" ? value : undefined);

/** The tasks that at least one of them is assigned to. One that both a person and an agent hold is in both. */
export const listHeldBy = (heldBy: HeldBy | undefined, tasks: Task[], members: Member[]): Task[] =>
  heldBy ? tasks.filter((task) => findAssignees(task, members).some(({ kind }) => kind === holders[heldBy])) : tasks;

/** This same page, with another choice and everything else as it is. */
export function showHeldBy(heldBy: HeldBy | undefined) {
  const { pathname, search } = window.location;
  const query = new URLSearchParams(search);
  if (heldBy) query.set("held", heldBy);
  else query.delete("held");
  window.history.replaceState(null, "", query.size > 0 ? `${pathname}?${query}` : pathname);
}
