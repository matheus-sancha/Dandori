import { createMcpHandler } from "mcp-handler";
import { registerTools } from "@/mcp/tools";
import type { Participant } from "@/model";
import { mcpMetadataUrl } from "@/server/config";
import { getCaller } from "@/server/people";
import { SignInUnavailableError } from "@/server/session";

async function handle(request: Request): Promise<Response> {
  const token = request.headers.get("authorization")?.match(/^Bearer +(\S+)$/i)?.[1];
  if (!token) return askToSignIn();

  let caller: Participant | null;
  try {
    caller = await getCaller(token);
  } catch (error) {
    if (!(error instanceof SignInUnavailableError)) throw error;
    // A 401 here would make the client throw away a sign-in that may be fine.
    console.error("Couldn't check a sign-in:", error);
    return new Response("Sign-in can't be checked right now. Try again.", { status: 503 });
  }
  if (!caller) return askToSignIn('error="invalid_token", ');

  const participant = caller;
  return createMcpHandler((server) => registerTools(server, participant), {
    serverInfo: { name: "dandori", version: "0.1.0" },
    // The tools never change while a client is connected. Clients that wait for
    // changes anyway would each hold a function open until Vercel stops it.
    capabilities: { tools: { listChanged: false } },
    maxSubscriptions: 0,
  })(request);
}

/** The 401 that makes an MCP client start sign-in, pointing it at the metadata that says where. */
function askToSignIn(reason = ""): Response {
  return new Response("Sign in to use Dandori.", {
    status: 401,
    headers: { "WWW-Authenticate": `Bearer ${reason}resource_metadata="${mcpMetadataUrl()}"` },
  });
}

export { handle as DELETE, handle as GET, handle as POST };
