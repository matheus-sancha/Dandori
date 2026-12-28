import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { agentIcons, type Agent, type Baseline, type Dependency, type Goal, type Member, type Person, type Project, type Task } from "@/model";
import { createAgent, createAgentInput } from "@/server/agents";
import * as commands from "@/server/commands";
import { findProjectId } from "@/server/projects";
import { answer, changeTool } from "./answer";
import { describeMember, getProject, listPeopleToAdd, readAgent, readTask } from "./reads";

/**
 * The tools that set up projects, agents and the plan, which are only for an app that acts for a person. What needs the
 * Lead's rights is refused to others, as on the screens.
 */
export function registerSetup(server: McpServer, caller: Person): void {
  registerProjects(server, caller);
  registerPlan(server, caller);
}

function registerProjects(server: McpServer, caller: Person) {
  const projects = changeTool(server, ({ id }: Pick<Project, "id">) => getProject(caller, id));
  const agents = changeTool(server, ({ id }: Pick<Agent, "id">) => readAgent(caller, id));
  const members = changeTool(server, async (member: Member) => describeMember(member));

  projects(
    "create_project",
    { title: "Create a project", description: "Creates a project, with you as its Lead and only member.", input: commands.createProjectInput },
    (input) => commands.createProject(caller, input),
  );
  server.registerTool(
    "list_people_to_add",
    {
      title: "List who can be added to a project",
      description: "Lists the people and agents that a project's Lead can add to it with add_member. Look here before you create an agent, because it may exist already.",
      inputSchema: z.object({ projectId: commands.projectId }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ projectId }) => answer(await listPeopleToAdd(caller, projectId)),
  );
  agents(
    "create_agent",
    {
      title: "Create an agent",
      description: `Creates an agent that is yours. It can then be added to projects and given tasks. Its token isn't answered: you get one in Dandori's Settings, with New token, once a program has to sign in as the agent. An icon is one of ${agentIcons.join(", ")}.`,
      input: createAgentInput,
    },
    (input) => createAgent(caller, input),
  );
  members(
    "add_member",
    {
      title: "Add a member",
      description: "Adds a person or an agent to a project, as a Member or as its Sponsor. The Sponsor can only look, and there is at most one. list_people_to_add has the ids.",
      input: commands.addMemberInput,
    },
    (input) => commands.addMember(caller, input),
  );
  projects(
    "create_bucket",
    {
      title: "Create a bucket",
      description:
        "Adds a bucket, which is a part of a project that tasks can be grouped under, after the project's others. Look in get_project first, because it may exist already. Its id is what create_task and update_task take as bucket.",
      input: commands.addBucketInput,
    },
    async (input) => {
      const outcome = await commands.addBucket(caller, input);
      return outcome.ok ? { ...outcome, value: { id: input.projectId } } : outcome;
    },
  );
}

function registerPlan(server: McpServer, caller: Person) {
  const milestones = changeTool(server, ({ id }: Pick<Task, "id">) => readTask(caller, id));
  const goals = changeTool(server, async ({ milestone }: Goal) => getProject(caller, (await findProjectId(caller, milestone))!));
  const links = changeTool(server, ({ successor }: Dependency) => readTask(caller, successor));
  const baselines = changeTool(server, ({ projectId }: Baseline) => getProject(caller, projectId));

  milestones(
    "create_milestone",
    {
      title: "Create a milestone",
      description:
        "Adds a milestone to a project, with the goals it reaches. Link the tasks that lead to it with link_tasks. It completes by itself once all of them are done. Change it with update_task.",
      input: commands.createMilestoneInput,
    },
    (input) => commands.createMilestone(caller, input),
  );
  goals(
    "create_goal",
    { title: "Create a goal", description: "Says what one of a project's milestones is for.", input: commands.createGoalInput },
    (input) => commands.createGoal(caller, input),
  );
  goals(
    "update_goal",
    {
      title: "Update a goal",
      description: "Gives a goal other words, another milestone, or both. get_project has the ids of the goals.",
      input: commands.updateGoalInput,
    },
    (input) => commands.updateGoal(caller, input),
  );
  goals(
    "remove_goal",
    { title: "Remove a goal", description: "Removes a goal. Its milestone stays.", input: commands.removeGoalInput },
    (input) => commands.removeGoal(caller, input),
  );
  links(
    "link_tasks",
    {
      title: "Link two tasks",
      description:
        "Makes a task or a milestone wait on another task of the same project, which moves its planned dates. Answers the one that waits.",
      input: commands.addDependencyInput,
    },
    (input) => commands.addDependency(caller, input),
  );
  links(
    "update_link",
    {
      title: "Update a link",
      description: "Gives the link between two tasks another type, another delay, or both. get_task has the linkId of each link.",
      input: commands.updateDependencyInput,
    },
    (input) => commands.updateDependency(caller, input),
  );
  links(
    "remove_link",
    {
      title: "Remove a link",
      description: "Removes the link between two tasks. Both tasks stay. get_task has the linkId of each link.",
      input: commands.removeDependencyInput,
    },
    (input) => commands.removeDependency(caller, input),
  );
  milestones(
    "pick_reviewer",
    {
      title: "Pick a reviewer",
      description: "Picks the member who has to approve a task before it is Completed, or none. A task that is assigned to an agent needs one.",
      input: commands.setReviewerInput,
    },
    (input) => commands.setReviewer(caller, input),
  );
  baselines(
    "take_baseline",
    {
      title: "Take a baseline",
      description: "Keeps a copy of a project's plan as it is now, to see later how far the plan has moved. The first one is what the project is measured against.",
      input: commands.takeBaselineInput,
    },
    (input) => commands.takeBaseline(caller, input),
  );
  baselines(
    "pick_baseline",
    {
      title: "Pick a baseline",
      description: "Measures the project against another of its baselines. get_project has their ids.",
      input: commands.pickBaselineInput,
    },
    (input) => commands.pickBaseline(caller, input),
  );
}
