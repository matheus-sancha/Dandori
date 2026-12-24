import type { PoolClient } from "pg";
import { z } from "zod";
import { taskStatuses, type Outcome, type Project, type Task } from "@/model";
import { today } from "./config";
import { database } from "./database";
import type { Person } from "./people";
import { projectColumns, taskColumns } from "./projects";

/*
 * Every change to a project goes through this file, whoever asks for it and from wherever. Each command checks the
 * rules, then writes the change and its activity entry together, or writes nothing and says why.
 */

const projectName = z.string().trim().min(1, "Give the project a name.").max(200, "Keep the name under 200 characters.");
const startDate = z.iso.date("Give the start date as a day, such as 2026-01-31.").describe("The day the project starts, YYYY-MM-DD");
const title = z.string().trim().min(1, "Give the task a title.").max(200, "Keep the title under 200 characters.");
const notes = z.string().max(20_000, "Keep the notes under 20,000 characters.");
const wholeDays = "The duration has to be a whole number of days, 1 or more.";
const duration = z
  .number(wholeDays)
  .int(wholeDays)
  .min(1, wholeDays)
  .max(10_000, "The duration can't be more than 10,000 days.")
  .describe("Whole calendar days");
const percentage = "The progress has to be a whole number from 0 to 100.";
const progress = z.number(percentage).int(percentage).min(0, percentage).max(100, percentage).describe("A percentage");
const noSuchProject = "There is no such project, or you aren't a member of it.";
const projectId = z.uuid(noSuchProject);
const noSuchTask = "There is no such task, or you aren't a member of its project.";
const taskId = z.uuid(noSuchTask);

export const createProjectInput = z.object({ name: projectName, startDate });
export const updateProjectInput = z.object({ projectId, ...createProjectInput.partial().shape });
export const createTaskInput = z.object({ projectId, title });
export const updateTaskInput = z.object({ taskId, ...z.object({ title, notes, duration, progress }).partial().shape });
export const setTaskStatusInput = z.object({ taskId, status: z.enum(taskStatuses, "There is no such status.") });

/** Creates a project, with its author as the Lead. */
export function createProject(author: Person, input: z.input<typeof createProjectInput>): Promise<Outcome<Project>> {
  return change(author, createProjectInput, input, async (db, { name, startDate }) => {
    const { rows } = await db.query<Project>(
      `insert into dandori.projects (name, start_date) values ($1, $2) returning ${projectColumns}`,
      [name, startDate],
    );
    const project = rows[0]!;
    await db.query("insert into dandori.memberships (project_id, person_id, role) values ($1, $2, 'Lead')", [
      project.id,
      author.id,
    ]);
    const changes = differences({}, { name: project.name, startDate: project.startDate });
    return { value: project, entry: { projectId: project.id, action: "created the project", changes } };
  });
}

export function updateProject(author: Person, input: z.input<typeof updateProjectInput>): Promise<Outcome<Project>> {
  return change(author, updateProjectInput, input, async (db, { projectId, name, startDate }) => {
    const before = await findProject(db, author, projectId);
    const { rows } = await db.query<Project>(
      `update dandori.projects set name = coalesce($2, name), start_date = coalesce($3, start_date)
       where id = $1 returning ${projectColumns}`,
      [projectId, name, startDate],
    );
    const project = rows[0]!;
    return { value: project, entry: { projectId, action: "changed the project", changes: differences(before, project) } };
  });
}

export function createTask(author: Person, input: z.input<typeof createTaskInput>): Promise<Outcome<Task>> {
  return change(author, createTaskInput, input, async (db, { projectId, title }) => {
    await findProject(db, author, projectId);
    const { rows } = await db.query<Task>(
      `insert into dandori.tasks (project_id, title) values ($1, $2) returning ${taskColumns}`,
      [projectId, title],
    );
    const task = rows[0]!;
    return { value: task, entry: { projectId, taskId: task.id, action: "added the task", changes: differences({}, { title }) } };
  });
}

export function updateTask(author: Person, input: z.input<typeof updateTaskInput>): Promise<Outcome<Task>> {
  return change(author, updateTaskInput, input, async (db, { taskId, title, notes, duration, progress }) => {
    const before = await findTask(db, author, taskId);
    if (progress !== undefined && before.status === "Completed") {
      throw new Refusal("A Completed task is always at 100%. Move it to another status to change its progress.");
    }
    const { rows } = await db.query<Task>(
      `update dandori.tasks set title = coalesce($2, title), notes = coalesce($3, notes),
         duration = coalesce($4, duration), progress = coalesce($5, progress)
       where id = $1 returning ${taskColumns}`,
      [taskId, title, notes, duration, progress],
    );
    return { value: rows[0]!, entry: describeTaskChange("changed the task", before, rows[0]!) };
  });
}

/** Moves a task to another status. A task that leaves Completed is no longer finished, so it loses its finish day. */
export function setTaskStatus(author: Person, input: z.input<typeof setTaskStatusInput>): Promise<Outcome<Task>> {
  return change(author, setTaskStatusInput, input, async (db, { taskId, status }) => {
    const before = await findTask(db, author, taskId);
    const actualStart = before.actualStart ?? (status === "On Going" ? today() : null);
    const actualFinish = status === "Completed" ? (before.actualFinish ?? today()) : null;
    const { rows } = await db.query<Task>(
      `update dandori.tasks set status = $2, actual_start = $3, actual_finish = $4
       where id = $1 returning ${taskColumns}`,
      [taskId, status, actualStart, actualFinish],
    );
    return { value: rows[0]!, entry: describeTaskChange("moved the task", before, rows[0]!) };
  });
}

type Changes = Record<string, { from: unknown; to: unknown }>;
type ActivityEntry = { projectId: string; taskId?: string; action: string; changes: Changes };

/** Thrown inside a command to undo it and tell whoever asked why. */
class Refusal extends Error {}

/** Checks the input, then writes what `write` does and the entry it returns, both or neither. */
async function change<Schema extends z.ZodType, T>(
  author: Person,
  schema: Schema,
  input: z.input<Schema>,
  write: (db: PoolClient, input: z.output<Schema>) => Promise<{ value: T; entry: ActivityEntry }>,
): Promise<Outcome<T>> {
  const checked = schema.safeParse(input);
  if (!checked.success) return { ok: false, reason: checked.error.issues[0]!.message };

  const db = await database().connect();
  let broken: unknown;
  try {
    await db.query("begin");
    const { value, entry } = await write(db, checked.data);
    // Saving something as it already was isn't a change.
    if (Object.keys(entry.changes).length > 0) await addEntry(db, author, entry);
    await db.query("commit");
    return { ok: true, value };
  } catch (error) {
    await db.query("rollback").catch((failure) => (broken = failure));
    if (error instanceof Refusal) return { ok: false, reason: error.message };
    throw error;
  } finally {
    // A connection that couldn't roll back is closed instead of being used again.
    db.release(broken !== undefined);
  }
}

async function addEntry(db: PoolClient, author: Person, { projectId, taskId, action, changes }: ActivityEntry) {
  await db.query(
    "insert into dandori.activity_entries (project_id, task_id, author_id, action, changes) values ($1, $2, $3, $4, $5)",
    [projectId, taskId, author.id, action, changes],
  );
}

function differences(before: Record<string, unknown>, after: Record<string, unknown>): Changes {
  const changed = Object.entries(after).filter(([field, value]) => value !== before[field]);
  return Object.fromEntries(changed.map(([field, to]) => [field, { from: before[field] ?? null, to }]));
}

const describeTaskChange = (action: string, before: Task, after: Task): ActivityEntry => ({
  projectId: after.projectId,
  taskId: after.id,
  action,
  changes: differences(before, after),
});

/** The project as it is now, kept from changing until this command is done. Refuses anyone who isn't a member. */
async function findProject(db: PoolClient, person: Person, id: string): Promise<Project> {
  const { rows } = await db.query<Project>(
    `select ${projectColumns} from dandori.projects
     join dandori.memberships on memberships.project_id = projects.id
     where projects.id = $1 and memberships.person_id = $2 for update of projects`,
    [id, person.id],
  );
  if (!rows[0]) throw new Refusal(noSuchProject);
  return rows[0];
}

/** The task as it is now, kept from changing until this command is done. Refuses anyone outside its project. */
async function findTask(db: PoolClient, person: Person, id: string): Promise<Task> {
  const { rows } = await db.query<Task>(
    `select ${taskColumns} from dandori.tasks
     join dandori.memberships on memberships.project_id = tasks.project_id
     where tasks.id = $1 and memberships.person_id = $2 for update of tasks`,
    [id, person.id],
  );
  if (!rows[0]) throw new Refusal(noSuchTask);
  return rows[0];
}
