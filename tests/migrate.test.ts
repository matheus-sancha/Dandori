import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { afterEach, beforeEach, expect, test } from "vitest";
import { migrate } from "../db/migrate.ts";

const serverUrl = process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/postgres";

let databaseUrl: string;
let folder: URL;

beforeEach(async () => {
  const name = `dandori_test_${crypto.randomUUID().replaceAll("-", "")}`;
  await query(serverUrl, `create database ${name}`);
  const url = new URL(serverUrl);
  url.pathname = name;
  databaseUrl = url.href;
  folder = pathToFileURL(`${await mkdtemp(join(tmpdir(), "migrations-"))}/`);
});

afterEach(async () => {
  await query(serverUrl, `drop database ${new URL(databaseUrl).pathname.slice(1)}`);
});

async function query(url: string, sql: string) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query(sql)).rows;
  } finally {
    await client.end();
  }
}

const add = (name: string, sql: string) => writeFile(new URL(name, folder), sql);

test("applies new migrations in name order, each one once", async () => {
  await add("0002_row.sql", "insert into dandori.things values (1)");
  await add("0001_table.sql", "create table dandori.things (id int)");
  expect(await migrate(databaseUrl, folder)).toEqual(["0001_table.sql", "0002_row.sql"]);

  await add("0003_row.sql", "insert into dandori.things values (2)");
  expect(await migrate(databaseUrl, folder)).toEqual(["0003_row.sql"]);
  expect(await query(databaseUrl, "select id from dandori.things order by id")).toEqual([{ id: 1 }, { id: 2 }]);
});

test("leaves the database as it was when a migration fails", async () => {
  await add("0001_table.sql", "create table dandori.things (id int)");
  await add("0002_broken.sql", "insert into dandori.missing values (1)");
  await expect(migrate(databaseUrl, folder)).rejects.toThrow("dandori.missing");
  expect(await query(databaseUrl, "select to_regclass('dandori.things') as things")).toEqual([{ things: null }]);
});

test("two runs at the same time apply each migration once", async () => {
  await add("0001_table.sql", "create table dandori.things (id int)");
  const runs = await Promise.all([migrate(databaseUrl, folder), migrate(databaseUrl, folder)]);
  expect(runs.flat()).toEqual(["0001_table.sql"]);
});
