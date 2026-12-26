import type { NextRequest } from "next/server";
import { z } from "zod";
import { readGitHubLinks, refreshGitHubLinks } from "@/server/github-links";
import type { GitHubLink, Person } from "@/model";
import { getVisitor } from "@/server/people";

/*
 * The GitHub links of the task that is open. These aren't server actions, because the browser runs those one after
 * another, and a slow GitHub would hold up what someone changes in the meantime.
 */

/** The links as GitHub last told, for a task that stays open. */
export const GET = (request: NextRequest) => answer(request, readGitHubLinks);

/** Asks GitHub about the links of a task that was just opened. */
export const POST = (request: NextRequest) => answer(request, refreshGitHubLinks);

async function answer(request: NextRequest, read: (person: Person, taskId: string) => Promise<GitHubLink[]>): Promise<Response> {
  const visitor = await getVisitor();
  if (visitor.status !== "allowed") return new Response("Sign in to use Dandori.", { status: 401 });
  const taskId = z.uuid().safeParse(request.nextUrl.searchParams.get("task"));
  return Response.json(taskId.success ? await read(visitor.person, taskId.data) : []);
}
