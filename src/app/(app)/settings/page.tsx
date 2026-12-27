import type { Metadata } from "next";
import { listAgents } from "@/server/agents";
import { requirePerson } from "@/server/people";
import { listTeamRepos } from "@/server/team-work";
import { Page } from "@/ui/page";
import { Agents } from "./agents";
import { TeamRepos } from "./team-repos";

export const metadata: Metadata = { title: "Settings" };

/** What is a person's own, and not a project's. */
export default async function Settings() {
  const person = await requirePerson("/settings");
  const [agents, teamRepos] = await Promise.all([listAgents(person), listTeamRepos(person)]);
  return (
    <Page title="Settings">
      <Agents agents={agents} />
      <TeamRepos repos={teamRepos} />
    </Page>
  );
}
