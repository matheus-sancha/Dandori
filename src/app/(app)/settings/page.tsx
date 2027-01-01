import type { Metadata } from "next";
import { listAgents } from "@/server/agents";
import { requirePerson } from "@/server/people";
import { hasScheduleKey } from "@/server/schedule-key";
import { listAddedRepos } from "@/server/team-work";
import { Page } from "@/ui/page";
import { Agents } from "./agents";
import { ScheduleKey } from "./schedule-key";
import { TeamRepos } from "./team-repos";

export const metadata: Metadata = { title: "Settings" };

/** What is a person's own, and not a project's. */
export default async function Settings() {
  const person = await requirePerson("/settings");
  const [agents, teamRepos, hasKey] = await Promise.all([listAgents(person), listAddedRepos(person), hasScheduleKey(person)]);
  return (
    <Page title="Settings">
      <Agents agents={agents} />
      <TeamRepos repos={teamRepos} />
      <ScheduleKey hasKey={hasKey} />
    </Page>
  );
}
