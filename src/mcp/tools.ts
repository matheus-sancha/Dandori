import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Agent, Outcome, Participant, Task } from "@/model";
import * as commands from "@/server/commands";
import { getProject, getTask, listProjects, listTasks, readTask } from "./reads";

const { projectId, taskId } = commands;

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

  // What a person changes through an app would look as if they did it by hand.
  if (caller.kind === "agent") registerChanges(server, caller);
}

/**
 * The tools that change something. Each hands its input to a command, with the command's own schema, so the rules and the
 * fields are the same as on the screens. They answer the task as it is afterwards.
 */
function registerChanges(server: McpServer, agent: Agent): void {
  function register<Input extends z.ZodObject>(
    name: string,
    { title, description, input }: { title: string; description: string; input: Input },
    command: (input: z.output<Input>) => Promise<Outcome<Task>>,
  ) {
    server.registerTool(
      name,
      // A field that doesn't exist is refused, so that nobody thinks that it was saved.
      { title, description, inputSchema: input.strict(), annotations: { readOnlyHint: false, openWorldHint: false } },
      async (given) => {
        const outcome = await command(given as z.output<Input>);
        return answer(outcome.ok ? await readTask(agent, outcome.value.id) : outcome.reason);
      },
    );
  }

  register(
    "create_task",
    {
      title: "Create a task",
      description: "Adds a task to a project. The project's Lead links it to the others, and picks its reviewer.",
      input: commands.createTaskInput,
    },
    (input) => commands.createTask(agent, input),
  );
  register(
    "update_task",
    {
      title: "Update a task",
      description:
        "Changes the fields you give of a task that is assigned to you, and leaves the others. Set the status to On Going when you start. To hand it over when it is done, use submit_for_review.",
      input: commands.updateTaskInput,
    },
    (input) => commands.updateTask(agent, input),
  );
  register(
    "add_subtask",
    { title: "Add a subtask", description: "Adds a subtask to a task, after the others.", input: commands.addSubtaskInput },
    (input) => commands.addSubtask(agent, input),
  );
  register(
    "update_subtask",
    {
      title: "Update a subtask",
      description:
        "Changes the fields you give of a subtask, when it or its task is assigned to you. Starting a subtask also starts its task. get_task has the ids of a task's subtasks.",
      input: commands.updateSubtaskInput,
    },
    (input) => commands.updateSubtask(agent, input),
  );
  register(
    "claim_task",
    {
      title: "Claim a task",
      description: "Assigns a task to you when nobody holds it. To find one, use list_tasks with assignedTo nobody.",
      input: commands.claimTaskInput,
    },
    (input) => commands.claimTask(agent, input),
  );
  register(
    "submit_for_review",
    {
      title: "Submit a task for review",
      description: "Hands your task over to its reviewer. Every subtask has to be Completed or Cancelled first, and the Lead has to have picked a reviewer.",
      input: commands.reviewInput,
    },
    (input) => commands.submitForReview(agent, input),
  );
  register(
    "review_task",
    {
      title: "Review a task",
      description: "Approves a task that is In Review with you as its reviewer, or sends it back. Say what has to change with post_note.",
      input: commands.reviewInput.extend({ verdict: z.enum(["approve", "send back"]) }),
    },
    ({ verdict, ...input }) => (verdict === "approve" ? commands.approve(agent, input) : commands.sendBack(agent, input)),
  );
  register(
    "post_note",
    {
      title: "Post a note",
      description: "Says something on a task's activity, such as what is done and what is next. Mark it as Blocked when you can't go on without help.",
      input: commands.postNoteInput,
    },
    (input) => commands.postNote(agent, input),
  );
}

/** What was read, or the reason why it wasn't, in the words that the screens use. */
const answer = (result: object | string) =>
  typeof result === "string"
    ? { isError: true, content: [{ type: "text" as const, text: result }] }
    : { content: [{ type: "text" as const, text: JSON.stringify(result) }] };
