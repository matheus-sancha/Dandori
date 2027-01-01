import type { Metadata } from "next";
import { cookies } from "next/headers";
import { listAgentWork } from "@/server/agent-work";
import { requirePerson } from "@/server/people";
import { listTeamRepos } from "@/server/team-work";
import { Agents } from "./agents";
import { readView, viewCookie } from "./view";

export const metadata: Metadata = { title: "Agents" };

/** What each agent in your projects is working on now, and who reports to whom. */
export default async function AgentsPage() {
  const person = await requirePerson("/agents");
  const [agents, teamRepos, kept] = await Promise.all([listAgentWork(person), listTeamRepos(person), cookies()]);
  return (
    <Agents
      fromServer={agents}
      viewer={{ id: person.id, name: person.name }}
      lastView={readView(kept.get(viewCookie)?.value) ?? "cards"}
      teamRepoCount={teamRepos.length}
    />
  );
}
