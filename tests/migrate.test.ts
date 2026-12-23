import { mkdtemp, writeFile } from "node:fs/promises";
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

test("a Supabase database has to prove who it is, and one on your computer doesn't", () => {
  const address = "postgres://postgres.abc:pw@aws-0-sa-east-1.pooler.supabase.com:6543/postgres";
  for (const url of [address, `${address}?sslmode=no-verify`, `${address}?ssl=false`, `${address}?sslrootcert=other.crt`]) {
    const client = new pg.Client(connectionConfig(url));
    expect(client.ssl).toEqual({ ca: expect.stringContaining("BEGIN CERTIFICATE") });
  }
  expect(connectionConfig("postgres://postgres:pw@localhost:5432/dandori").ssl).toBeUndefined();
});
