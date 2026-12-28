"use server";

import { refresh } from "next/cache";
import type { Outcome } from "@/model";
import * as agents from "@/server/agents";
import { requirePerson } from "@/server/people";
import * as scheduleKey from "@/server/schedule-key";
import * as teamWork from "@/server/team-work";

/*
 * What someone can change about their agents, their schedule key and their team. The rules are in agents.ts, schedule-key.ts
 * and team-work.ts.
 */

type AgentFields = Parameters<typeof agents.createAgent>[1];

export async function createAgent(fields: AgentFields) {
  return show(await agents.createAgent(await requireOwner(), fields));
}

export async function updateAgent(agentId: string, { name, icon, reportsTo }: AgentFields) {
  return show(await agents.updateAgent(await requireOwner(), { agentId, name, icon, reportsTo }));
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

export async function createScheduleKey() {
  return show(await scheduleKey.createScheduleKey(await requireOwner()));
}

export async function revokeScheduleKey() {
  return show(await scheduleKey.revokeScheduleKey(await requireOwner()));
}

export async function addTeamRepo(repo: string) {
  return show(await teamWork.addTeamRepo(await requireOwner(), repo));
}

export async function removeTeamRepo(repo: string) {
  return show(await teamWork.removeTeamRepo(await requireOwner(), repo));
}

const requireOwner = () => requirePerson("/settings");

/** Shows the page as it is after a change that was made. */
function show<T>(outcome: Outcome<T>): Outcome<T> {
  if (outcome.ok) refresh();
  return outcome;
}
