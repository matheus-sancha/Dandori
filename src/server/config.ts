function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`The setting ${name} is missing. See docs/set-up.md.`);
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

/** The Dandori GitHub App, which reads private repos. Without its settings, links to public repos still work. */
export function githubApp(): { clientId: string; privateKey: string } | null {
  if (!process.env.GITHUB_APP_CLIENT_ID && !process.env.GITHUB_APP_PRIVATE_KEY) return null;
  // Some places only keep a setting on one line.
  return { clientId: required("GITHUB_APP_CLIENT_ID"), privateKey: required("GITHUB_APP_PRIVATE_KEY").replaceAll("\\n", "\n") };
}

/** What GitHub signs its messages with. Without it Dandori takes none. */
export function githubWebhookSecret(): string | null {
  return process.env.GITHUB_WEBHOOK_SECRET || null;
}

/** Only the tests have another one. */
export function githubApiUrl(): string {
  return process.env.GITHUB_API_URL || "https://api.github.com";
}

/** What the daily email is sent with. Until Dandori has a domain of its own, the service lends an address. */
export function emailSettings(): { apiKey: string; from: string } {
  return { apiKey: required("RESEND_API_KEY"), from: process.env.EMAIL_FROM || "Dandori <onboarding@resend.dev>" };
}

/** Only the tests have another one. */
export function emailApiUrl(): string {
  return process.env.RESEND_API_URL || "https://api.resend.com";
}

/** What Vercel proves with that it starts a job. Without it nothing can start one. */
export function cronSecret(): string | null {
  return process.env.CRON_SECRET || null;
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
