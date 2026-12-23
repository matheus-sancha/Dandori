import { execFileSync, spawn } from "node:child_process";
import { createServer, type AddressInfo } from "node:net";
import type { TestProject } from "vitest/node";
import { startFakeSupabase } from "./fake-supabase.ts";

declare module "vitest" {
  interface ProvidedContext {
    appUrl: string;
    supabaseUrl: string;
  }
}

const next = "node_modules/next/dist/bin/next";

/** Builds the app and runs it for the whole test run, against a stand-in for Supabase. */
export default async function setup(project: TestProject) {
  execFileSync(process.execPath, [next, "build"], { stdio: ["ignore", "ignore", "inherit"] });

  const supabase = await startFakeSupabase();
  const port = await freePort();
  const appUrl = `http://localhost:${port}`;
  const app = spawn(process.execPath, [next, "start", "-p", String(port)], {
    env: { ...process.env, APP_URL: appUrl, SUPABASE_URL: supabase.url, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test" },
    stdio: ["ignore", "ignore", "inherit"],
  });
  await untilItAnswers(appUrl);

  project.provide("appUrl", appUrl);
  project.provide("supabaseUrl", supabase.url);
  return () => {
    app.kill();
    supabase.stop();
  };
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
