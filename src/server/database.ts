import { attachDatabasePool } from "@vercel/functions";
import pg from "pg";
import { connectionConfig } from "../../db/connection";
import { databaseUrl } from "./config";

let pool: pg.Pool | undefined;

/** The connections to Dandori's database, shared by every request this server handles. */
export function database(): pg.Pool {
  if (!pool) {
    // Small, because each running copy of the app has its own and the free database allows few.
    pool = new pg.Pool({ ...connectionConfig(databaseUrl()), max: 5, idleTimeoutMillis: 5_000 });
    // Without a listener, a connection that drops while idle would stop the whole server.
    pool.on("error", (error) => console.error("A database connection dropped:", error));
    attachDatabasePool(pool);
  }
  return pool;
}
