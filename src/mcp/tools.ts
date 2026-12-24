import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Participant } from "@/model";
import { projectId, taskId } from "@/server/commands";
import { getProject, getTask, listProjects, listTasks } from "./reads";

/** Every tool the MCP endpoint offers. `caller` is the person or agent the request acts as. */
export function registerTools(server: McpServer, caller: Participant): void {
  const annotations = { readOnlyHint: true, openWorldHint: false };

  server.registerTool(
    "whoami",
    {
      title: "Who am I",
      description: "Returns the GitHub login of the person signed in to Dandori, or the name of the agent whose token this is.",
      inputSchema: z.object({}),
      annotations,
    },
    async () => ({ content: [{ type: "text", text: caller.kind === "agent" ? caller.name : caller.githubLogin }] }),
  );

  server.registerTool(
    "list_projects",
    {
      title: "List projects",
      description: "Lists the projects you are a member of, with how each is doing: its status, progress, next milestone and planned finish.",
      inputSchema: z.object({}),
      annotations,
    },
    async () => answer({ projects: await listProjects(caller) }),
  );

  server.registerTool(
    "get_project",
    {
      title: "Get a project",
      description: "Reads one project: how it is doing, your role in it, its members, its buckets and its goals. Use list_tasks for its tasks.",
      inputSchema: z.object({ projectId }),
      annotations,
    },
    async ({ projectId }) => answer(await getProject(caller, projectId)),
  );

  server.registerTool(
    "list_tasks",
    {
      title: "List tasks",
      description:
        "Lists tasks with their status, planned dates, assignees and flags, by project and then oldest first. Use get_task for a task's notes, subtasks, links and activity.",
      inputSchema: z.object({
        projectId: projectId.optional().describe("Leave it out for the tasks of all your projects"),
        assignedTo: z
          .enum(["anyone", "me", "nobody"])
          .default("anyone")
          .describe("me: only the tasks assigned to you. nobody: only the tasks that nobody holds, without the milestones"),
      }),
      annotations,
    },
    async (filter) => answer(await listTasks(caller, filter)),
  );

  server.registerTool(
    "get_task",
    {
      title: "Get a task",
      description: "Reads one task in full: also its notes, files, subtasks, the tasks it waits on or leads to, and its latest activity.",
      inputSchema: z.object({ taskId }),
      annotations,
    },
    async ({ taskId }) => answer(await getTask(caller, taskId)),
  );
}

/** What was read, or the reason why it wasn't, in the words that the screens use. */
const answer = (result: object | string) =>
  typeof result === "string"
    ? { isError: true, content: [{ type: "text" as const, text: result }] }
    : { content: [{ type: "text" as const, text: JSON.stringify(result) }] };
