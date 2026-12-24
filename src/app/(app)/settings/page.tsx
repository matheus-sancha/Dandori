import type { Metadata } from "next";
import { listAgents } from "@/server/agents";
import { requirePerson } from "@/server/people";
import { Page } from "@/ui/page";
import { Agents } from "./agents";

export const metadata: Metadata = { title: "Settings" };

/** What is a person's own, and not a project's. */
export default async function Settings() {
  const person = await requirePerson("/settings");
  return (
    <Page title="Settings">
      <Agents agents={await listAgents(person)} />
    </Page>
  );
}
