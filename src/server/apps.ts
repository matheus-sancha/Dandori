import { database } from "./database";
import type { createCookieClient } from "./supabase";

/**
 * Keeps the names of the apps that the person signed in in this browser lets act for them. An app's token has only its
 * id, and Supabase doesn't tell the name to who asks with that token.
 */
export async function saveApps({ auth }: Awaited<ReturnType<typeof createCookieClient>>) {
  const { data, error } = await auth.oauth.listGrants();
  if (error) throw error;
  await database().query(
    `insert into dandori.apps (id, name) select * from unnest($1::uuid[], $2::text[])
     on conflict (id) do update set name = excluded.name`,
    [data.map(({ client }) => client.id), data.map(({ client }) => client.name || "an app")],
  );
}

/** What the app with this id is called, or null for one that nobody allowed on Dandori's own page. */
export async function getAppName(id: string): Promise<string | null> {
  const { rows } = await database().query<{ name: string }>("select name from dandori.apps where id = $1", [id]);
  return rows[0]?.name ?? null;
}
