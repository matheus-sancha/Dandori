import type { Metadata } from "next";
import { listAgentWork } from "@/server/agent-work";
import { requirePerson } from "@/server/people";
import { Page } from "@/ui/page";
import { Agents } from "./agents";

export const metadata: Metadata = { title: "Agents" };

/** What each agent in your projects is working on now. */
export default async function AgentsPage() {
  const person = await requirePerson("/agents");
  return (
    <Page title="Agents">
      <Agents fromServer={await listAgentWork(person)} viewer={person.id} />
    </Page>
  );
}
