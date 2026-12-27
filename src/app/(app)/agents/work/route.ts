import { listAgentWork } from "@/server/agent-work";
import { getVisitor } from "@/server/people";

/** What the agents are working on now, for the Agents screen while it stays open. */
export async function GET(): Promise<Response> {
  const visitor = await getVisitor();
  if (visitor.status !== "allowed") return new Response("Sign in to use Dandori.", { status: 401 });
  return Response.json(await listAgentWork(visitor.person));
}
