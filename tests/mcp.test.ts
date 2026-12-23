import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { expect, inject, test } from "vitest";
import { tokenDuringOutage, tokenWithoutGithub, validToken } from "./support/fake-supabase.ts";

const appUrl = inject("appUrl");
const mcpUrl = `${appUrl}/api/mcp`;
const metadataUrl = `${appUrl}/.well-known/oauth-protected-resource/api/mcp`;

function initialize(token?: string) {
  return fetch(mcpUrl, {
    method: "POST",
    headers: {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } },
    }),
  });
}

test("a signed-in person's client can initialize and learn who they are", async () => {
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(mcpUrl), {
      requestInit: { headers: { Authorization: `Bearer ${validToken}` } },
    }),
  );

  expect(client.getServerVersion()?.name).toBe("dandori");
  const result = await client.callTool({ name: "whoami", arguments: {} });
  expect(result.content).toEqual([{ type: "text", text: "ada-l" }]);
  await client.close();
});

test("a call without a token is told where to sign in", async () => {
  const response = await initialize();
  expect(response.status).toBe(401);
  expect(response.headers.get("www-authenticate")).toBe(`Bearer resource_metadata="${metadataUrl}"`);
});

test.each([
  ["an invalid token", "made-up"],
  ["the token of someone who didn't sign in with GitHub", tokenWithoutGithub],
])("%s is refused and told where to sign in", async (_, token) => {
  const response = await initialize(token);
  expect(response.status).toBe(401);
  expect(response.headers.get("www-authenticate")).toBe(
    `Bearer error="invalid_token", resource_metadata="${metadataUrl}"`,
  );
});

test("a sign-in that can't be checked isn't called invalid", async () => {
  const response = await initialize(tokenDuringOutage);
  expect(response.status).toBe(503);
  expect(response.headers.has("www-authenticate")).toBe(false);
});

test("the metadata names this endpoint and Supabase as the place to sign in", async () => {
  const response = await fetch(metadataUrl);
  expect(await response.json()).toMatchObject({
    resource: mcpUrl,
    authorization_servers: [`${inject("supabaseUrl")}/auth/v1`],
    scopes_supported: ["email"],
  });
});
