import { readdir, readFile } from "node:fs/promises";
import pg from "pg";
import { connectionConfig } from "./connection.ts";

const migrationsFolder = new URL("./migrations/", import.meta.url);
// Any fixed number works, as long as nothing else in the database locks on it.
const migrationLock = 4_201_326;

/** Applies the migrations the database doesn't have yet, in name order, and returns their names. */
export async function migrate(databaseUrl: string, folder: URL = migrationsFolder): Promise<string[]> {
  const files = (await readdir(folder)).filter((name) => name.endsWith(".sql")).sort();
  const client = new pg.Client(connectionConfig(databaseUrl));
  await client.connect();
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock($1)", [migrationLock]);
    await client.query("create schema if not exists dandori");
    await client.query(
      "create table if not exists dandori.migrations (name text primary key, applied_at timestamptz not null default now())",
    );
    const { rows } = await client.query<{ name: string }>("select name from dandori.migrations");
    const done = new Set(rows.map((row) => row.name));
    const pending = files.filter((name) => !done.has(name));
    for (const name of pending) {
      await client.query(await readFile(new URL(name, folder), "utf8"));
      await client.query("insert into dandori.migrations (name) values ($1)", [name]);
    }
    await client.query("commit");
    return pending;
  } finally {
    // Closing the connection also undoes a migration that failed halfway.
    await client.end();
  }
}
