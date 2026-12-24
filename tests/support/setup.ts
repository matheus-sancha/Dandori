import { execFileSync } from "node:child_process";
import type { TestProject } from "vitest/node";
import { migrate } from "../../db/migrate.ts";
import { startApp, type AppSettings } from "./app.ts";
import { createDatabase } from "./database.ts";
import { ada, claude, createAccessToken, grace, namelessApp, startFakeSupabase } from "./fake-supabase.ts";

declare module "vitest" {
  interface ProvidedContext {
    appUrl: string;
    /** What the app at `appUrl` runs with. Ada is allowed in, and Grace isn't. */
    appSettings: AppSettings;
    /** What Claude got when they signed in there, and what Ada's own browser and another app got. */
    accessTokens: { ada: string; adaExpired: string; adaInBrowser: string; adaInNamelessApp: string; grace: string };
  }
}

/** Builds the app and runs it for the whole test run, with its own database and a stand-in for Supabase Auth. */
export default async function setup(project: TestProject) {
  execFileSync("npm", ["run", "build"], { stdio: ["ignore", "ignore", "inherit"], shell: process.platform === "win32" });

  const supabase = await startFakeSupabase();
  const database = await createDatabase();
  await migrate(database.url);
  const appSettings = {
    SUPABASE_URL: supabase.url,
    DATABASE_URL: database.url,
    ALLOWED_GITHUB_ACCOUNTS: "someone-else, Ada-L",
  };
  const app = await startApp(appSettings);

  project.provide("appUrl", app.url);
  project.provide("appSettings", appSettings);
  project.provide("accessTokens", {
    ada: createAccessToken(ada, { app: claude }),
    adaExpired: createAccessToken(ada, { app: claude, expiresIn: -60 }),
    adaInBrowser: createAccessToken(ada),
    adaInNamelessApp: createAccessToken(ada, { app: namelessApp }),
    grace: createAccessToken(grace, { app: claude }),
  });
  return async () => {
    app.stop();
    supabase.stop();
    await database.drop();
  };
}
