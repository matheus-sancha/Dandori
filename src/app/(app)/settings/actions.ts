"use server";

import { refresh } from "next/cache";
import type { Outcome } from "@/model";
import * as agents from "@/server/agents";
import { requirePerson } from "@/server/people";

/* What someone can change about their agents. The rules are in agents.ts. */

type AgentFields = Parameters<typeof agents.createAgent>[1];

export async function createAgent(fields: AgentFields) {
  return show(await agents.createAgent(await requireOwner(), fields));
}

export async function updateAgent(agentId: string, { name, icon }: AgentFields) {
  return show(await agents.updateAgent(await requireOwner(), { agentId, name, icon }));
}

export async function replaceToken(agentId: string) {
  return show(await agents.replaceToken(await requireOwner(), agentId));
}

export async function revokeToken(agentId: string) {
  return show(await agents.revokeToken(await requireOwner(), agentId));
}

export async function deleteAgent(agentId: string) {
  return show(await agents.deleteAgent(await requireOwner(), agentId));
}

const requireOwner = () => requirePerson("/settings");

/** Shows the page as it is after a change that was made. */
function show<T>(outcome: Outcome<T>): Outcome<T> {
  if (outcome.ok) refresh();
  return outcome;
}
