import { spawn } from "node:child_process";
import { createServer, type AddressInfo } from "node:net";

const next = "node_modules/next/dist/bin/next";

export type AppSettings = {
  SUPABASE_URL: string;
  DATABASE_URL: string;
  ALLOWED_GITHUB_ACCOUNTS: string;
  /** Where the app reads issues and pull requests, and the GitHub App that it does that as. */
  GITHUB_API_URL?: string;
  GITHUB_APP_CLIENT_ID?: string;
  GITHUB_APP_PRIVATE_KEY?: string;
  /** What GitHub signs its messages with. */
  GITHUB_WEBHOOK_SECRET?: string;
  /** Where the app sends the daily email, with what, and the secret that starts it. */
  RESEND_API_URL?: string;
  RESEND_API_KEY?: string;
  CRON_SECRET?: string;
};

/** Runs the app that `npm run build` made, with these settings. */
export async function startApp(settings: AppSettings) {
  const port = await freePort();
  const url = `http://localhost:${port}`;
  const app = spawn(process.execPath, [next, "start", "-p", String(port)], {
    env: { ...process.env, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", ...settings, APP_URL: url },
    stdio: ["ignore", "ignore", "inherit"],
  });
  await untilItAnswers(`${url}/.well-known/oauth-protected-resource/api/mcp`);
  return { url, stop: () => app.kill() };
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function untilItAnswers(url: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await fetch(url).then(() => true, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`The app didn't start at ${url}.`);
}
