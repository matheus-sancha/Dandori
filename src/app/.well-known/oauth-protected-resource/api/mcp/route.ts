import { generateProtectedResourceMetadata, metadataCorsOptionsRequestHandler } from "mcp-handler";
import { mcpUrl, supabaseUrl } from "@/server/config";

export const dynamic = "force-dynamic";

/** Tells an MCP client where to sign in (RFC 9728). */
export function GET(): Response {
  const metadata = generateProtectedResourceMetadata({
    authServerUrls: [`${supabaseUrl()}/auth/v1`],
    resourceUrl: mcpUrl(),
    additionalMetadata: {
      resource_name: "Dandori",
      // Without this, clients ask for every scope Supabase lists. One of them, `openid`, fails on
      // Supabase projects that still sign tokens with a shared secret.
      scopes_supported: ["email"],
    },
  });
  return Response.json(metadata, { headers: { "Access-Control-Allow-Origin": "*" } });
}

export const OPTIONS = metadataCorsOptionsRequestHandler();
