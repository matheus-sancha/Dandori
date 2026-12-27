import type { PoolClient } from "pg";
import { nameGitHubItem, type GitHubAddress } from "@/github-address";
import type { Outcome, Person, Task } from "@/model";
import { scheduleTasks } from "@/schedule";
import { createToken, hashToken } from "./agents";
import { today } from "./config";
import { database } from "./database";
import { groupMembers, listDependencies, listProjects, listTasks } from "./projects";

/*
 * The key with which a person's program asks what is due to start, and all that it gets to know. It is meant for a program
 * that runs with nobody watching, so it is worth little to anyone else: it changes nothing and opens nothing more. Whose
 * key it is, is in people.ts.
 */

/** It starts as an agent's token does, so that the MCP endpoint looks for an agent with it, and finds none. */
const keyStart = "dandori_schedule_";

export async function hasScheduleKey(person: Person): Promise<boolean> {
  const { rowCount } = await database().query("select from dandori.people where id = $1 and schedule_key_hash is not null", [person.id]);
  return rowCount === 1;
}

/** Gives a person a key and answers it. It can't be read again, and the one they had stops working. */
export async function createScheduleKey(person: Person): Promise<Outcome<string>> {
  const key = createToken(keyStart);
  await setHash(person, hashToken(key));
  return { ok: true, value: key };
}

export async function revokeScheduleKey(person: Person): Promise<Outcome<null>> {
  await setHash(person, null);
  return { ok: true, value: null };
}

const setHash = (person: Person, hash: string | null) =>
  database().query("update dandori.people set schedule_key_hash = $2 where id = $1", [person.id, hash]);

/** All that the key tells about a task, for a reader who isn't in the project. */
export type PlannedTask = Pick<Task, "title" | "status" | "deadline"> & {
  /** The name of its project. */
  project: string;
  /** Each written as owner/repo#12. */
  githubIssues: string[];
  /** Its planned days, or what really happened. */
  start: string;
  finish: string;
  /** The names of the agents it is assigned to. People are left out. */
  agents: string[];
  /** Whether a task that it is linked after isn't Completed or Cancelled yet. */
  isWaiting: boolean;
  /** Whether to start it now: it is Not Started, its planned start has come and it isn't waiting. */
  isDue: boolean;
};

/** The open tasks with a GitHub issue in the projects that this person leads, by project and oldest first. */
export async function listPlannedTasks(lead: Person): Promise<PlannedTask[]> {
  return readOnly(async (db) => {
    const projects = await listProjects(lead, db);
    const membersOf = await groupMembers(lead, null, db);
    const tasksIn = Map.groupBy(await listTasks(lead, null, db), ({ projectId }) => projectId);
    const dependencies = await listDependencies(lead, null, db);
    const issuesOf = await groupIssues(lead, db);
    const day = today();
    return projects.flatMap((project) => {
      const members = membersOf.get(project.id) ?? [];
      if (!members.some(({ id, role }) => id === lead.id && role === "Lead")) return [];
      const tasks = tasksIn.get(project.id) ?? [];
      const dates = scheduleTasks(project, tasks, dependencies, day);
      const open = new Set(tasks.filter(isOpen).map(({ id }) => id));
      return tasks.filter(isOpen).flatMap((task): PlannedTask[] => {
        const githubIssues = issuesOf.get(task.id);
        if (!githubIssues) return [];
        const { id, title, status, deadline, assignees } = task;
        const { start, finish } = dates.get(id)!;
        const agents = members.filter((member) => member.kind === "agent" && assignees.includes(member.id)).map(({ name }) => name);
        const isWaiting = dependencies.some(({ predecessor, successor }) => successor === id && open.has(predecessor));
        const isDue = status === "Not Started" && start <= day && !isWaiting;
        return [{ project: project.name, title, githubIssues, status, start, finish, deadline, agents, isWaiting, isDue }];
      });
    });
  });
}

const isOpen = ({ status }: Task) => status !== "Completed" && status !== "Cancelled";

/** The issues that the tasks in this person's projects link to, by the task's id. A link counts as one until its address or GitHub says otherwise. */
async function groupIssues(person: Person, db: PoolClient): Promise<Map<string, string[]>> {
  const { rows } = await db.query<GitHubAddress & { taskId: string }>(
    `select task_id as "taskId", repo, number from dandori.github_links
     join dandori.tasks on tasks.id = task_id
     join dandori.memberships on memberships.project_id = tasks.project_id
     where memberships.person_id = $1 and is_pull_request is not true order by added_at`,
    [person.id],
  );
  return new Map([...Map.groupBy(rows, ({ taskId }) => taskId)].map(([taskId, issues]) => [taskId, issues.map(nameGitHubItem)]));
}

/** Reads with a connection on which Postgres itself refuses every change. So the repeats that are due wait for another read. */
async function readOnly<T>(read: (db: PoolClient) => Promise<T>): Promise<T> {
  const db = await database().connect();
  let broken: unknown;
  try {
    await db.query("begin isolation level repeatable read read only");
    const found = await read(db);
    await db.query("commit");
    return found;
  } catch (error) {
    await db.query("rollback").catch((failure) => (broken = failure));
    throw error;
  } finally {
    db.release(broken !== undefined);
  }
}
