import { hash, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { agentIcons, type Agent, type Outcome, type Person } from "@/model";
import { isAllowed } from "./config";
import { database } from "./database";
import { participant } from "./projects";

/*
 * The agents that people create, and the tokens that agents act with. Only an agent's owner can change it, so each
 * change here also asks for the agent by its owner. What agents do in projects goes through commands.ts, as for everyone.
 */

const noSuchAgent = "There is no such agent, or it isn't yours.";
const agentId = z.uuid(noSuchAgent);
const look = {
  name: z.string().trim().min(1, "Give the agent a name.").max(100, "Keep the agent's name under 100 characters."),
  icon: z.enum(agentIcons, "There is no such icon for an agent."),
};
const reportsTo = z.uuid(noSuchAgent).nullable().optional();
export const createAgentInput = z.object(look);
const newAgentInput = z.object({ ...look, reportsTo });
/** Without `reportsTo`, that stays as it is. */
const updateAgentInput = z.object({ agentId, ...look, reportsTo });

/** The start of every agent's token. It tells one from a person's sign-in, and lets tools that look for leaked secrets find it. */
const tokenStart = "dandori_";
export const isAgentToken = (token: string) => token.startsWith(tokenStart);

/** 256 random bits can't be guessed, so a fast hash protects them. */
export const createToken = (start = tokenStart) => start + randomBytes(32).toString("base64url");
export const hashToken = (token: string) => hash("sha256", token);

/** The agent that this token belongs to now. A replaced or revoked token has none, and neither has one of an owner who may no longer use Dandori. */
export async function getAgent(token: string): Promise<Agent | null> {
  const { rows } = await database().query<{ agent: Agent; ownerLogin: string }>(
    `select ${participant} as agent, owner_account.github_login as "ownerLogin" from dandori.people
     join dandori.people owner_account on owner_account.id = people.owner_id
     where people.token_hash = $1`,
    [hashToken(token)],
  );
  return rows[0] && isAllowed(rows[0].ownerLogin) ? rows[0].agent : null;
}

export type OwnedAgent = Agent & {
  isRevoked: boolean;
  /** The id of the other agent of this owner that it reports to. */
  reportsTo: string | null;
};

export async function listAgents(owner: Person, db: Pick<PoolClient, "query"> = database()): Promise<OwnedAgent[]> {
  const { rows } = await db.query<{ agent: OwnedAgent }>(
    `select ${participant} || jsonb_build_object('isRevoked', token_hash is null, 'reportsTo', reports_to) as agent from dandori.people
     where owner_id = $1 and deleted_at is null order by name, id`,
    [owner.id],
  );
  return rows.map(({ agent }) => agent);
}

/** Creates an agent and answers its token, which can't be read again. */
export async function createAgent(owner: Person, input: z.input<typeof newAgentInput>): Promise<Outcome<{ id: string; token: string }>> {
  const checked = newAgentInput.safeParse(input);
  if (!checked.success) return refuse(checked.error.issues[0]!.message);
  const { name, icon, reportsTo = null } = checked.data;
  const token = createToken();
  return changeTeam(owner, async (db) => {
    if (reportsTo && !(await listAgents(owner, db)).some(({ id }) => id === reportsTo)) return refuse(noSuchAgent);
    const { rows } = await db.query<Pick<Agent, "id">>(
      `insert into dandori.people (id, kind, name, icon, owner_id, token_hash, reports_to)
       values (gen_random_uuid(), 'agent', $1, $2, $3, $4, $5) returning id`,
      [name, icon, owner.id, hashToken(token), reportsTo],
    );
    return { ok: true, value: { id: rows[0]!.id, token } };
  });
}

/** Gives an agent another name or icon, also on what it did before, and says which other agent it reports to. */
export async function updateAgent(owner: Person, input: z.input<typeof updateAgentInput>): Promise<Outcome<null>> {
  const checked = updateAgentInput.safeParse(input);
  if (!checked.success) return refuse(checked.error.issues[0]!.message);
  const { agentId, name, icon, reportsTo } = checked.data;
  return changeTeam(owner, async (db) => {
    const agents = await listAgents(owner, db);
    const agent = agents.find(({ id }) => id === agentId);
    if (!agent) return refuse(noSuchAgent);
    const reason = reportsTo && findCircle(agents, { ...agent, name }, reportsTo);
    if (reason) return refuse(reason);
    const manager = reportsTo === undefined ? agent.reportsTo : reportsTo;
    return changeOwn(owner, agentId, "name = $3, icon = $4, reports_to = $5", [name, icon, manager], { db });
  });
}

/** Why an agent can't report to another one, or null when it can: following who reports to whom has to end somewhere. */
function findCircle(agents: OwnedAgent[], agent: OwnedAgent, managerId: string): string | null {
  const find = (id: string | null) => agents.find((other) => other.id === id);
  const manager = find(managerId);
  if (!manager) return noSuchAgent;
  if (manager.id === agent.id) return "An agent can't report to itself.";
  const above: string[] = [];
  for (let next = find(manager.reportsTo); next; next = find(next.reportsTo)) {
    if (next.id === agent.id) {
      const chain = [...above, agent.name].join(", who reports to ");
      return `${agent.name} can't report to ${manager.name}, because ${manager.name} reports to ${chain}.`;
    }
    above.push(next.name);
  }
  return null;
}

/** Gives an agent a new token and answers it. The one it had stops working, and a revoked agent can work again. */
export async function replaceToken(owner: Person, agentId: string): Promise<Outcome<{ id: string; token: string }>> {
  const token = createToken();
  const outcome = await changeOwn(owner, agentId, "token_hash = $3", [hashToken(token)]);
  return outcome.ok ? { ok: true, value: { id: agentId, token } } : outcome;
}

/** Stops an agent's token. The agent stays in its projects, with its tasks and its name on what it did. */
export const revokeToken = (owner: Person, agentId: string): Promise<Outcome<null>> => changeOwn(owner, agentId, "token_hash = null");

/** Deletes an agent that is in no project any more. Its name stays on what it did, and who reported to it reports to nobody. */
export async function deleteAgent(owner: Person, agentId: string): Promise<Outcome<null>> {
  const outcome = await changeTeam(owner, async (db) => {
    const condition = "not exists (select from dandori.memberships where person_id = people.id)";
    const outcome = await changeOwn(owner, agentId, "token_hash = null, deleted_at = now(), reports_to = null", [], { db, condition });
    if (outcome.ok) await db.query("update dandori.people set reports_to = null where reports_to = $1", [agentId]);
    return outcome;
  });
  if (outcome.ok) return outcome;
  const agent = (await listAgents(owner)).find(({ id }) => id === agentId);
  if (!agent) return outcome;
  const { rows } = await database().query<{ name: string }>(
    "select name from dandori.projects join dandori.memberships on project_id = projects.id where person_id = $1 order by name, projects.id",
    [agentId],
  );
  const projects = new Intl.ListFormat("en").format(rows.map(({ name }) => name));
  return refuse(`${agent.name} is still in ${projects}. Remove it there under Members first.`);
}

async function changeOwn(
  owner: Person,
  id: string,
  fields: string,
  values: (string | null)[] = [],
  { db = database(), condition = "true" }: { db?: Pick<PoolClient, "query">; condition?: string } = {},
): Promise<Outcome<null>> {
  if (!agentId.safeParse(id).success) return refuse(noSuchAgent);
  const { rowCount } = await db.query(
    `update dandori.people set ${fields} where id = $1 and owner_id = $2 and deleted_at is null and ${condition}`,
    [id, owner.id, ...values],
  );
  return rowCount === 1 ? { ok: true, value: null } : refuse(noSuchAgent);
}

/** Makes one change at a time to who reports to whom among someone's agents, because two at once could make a circle. */
async function changeTeam<T>(owner: Person, write: (db: PoolClient) => Promise<Outcome<T>>): Promise<Outcome<T>> {
  const db = await database().connect();
  let broken: unknown;
  try {
    await db.query("begin");
    await db.query("select from dandori.people where id = $1 for no key update", [owner.id]);
    const outcome = await write(db);
    await db.query("commit");
    return outcome;
  } catch (error) {
    await db.query("rollback").catch((failure) => (broken = failure));
    throw error;
  } finally {
    db.release(broken !== undefined);
  }
}

const refuse = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
