import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { afterEach, beforeEach, expect, test } from "vitest";
import { connectionConfig } from "../db/connection.ts";
import { migrate } from "../db/migrate.ts";
import { createDatabase, query } from "./support/database.ts";

let database: Awaited<ReturnType<typeof createDatabase>>;
let folder: URL;

beforeEach(async () => {
  database = await createDatabase();
  folder = pathToFileURL(`${await mkdtemp(join(tmpdir(), "migrations-"))}/`);
});

afterEach(() => database.drop());

const add = (name: string, sql: string) => writeFile(new URL(name, folder), sql);

test("applies new migrations in name order, each one once", async () => {
  await add("0002_row.sql", "insert into dandori.things values (1)");
  await add("0001_table.sql", "create table dandori.things (id int)");
  expect(await migrate(database.url, folder)).toEqual(["0001_table.sql", "0002_row.sql"]);

  await add("0003_row.sql", "insert into dandori.things values (2)");
  expect(await migrate(database.url, folder)).toEqual(["0003_row.sql"]);
  expect(await query(database.url, "select id from dandori.things order by id")).toEqual([{ id: 1 }, { id: 2 }]);
});

test("leaves the database as it was when a migration fails", async () => {
  await add("0001_table.sql", "create table dandori.things (id int)");
  await add("0002_broken.sql", "insert into dandori.missing values (1)");
  await expect(migrate(database.url, folder)).rejects.toThrow("dandori.missing");
  expect(await query(database.url, "select to_regclass('dandori.things') as things")).toEqual([{ things: null }]);
});

test("two runs at the same time apply each migration once", async () => {
  await add("0001_table.sql", "create table dandori.things (id int)");
  const runs = await Promise.all([migrate(database.url, folder), migrate(database.url, folder)]);
  expect(runs.flat()).toEqual(["0001_table.sql"]);
});

test("pauses from before they were kept come from the activity, on the day it was in Dandori", async () => {
  const migrations = new URL("../db/migrations/", import.meta.url);
  await cp(migrations, folder, { recursive: true });
  await rm(new URL("0008_dependencies.sql", folder));
  await migrate(database.url, folder);
  const ids = { person: crypto.randomUUID(), project: crypto.randomUUID(), task: crypto.randomUUID(), subtask: crypto.randomUUID() };
  await query(database.url, "insert into dandori.people (id, github_login, name) values ($1, 'ada-l', 'Ada')", [ids.person]);
  await query(database.url, "insert into dandori.projects (id, name, start_date) values ($1, 'Spring fair', '2026-12-01')", [ids.project]);
  await query(database.url, "insert into dandori.tasks (id, project_id, title, status) values ($1, $2, 'Book the hall', 'Paused')", [
    ids.task,
    ids.project,
  ]);
  await query(database.url, "insert into dandori.subtasks (id, task_id, project_id, title) values ($1, $2, $3, 'Ask for the key')", [
    ids.subtask,
    ids.task,
    ids.project,
  ]);
  // The first and the last one are late in the evening in São Paulo, when it is already the next day in UTC.
  const entries: [at: string, changes: object, subtask?: string][] = [
    ["2026-12-11T01:30Z", { status: { from: "", to: "Paused" } }],
    // Another change of the task doesn't end its pause.
    ["2026-12-12T15:00Z", { title: { from: "", to: "Book the hall" } }],
    ["2026-12-13T15:00Z", { status: { from: "", to: "On Going" } }],
    // Neither does a subtask that is paused pause its task.
    ["2026-12-15T15:00Z", { status: { from: "", to: "Paused" } }, ids.subtask],
    ["2026-12-21T01:30Z", { status: { from: "", to: "Paused" } }],
  ];
  for (const [at, changes, subtask] of entries) {
    await query(
      database.url,
      `insert into dandori.activity_entries (project_id, task_id, author_id, at, action, changes, subtask_id)
       values ($1, $2, $3, $4, 'moved the task', $5, $6)`,
      [ids.project, ids.task, ids.person, at, changes, subtask],
    );
  }

  expect(await migrate(database.url, migrations)).toContain("0008_dependencies.sql");
  expect(await query(database.url, "select began_on::text, ended_on::text from dandori.pauses order by id")).toEqual([
    { began_on: "2026-12-10", ended_on: "2026-12-13" },
    { began_on: "2026-12-20", ended_on: null },
  ]);
});

test("someone who signed in before the daily email gets it at the address that Supabase has from GitHub", async () => {
  const migrations = new URL("../db/migrations/", import.meta.url);
  await cp(migrations, folder, { recursive: true });
  await rm(new URL("0018_daily_email.sql", folder));
  await migrate(database.url, folder);
  const [ada, grace] = [crypto.randomUUID(), crypto.randomUUID()];
  await query(database.url, "insert into dandori.people (id, github_login, name) values ($1, 'ada-l', 'Ada'), ($2, 'grace-h', 'Grace')", [ada, grace]);
  await query(database.url, "create schema auth");
  await query(database.url, "create table auth.identities (user_id uuid, provider text, identity_data jsonb)");
  await query(database.url, "insert into auth.identities values ($1, 'github', $2), ($1, 'google', $3), ($4, 'github', $5)", [
    ada,
    { email: "ada-l@example.com" },
    { email: "other@example.com" },
    grace,
    { email: "" },
  ]);

  expect(await migrate(database.url, migrations)).toContain("0018_daily_email.sql");
  expect(await query(database.url, "select name, email from dandori.people order by name")).toEqual([
    { name: "Ada", email: "ada-l@example.com" },
    { name: "Grace", email: null },
  ]);
});

test("a link from before Dandori kept what it is counts as a pull request when only that can have its state", async () => {
  const migrations = new URL("../db/migrations/", import.meta.url);
  await cp(migrations, folder, { recursive: true });
  await rm(new URL("0021_schedule_key.sql", folder));
  await migrate(database.url, folder);
  await query(database.url, "insert into dandori.projects (name, start_date) values ('Spring fair', '2026-12-01')");
  await query(database.url, "insert into dandori.tasks (project_id, title) select id, 'Book the hall' from dandori.projects");
  await query(
    database.url,
    `insert into dandori.github_links (task_id, repo, number, title, state)
     select tasks.id, 'ada-l/fair', number, 'Add the map', state
     from dandori.tasks, (values (1, 'open'), (2, 'closed'), (3, 'draft'), (4, 'merged')) as links (number, state)`,
  );

  expect(await migrate(database.url, migrations)).toEqual(["0021_schedule_key.sql"]);
  expect(await query(database.url, "select state, is_pull_request as kind from dandori.github_links order by number")).toEqual([
    { state: "open", kind: null },
    { state: "closed", kind: null },
    { state: "draft", kind: true },
    { state: "merged", kind: true },
  ]);
});

test("a Supabase database has to prove who it is, and one on your computer doesn't", () => {
  const address = "postgres://postgres.abc:pw@aws-0-sa-east-1.pooler.supabase.com:6543/postgres";
  for (const url of [address, `${address}?sslmode=no-verify`, `${address}?ssl=false`, `${address}?sslrootcert=other.crt`]) {
    const client = new pg.Client(connectionConfig(url));
    expect(client.ssl).toEqual({ ca: expect.stringContaining("BEGIN CERTIFICATE") });
  }
  expect(connectionConfig("postgres://postgres:pw@localhost:5432/dandori").ssl).toBeUndefined();
});
