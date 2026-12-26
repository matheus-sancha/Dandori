import { isMilestone, type Member, type Participant, type Person, type Task } from "@/model";
import { summarizeProject, type ProjectPlan } from "@/project-status";
import { workOutTasks } from "@/project-tasks";
import { may } from "@/rights";
import { listActivity, summarizeActivity } from "@/server/activity";
import { listAgents } from "@/server/agents";
import { noSuchProject, noSuchTask, refusals } from "@/server/commands";
import { today } from "@/server/config";
import { refreshGitHubLinks } from "@/server/github-links";
import {
  findProjectId,
  listBaselines,
  listBuckets,
  listGoals,
  listMembers,
  listPeopleToAdd as listCandidates,
  listPlans,
  listSprints,
} from "@/server/projects";
import { nameAuthor } from "@/ui/author-words";
import { describeRecurrence } from "@/ui/recurrence-words";

/*
 * What the tools answer, written for a reader who has only this answer: it names people, buckets, sprints and other tasks
 * beside their ids, and has what the screens work out. A tool that finds nothing for the caller answers why, as a string.
 */

/** How many of a task's latest entries are enough to see where it stands. */
const latestEntries = 30;

export const listProjects = async (caller: Participant) => (await listPlans(caller)).map(describeProject);

export async function getProject(caller: Participant, projectId: string) {
  const [plan] = await listPlans(caller, projectId);
  if (!plan) return noSuchProject;
  const [members, buckets, sprints, goals, baselines] = await Promise.all([
    listMembers(caller, projectId),
    listBuckets(caller, projectId),
    listSprints(caller, projectId),
    listGoals(caller, projectId),
    listBaselines(caller, projectId),
  ]);
  const { quietDays, repos } = plan.project;
  const you = members.find(({ id }) => id === caller.id);
  return {
    ...describeProject(plan),
    quietDays,
    repos,
    you: you && { id: you.id, role: you.role },
    members: members.map(describeMember),
    buckets,
    sprints,
    goals: goals.map((goal) => ({ ...goal, milestone: findTask(plan.tasks, goal.milestone) })),
    baselines: baselines.map(({ id, name, takenOn, isPicked }) => ({ id, name, takenOn, isPicked })),
  };
}

/** Who can be added to a project, which only its Lead can do. */
export async function listPeopleToAdd(caller: Participant, projectId: string) {
  const you = (await listMembers(caller, projectId)).find(({ id }) => id === caller.id);
  if (!you) return noSuchProject;
  if (!may(you, "manage the project")) return refusals["manage the project"];
  return { people: (await listCandidates(caller, projectId)).map(describeParticipant) };
}

/** One of someone's own agents, without its token, which nothing can read again. */
export async function readAgent(owner: Person, agentId: string) {
  const agent = (await listAgents(owner)).find(({ id }) => id === agentId)!;
  return { ...name(agent), icon: agent.icon };
}

export async function listTasks(caller: Participant, filter: { projectId?: string; assignedTo: "anyone" | "me" | "nobody" }) {
  const plans = await listPlans(caller, filter.projectId);
  if (filter.projectId && plans.length === 0) return noSuchProject;
  const isWanted = {
    anyone: () => true,
    me: (task: Task) => task.assignees.includes(caller.id),
    nobody: (task: Task) => task.assignees.length === 0 && !isMilestone(task),
  }[filter.assignedTo];
  const tasks = await Promise.all(
    plans.map(async (plan) => plan.tasks.filter(isWanted).map((await openPlan(caller, plan)).describeTask)),
  );
  return { tasks: tasks.flat() };
}

/** A task with everything but its activity. */
export async function readTask(caller: Participant, taskId: string) {
  const projectId = await findProjectId(caller, taskId);
  const [plan] = projectId ? await listPlans(caller, projectId) : [];
  const task = plan?.tasks.find(({ id }) => id === taskId);
  if (!plan || !task) return noSuchTask;
  const { describeTask, nameMembers } = await openPlan(caller, plan);
  const { tasks, dependencies } = plan;
  const { notes, attachments, githubLinks, subtasks, earliestStart, actualStart, actualFinish } = task;
  return {
    ...describeTask(task),
    notes,
    earliestStart,
    actualStart,
    actualFinish,
    attachments,
    githubLinks,
    subtasks: subtasks.map((subtask) => ({ ...subtask, assignees: nameMembers(subtask.assignees) })),
    waitsOn: dependencies
      .filter(({ successor }) => successor === taskId)
      .map(({ id, predecessor, type, delay }) => ({ ...findTask(tasks, predecessor), linkId: id, type, delay })),
    leadsTo: dependencies
      .filter(({ predecessor }) => predecessor === taskId)
      .map(({ id, successor, type, delay }) => ({ ...findTask(tasks, successor), linkId: id, type, delay })),
  };
}

export async function getTask(caller: Participant, taskId: string) {
  await refreshGitHubLinks(caller, taskId);
  const [task, { entries, hasOlder }] = await Promise.all([
    readTask(caller, taskId),
    listActivity(caller, { taskId, limit: latestEntries }),
  ]);
  if (typeof task === "string") return task;
  return {
    ...task,
    activity: {
      newestFirst: entries.map(({ day, time, ...entry }) => ({
        at: `${day} ${time}`,
        by: nameAuthor(entry),
        ...(entry.kind === "note" ? { note: entry.text, isBlocked: entry.isBlocked } : { change: entry.text }),
      })),
      hasOlder,
    },
  };
}

function describeProject({ lead, ...plan }: ProjectPlan & { lead: string }) {
  const { id, name, startDate } = plan.project;
  return { id, name, lead, startDate, ...summarizeProject(plan, today()) };
}

/** What it takes to describe a project's tasks, of which only the whole project tells the dates and flags. */
async function openPlan(caller: Participant, { project, tasks, dependencies }: ProjectPlan) {
  const [members, activity] = await Promise.all([listMembers(caller, project.id), summarizeActivity(caller, project.id)]);
  const { dates, flagsOf } = workOutTasks({ project, tasks, dependencies, members, activity }, today());
  const nameMembers = (ids: string[]) => ids.flatMap((id) => members.filter((member) => member.id === id)).map(name);
  const describeTask = (task: Task) => ({
    id: task.id,
    title: task.title,
    project: name(project),
    isMilestone: isMilestone(task),
    status: task.status,
    progress: task.progress,
    priority: task.priority,
    duration: task.duration,
    // A Cancelled task has no dates.
    start: dates.get(task.id)?.start ?? null,
    finish: dates.get(task.id)?.finish ?? null,
    deadline: task.deadline,
    assignees: nameMembers(task.assignees),
    reviewer: nameMembers(task.reviewer ? [task.reviewer] : [])[0] ?? null,
    bucket: task.bucket?.name ?? null,
    sprint: task.sprint?.name ?? null,
    tags: task.tags.map(({ name }) => name),
    // Only for a task that comes back on fixed dates, which has no part in the plan.
    repeats: task.repeat ? describeRecurrence(task.repeat.recurrence) : null,
    flags: flagsOf(task).map(({ label }) => label),
  });
  return { describeTask, nameMembers };
}

export const describeMember = (member: Member) => ({ ...describeParticipant(member), role: member.role });

const describeParticipant = (participant: Participant) => ({
  ...name(participant),
  kind: participant.kind,
  ...(participant.kind === "agent" && { owner: participant.owner }),
});

const name = ({ id, name }: Pick<Member, "id" | "name">) => ({ id, name });

function findTask(tasks: Task[], id: string) {
  const { title, status } = tasks.find((task) => task.id === id)!;
  return { id, title, status };
}
