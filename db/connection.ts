import type { ClientConfig } from "pg";
import { supabaseCa } from "./supabase-ca.ts";

/** How to connect to the database at this URL. Supabase's servers are only trusted with its own certificate. */
export function connectionConfig(databaseUrl: string): ClientConfig {
  const url = new URL(databaseUrl);
  if (!/\.supabase\.(co|com)$/.test(url.hostname)) return { connectionString: databaseUrl };
  // Left in the URL, it would replace the `ssl` below.
  url.searchParams.delete("sslmode");
  return { connectionString: url.href, ssl: { ca: supabaseCa } };
}
