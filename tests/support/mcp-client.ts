import { Client, StreamableHTTPClientTransport, type ClientOptions } from "@modelcontextprotocol/client";

/** An app that calls tools over HTTP, with an agent's token or the one it got when someone signed in. */
export async function connect(appUrl: string, token: string, options?: ClientOptions): Promise<Client> {
  const client = new Client({ name: "test", version: "1" }, options);
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${appUrl}/api/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }),
  );
  return client;
}

/** Calls a tool and reads what it answers, or why it refused. */
export async function askTool(appUrl: string, token: string, name: string, input: Record<string, unknown> = {}) {
  const client = await connect(appUrl, token);
  const { isError, content } = await client.callTool({ name, arguments: input });
  await client.close();
  const { text } = content[0] as { text: string };
  return isError ? { refused: text } : JSON.parse(text);
}

/** The first call an app makes, without a client that starts to sign in when it is refused. */
export function initialize(appUrl: string, token?: string): Promise<Response> {
  return fetch(`${appUrl}/api/mcp`, {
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
