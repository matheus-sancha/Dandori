import { getScheduleKeyOwner, readToken } from "@/server/people";
import { listPlannedTasks } from "@/server/schedule-key";

/** Where a program with a schedule key reads what is due to start. The key is good for nothing else, and nothing else is good here. */
export async function GET(request: Request): Promise<Response> {
  const key = readToken(request);
  const owner = key && (await getScheduleKeyOwner(key));
  if (!owner) return new Response("The schedule key is missing or wrong.", { status: 401, headers: { "WWW-Authenticate": "Bearer" } });
  return Response.json({ tasks: await listPlannedTasks(owner) }, { headers: { "Cache-Control": "no-store" } });
}
