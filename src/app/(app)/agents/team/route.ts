import { getVisitor } from "@/server/people";
import { readTeamWork } from "@/server/team-work";

/** What the team of the person who asks is building on GitHub now, for the org chart while it is open. Nobody else's. */
export async function GET(): Promise<Response> {
  const visitor = await getVisitor();
  if (visitor.status !== "allowed") return new Response("Sign in to use Dandori.", { status: 401 });
  return Response.json(await readTeamWork(visitor.person));
}
