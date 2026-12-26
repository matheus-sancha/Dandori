import type { NextRequest } from "next/server";
import { getVisitor } from "@/server/people";
import { findTasks } from "@/server/projects";

/** What the search box in the header finds. It isn't under `api/`, because there a browser's session isn't refreshed. */
export async function GET(request: NextRequest): Promise<Response> {
  const visitor = await getVisitor();
  if (visitor.status !== "allowed") return new Response("Sign in to use Dandori.", { status: 401 });
  return Response.json(await findTasks(visitor.person, request.nextUrl.searchParams.get("title") ?? ""));
}
