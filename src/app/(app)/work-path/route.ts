import type { NextRequest } from "next/server";
import { z } from "zod";
import { getVisitor } from "@/server/people";
import { readWorkPath } from "@/server/work-path";

/** How the work that a task is about came to where it is on GitHub, for the task while it is open. Only what the asker's own team did. */
export async function GET(request: NextRequest): Promise<Response> {
  const visitor = await getVisitor();
  if (visitor.status !== "allowed") return new Response("Sign in to use Dandori.", { status: 401 });
  const taskId = z.uuid().safeParse(request.nextUrl.searchParams.get("task"));
  if (!taskId.success) return new Response("Say which task.", { status: 400 });
  try {
    return Response.json(await readWorkPath(visitor.person, taskId.data));
  } catch (error) {
    console.error("Couldn't read from GitHub how far the work on a task is:", error);
    return new Response("GitHub can't be read now.", { status: 502 });
  }
}
