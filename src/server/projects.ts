import type { PoolClient } from "pg";
import { z } from "zod";
import type { Baseline, Bucket, Dependency, Goal, Member, Project, Task } from "@/model";
import { isAllowed } from "./config";
import { database } from "./database";
import type { Person } from "./people";

export const projectColumns = `projects.id, projects.name, projects.start_date::text as "startDate", projects.quiet_days as "quietDays"`;

const subtaskProgress = "case when subtasks.status = 'Completed' then 100 else subtasks.progress end";

export const taskColumns = `
  tasks.id, tasks.project_id as "projectId", tasks.title, tasks.notes, tasks.duration,
  tasks.earliest_start::text as "earliestStart", tasks.deadline::text, tasks.status,
  case when tasks.status = 'Completed' then 100 else coalesce(
    (select floor(avg(${subtaskProgress}))::integer from dandori.subtasks where task_id = tasks.id and status <> 'Cancelled'),
    tasks.progress) end as progress, tasks.priority,
  array(select person_id::text from dandori.task_assignees where task_id = tasks.id order by assigned_at, person_id) as assignees,
  (select json_build_object('id', id, 'name', name) from dandori.buckets where id = tasks.bucket_id) as bucket,
  (select coalesce(json_agg(json_build_object('id', tags.id, 'name', tags.name, 'color', tags.color) order by task_tags.added_at), '[]')
   from dandori.task_tags join dandori.tags on tags.id = task_tags.tag_id where task_tags.task_id = tasks.id) as tags,
  (select coalesce(json_agg(json_build_object('id', id, 'name', name, 'url', url) order by added_at), '[]')
   from dandori.attachments where task_id = tasks.id) as attachments,
  (select coalesce(json_agg(json_build_object('id', id, 'title', title, 'status', status, 'progress', ${subtaskProgress},
     'assignees', array(select person_id from dandori.subtask_assignees where subtask_id = subtasks.id order by assigned_at, person_id),
     'dueDate', due_date, 'actualFinish', actual_finish) order by created_at, id), '[]')
   from dandori.subtasks where task_id = tasks.id) as subtasks,
  tasks.actual_start::text as "actualStart", tasks.actual_finish::text as "actualFinish",
  (select coalesce(json_agg(json_build_object('from', began_on, 'to', ended_on) order by id), '[]')
   from dandori.pauses where task_id = tasks.id) as pauses`;

export const dependencyColumns = `
  dependencies.id, predecessor_id as predecessor, successor_id as successor, dependencies.type, dependencies.delay`;

export const goalColumns = "goals.id, goals.statement, goals.milestone_id as milestone";

const personColumns = `people.id, people.kind, people.name, people.github_login as "githubLogin"`;

/** The projects this person is a member of. */
export async function listProjects(person: Person): Promise<Project[]> {
  const { rows } = await database().query<Project>(
    `select ${projectColumns} from dandori.projects
     join dandori.memberships on memberships.project_id = projects.id
     where memberships.person_id = $1 order by projects.name, projects.id`,
    [person.id],
  );
  return rows;
}

/** A project, or null when it doesn't exist or this person isn't a member of it. */
export async function getProject(person: Person, id: string): Promise<Project | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const { rows } = await database().query<Project>(
    `select ${projectColumns} from dandori.projects
     join dandori.memberships on memberships.project_id = projects.id
     where projects.id = $1 and memberships.person_id = $2`,
    [id, person.id],
  );
  return rows[0] ?? null;
}

/** A project's tasks, oldest first. There are none for someone who isn't a member of it. */
export async function listTasks(person: Person, projectId: string, db: Pick<PoolClient, "query"> = database()): Promise<Task[]> {
  const { rows } = await db.query<Task>(
    `select ${taskColumns} from dandori.tasks
     join dandori.memberships on memberships.project_id = tasks.project_id
     where tasks.project_id = $1 and memberships.person_id = $2 order by tasks.created_at, tasks.id`,
    [projectId, person.id],
  );
  return rows;
}

/** A project with who is in it and who is looking, or null when getProject has nothing for this person. */
export async function openProject(person: Person, id: string) {
  const project = await getProject(person, id);
  if (!project) return null;
  const members = await listMembers(person, id);
  const viewer = members.find((member) => member.id === person.id);
  return viewer ? { project, members, viewer } : null;
}

/**
 * Who is in a project: the Lead, then the others by name. There is nobody for someone who isn't a member of it.
 * A command passes its own connection, to read what it has locked.
 */
export async function listMembers(person: Person, projectId: string, db: Pick<PoolClient, "query"> = database()): Promise<Member[]> {
  const { rows } = await db.query<Member>(
    `select ${personColumns}, memberships.role from dandori.memberships
     join dandori.people on people.id = memberships.person_id
     where memberships.project_id = $1
       and exists (select from dandori.memberships where project_id = $1 and person_id = $2)
     order by memberships.role <> 'Lead', people.name, people.id`,
    [projectId, person.id],
  );
  return rows;
}

/** A project's buckets, in the Lead's order. There are none for someone who isn't a member of it. */
export async function listBuckets(person: Person, projectId: string, db: Pick<PoolClient, "query"> = database()): Promise<Bucket[]> {
  const { rows } = await db.query<Bucket>(
    `select buckets.id, buckets.name from dandori.buckets
     join dandori.memberships on memberships.project_id = buckets.project_id
     where buckets.project_id = $1 and memberships.person_id = $2 order by buckets.position`,
    [projectId, person.id],
  );
  return rows;
}

/** The links between a project's tasks, oldest first. There are none for someone who isn't a member of it. */
export async function listDependencies(
  person: Person,
  projectId: string,
  db: Pick<PoolClient, "query"> = database(),
): Promise<Dependency[]> {
  const { rows } = await db.query<Dependency>(
    `select ${dependencyColumns} from dandori.dependencies
     join dandori.memberships on memberships.project_id = dependencies.project_id
     where dependencies.project_id = $1 and memberships.person_id = $2 order by dependencies.created_at, dependencies.id`,
    [projectId, person.id],
  );
  return rows;
}

/** What a project is for, oldest first. There is nothing for someone who isn't a member of it. */
export async function listGoals(person: Person, projectId: string): Promise<Goal[]> {
  const { rows } = await database().query<Goal>(
    `select ${goalColumns} from dandori.goals
     join dandori.memberships on memberships.project_id = goals.project_id
     where goals.project_id = $1 and memberships.person_id = $2 order by goals.created_at, goals.id`,
    [projectId, person.id],
  );
  return rows;
}

/** A project's baselines, oldest first. There are none for someone who isn't a member of it. */
export async function listBaselines(person: Person, projectId: string, db: Pick<PoolClient, "query"> = database()): Promise<Baseline[]> {
  const { rows } = await db.query<Baseline>(
    `select baselines.id, baselines.name, baselines.taken_on::text as "takenOn",
       baselines.id = coalesce(projects.picked_baseline_id, first_value(baselines.id) over (order by baselines.created_at, baselines.id)) as "isPicked",
       (select coalesce(json_object_agg(task_id, json_build_object('start', planned_start, 'finish', planned_finish, 'duration', duration)), '{}')
        from dandori.baseline_tasks where baseline_id = baselines.id) as tasks
     from dandori.baselines
     join dandori.projects on projects.id = baselines.project_id
     join dandori.memberships on memberships.project_id = baselines.project_id
     where baselines.project_id = $1 and memberships.person_id = $2 order by baselines.created_at, baselines.id`,
    [projectId, person.id],
  );
  return rows;
}

/** Who the Lead can still add to a project: everyone who has signed in and may use Dandori. */
export async function listPeopleToAdd(lead: Person, projectId: string): Promise<Omit<Member, "role">[]> {
  const { rows } = await database().query<Omit<Member, "role">>(
    `select ${personColumns} from dandori.people
     where exists (select from dandori.memberships where project_id = $1 and person_id = $2 and role = 'Lead')
       and not exists (select from dandori.memberships where project_id = $1 and person_id = people.id)
     order by people.name, people.id`,
    [projectId, lead.id],
  );
  return rows.filter(({ githubLogin }) => isAllowed(githubLogin));
}
