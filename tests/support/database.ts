import pg from "pg";

const serverUrl = process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/postgres";

/** Creates an empty database for one test run or one test. */
export async function createDatabase() {
  const name = `dandori_test_${crypto.randomUUID().replaceAll("-", "")}`;
  await query(serverUrl, `create database ${name}`);
  const url = new URL(serverUrl);
  url.pathname = name;
  return { url: url.href, drop: () => query(serverUrl, `drop database ${name} with (force)`) };
}

export async function query(databaseUrl: string, sql: string, values: unknown[] = []) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    return (await client.query(sql, values)).rows;
  } finally {
    await client.end();
  }
}
