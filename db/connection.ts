import type { ClientConfig } from "pg";
import { supabaseCa } from "./supabase-ca.ts";

/** How to connect to the database at this URL. Supabase's servers are only trusted with its own certificate. */
export function connectionConfig(databaseUrl: string): ClientConfig {
  const isSupabase = /\.supabase\.(co|com)$/.test(new URL(databaseUrl).hostname);
  return { connectionString: databaseUrl, ...(isSupabase && { ssl: { ca: supabaseCa } }) };
}
