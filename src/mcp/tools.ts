import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Session } from "../server/session";

/** Every tool the MCP endpoint offers. `caller` is the person the request acts as. */
export function registerTools(server: McpServer, caller: Session): void {
  server.registerTool(
    "whoami",
    {
      title: "Who am I",
      description: "Returns the GitHub login of the person signed in to Dandori.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => ({ content: [{ type: "text", text: caller.githubLogin }] }),
  );
}
