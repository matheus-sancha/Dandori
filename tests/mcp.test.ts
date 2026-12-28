import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { beforeAll, expect, inject, onTestFinished, test } from "vitest";
import { startApp, type AppSettings } from "./support/app.ts";
import { Browser } from "./support/browser.ts";
import { openRequest } from "./support/fake-supabase.ts";
import { connect, initialize } from "./support/mcp-client.ts";

const appUrl = inject("appUrl");
const settings = inject("appSettings");
const tokens = inject("accessTokens");

const mcpUrl = (app: string) => `${app}/api/mcp`;
const metadataUrl = (app: string) => `${app}/.well-known/oauth-protected-resource/api/mcp`;

beforeAll(async () => {
  const browser = new Browser(appUrl);
  await browser.open(`/oauth/consent?authorization_id=${openRequest}`);
  await browser.signIn("ada-l");
  await browser.press("Allow");
});

async function startAppWith(changed: Partial<AppSettings>): Promise<string> {
  const app = await startApp({ ...settings, ...changed });
  onTestFinished(() => void app.stop());
  return app.url;
}

async function expectToBeSentToSignIn(response: Response, app: string) {
  expect(response.status).toBe(401);
  expect(response.headers.get("www-authenticate")).toBe(
    `Bearer error="invalid_token", resource_metadata="${metadataUrl(app)}"`,
  );
}

test("an app that acts for someone can initialize, and is offered every tool", async () => {
  const client = await connect(appUrl, tokens.ada);
  expect(client.getServerVersion()?.name).toBe("dandori");
  const { tools } = await client.listTools();
  expect(tools.map(({ name }) => name)).toEqual([
    "list_projects",
    "get_project",
    "list_tasks",
    "get_task",
    "create_task",
    "update_task",
    "add_subtask",
    "update_subtask",
    "claim_task",
    "submit_for_review",
    "review_task",
    "post_note",
    "create_project",
    "list_people_to_add",
    "create_agent",
    "add_member",
    "create_bucket",
    "create_milestone",
    "create_goal",
    "update_goal",
    "remove_goal",
    "link_tasks",
    "update_link",
    "remove_link",
    "pick_reviewer",
    "take_baseline",
    "pick_baseline",
  ]);
  await client.close();
});

test("a client can't keep a connection open to wait for changes", async () => {
  const client = await connect(appUrl, tokens.ada, { versionNegotiation: { mode: "auto" } });
  expect(client.getServerCapabilities()?.tools?.listChanged).toBe(false);
  await expect(client.listen({ toolsListChanged: true })).rejects.toThrow("Subscription limit reached");
  await client.close();
});

test("a call without a token is told where to sign in", async () => {
  const response = await initialize(appUrl);
  expect(response.status).toBe(401);
  expect(response.headers.get("www-authenticate")).toBe(`Bearer resource_metadata="${metadataUrl(appUrl)}"`);
});

test.each([
  ["made-up", "made-up"],
  ["shaped like a token but unreadable", "aaaa.bbbb.cccc"],
  ["signed by someone else", tokens.ada.replace(/[^.]+$/, tokens.grace.split(".")[2]!)],
  ["expired", tokens.adaExpired],
  ["from a browser, and not from an app", tokens.adaInBrowser],
  ["from someone who isn't on the allowed list", tokens.grace],
])("a token that is %s is refused and told where to sign in", async (_, token) => {
  await expectToBeSentToSignIn(await initialize(appUrl, token), appUrl);
});

test("someone taken off the allowed list gets no more answers", async () => {
  const app = await startAppWith({ ALLOWED_GITHUB_ACCOUNTS: "grace-h" });
  await expectToBeSentToSignIn(await initialize(app, tokens.ada), app);
});

test("a sign-in that can't be checked isn't called invalid", async () => {
  let status = 0;
  const supabase = createServer((_, response) => {
    response.writeHead(status, { "Content-Type": "application/json" }).end('{"msg":"Try again later"}');
  });
  await new Promise<void>((resolve) => supabase.listen(0, "127.0.0.1", resolve));
  const { port } = supabase.address() as AddressInfo;
  const app = await startAppWith({ SUPABASE_URL: `http://127.0.0.1:${port}` });

  const expectOutage = async () => {
    const response = await initialize(app, tokens.ada);
    expect(response.status).toBe(503);
    expect(response.headers.has("www-authenticate")).toBe(false);
  };
  for (status of [500, 503, 429]) await expectOutage();

  await new Promise((resolve) => {
    supabase.close(resolve);
    supabase.closeAllConnections();
  });
  await expectOutage();
});

test("the metadata names this endpoint and Supabase as the place to sign in", async () => {
  const response = await fetch(metadataUrl(appUrl));
  expect(await response.json()).toMatchObject({
    resource: mcpUrl(appUrl),
    authorization_servers: [`${settings.SUPABASE_URL}/auth/v1`],
    scopes_supported: ["email"],
  });
});
