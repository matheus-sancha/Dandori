function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`The setting ${name} is missing. See the README.`);
  return value;
}

export function supabaseUrl(): string {
  return required("SUPABASE_URL").replace(/\/+$/, "");
}

export function supabasePublishableKey(): string {
  return required("SUPABASE_PUBLISHABLE_KEY");
}

export function databaseUrl(): string {
  return required("DATABASE_URL");
}

/** Whether this GitHub account may use Dandori. GitHub logins ignore case. */
export function isAllowed(githubLogin: string): boolean {
  const allowed = required("ALLOWED_GITHUB_ACCOUNTS").toLowerCase().split(",");
  return allowed.some((login) => login.trim() === githubLogin.toLowerCase());
}

/** The day it is for Dandori, as YYYY-MM-DD. Everyone shares one time zone, so that a day means the same to all. */
export function today(): string {
  // Swedish writes dates this way.
  return new Date().toLocaleDateString("sv-SE", { timeZone: timeZone() });
}

export function timeZone(): string {
  return process.env.TIME_ZONE || "America/Sao_Paulo";
}

/** The address people and MCP clients use to reach this deployment, without a trailing slash. */
export function appUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, "");
  const vercelHost =
    process.env.VERCEL_ENV === "production"
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL
      : process.env.VERCEL_URL;
  return vercelHost ? `https://${vercelHost}` : "http://localhost:3000";
}

/** Clients compare this with the address the person typed, so it must match it exactly. */
export function mcpUrl(): string {
  return `${appUrl()}/api/mcp`;
}

/** Where an MCP client reads how to sign in. */
export function mcpMetadataUrl(): string {
  return `${appUrl()}/.well-known/oauth-protected-resource/api/mcp`;
}
