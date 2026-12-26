import type { NextRequest } from "next/server";
import { z } from "zod";
import { refreshGitHubLinks } from "@/server/github-links";
import { getVisitor } from "@/server/people";

/**
 * Checks the GitHub links of the task that is being opened. It isn't a server action, because the browser runs those one
 * after another, and a slow GitHub would hold up what someone changes in the meantime.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const visitor = await getVisitor();
  if (visitor.status !== "allowed") return new Response("Sign in to use Dandori.", { status: 401 });
  const taskId = z.uuid().safeParse(request.nextUrl.searchParams.get("task"));
  return Response.json(taskId.success ? await refreshGitHubLinks(visitor.person, taskId.data) : []);
}
