import { redirect } from "next/navigation";
import { cache } from "react";
import { isAllowed } from "./config";
import { database } from "./database";
import { getGithubAccount, getUserId, getUserIdFromAccessToken, type GithubAccount } from "./session";

/** Someone who uses Dandori. They are stored the first time they get in. */
export type Person = {
  id: string;
  githubLogin: string;
  name: string;
};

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
  const person = { id: userId, githubLogin: account.login, name: account.name };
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

/** The person an app such as Claude acts for, or null when it has to send them to sign in. */
export async function getPersonFromAccessToken(token: string): Promise<Person | null> {
  const userId = await getUserIdFromAccessToken(token);
  return userId ? findAllowedPerson(userId) : null;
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
    'select id, github_login as "githubLogin", name from dandori.people where id = $1',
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
