import { redirect } from "next/navigation";
import { cache } from "react";
import type { Participant, Person } from "@/model";
import { getAgent, isAgentToken } from "./agents";
import { getAppName } from "./apps";
import { isAllowed } from "./config";
import { database } from "./database";
import { getGithubAccount, getUserId, readAppToken, type GithubAccount } from "./session";

export type Visitor =
  | { status: "signed-out" }
  | { status: "not-allowed"; githubLogin: string }
  | { status: "allowed"; person: Person };

/** Who is asking for this page. */
export const getVisitor = cache(async (): Promise<Visitor> => {
  const userId = await getUserId();
  if (!userId) return { status: "signed-out" };

  const known = await findAllowedPerson(userId);
  if (known) return { status: "allowed", person: known };

  // New here, added to the list later or no longer on it.
  const account = await getGithubAccount();
  if (!account) return { status: "signed-out" };
  if (!isAllowed(account.login)) return { status: "not-allowed", githubLogin: account.login };
  const person: Person = { id: userId, kind: "person", githubLogin: account.login, name: account.name };
  await savePerson(person);
  return { status: "allowed", person };
});

/** The person asking for this page. Anyone else is sent to sign in, and then back to `path`. */
export async function requirePerson(path: string): Promise<Person> {
  const visitor = await getVisitor();
  if (visitor.status === "signed-out") redirect(`/login?next=${encodeURIComponent(path)}`);
  if (visitor.status === "not-allowed") redirect("/not-allowed");
  return visitor.person;
}

/**
 * Who a request to the MCP endpoint acts as: an agent, or the person an app such as Claude acts for. It is null when the
 * token isn't valid. So it is when the app has no name here, because its changes would look as if the person made them.
 */
export async function getCaller(token: string): Promise<Participant | null> {
  if (isAgentToken(token)) return getAgent(token);
  const signIn = await readAppToken(token);
  const app = signIn && (await getAppName(signIn.appId));
  const person = app && (await findAllowedPerson(signIn.userId));
  return person ? { ...person, app } : null;
}

/** Keeps someone's username and name as they are on GitHub now. Does nothing for someone who was never let in. */
export async function updatePerson(id: string, account: GithubAccount) {
  await database().query("update dandori.people set github_login = $2, name = $3 where id = $1", [
    id,
    account.login,
    account.name,
  ]);
}

async function findAllowedPerson(id: string): Promise<Person | null> {
  const { rows } = await database().query<Person>(
    `select id, kind, github_login as "githubLogin", name from dandori.people where id = $1 and kind = 'person'`,
    [id],
  );
  const person = rows[0];
  return person && isAllowed(person.githubLogin) ? person : null;
}

async function savePerson({ id, githubLogin, name }: Person) {
  await database().query(
    `insert into dandori.people (id, github_login, name) values ($1, $2, $3)
     on conflict (id) do update set github_login = excluded.github_login, name = excluded.name`,
    [id, githubLogin, name],
  );
}
