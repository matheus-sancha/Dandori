import type { PoolClient } from "pg";
import { z } from "zod";
import type { Baseline, Bucket, Dependency, FoundTasks, Goal, Member, Participant, Project, Sprint, Task } from "@/model";
import type { ProjectPlan } from "@/project-status";
import { isAllowed } from "./config";
import { database } from "./database";
import { addDueRepeats, repeatColumn } from "./repeats";

export const projectColumns = `projects.id, projects.name, projects.start_date::text as "startDate", projects.quiet_days as "quietDays", projects.repos`;

/** A row of `github_links` as the model has it. */
export const githubLinkObject = `json_build_object('id', github_links.id, 'repo', github_links.repo, 'number', github_links.number,
  'title', github_links.title, 'state', github_links.state, 'checkedAt', to_char(github_links.checked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))`;

const subtaskProgress = "case when subtasks.status = 'Completed' then 100 else subtasks.progress end";

export const taskColumns = `
  tasks.id, tasks.project_id as "projectId", tasks.title, tasks.notes, tasks.duration,
  tasks.earliest_start::text as "earliestStart", tasks.deadline::text, tasks.status,
  case when tasks.status = 'Completed' then 100 else coalesce(
    (select floor(avg(${subtaskProgress}))::integer from dandori.subtasks where task_id = tasks.id and status <> 'Cancelled'),
    tasks.progress) end as progress, tasks.priority,
  array(select person_id::text from dandori.task_assignees where task_id = tasks.id order by assigned_at, person_id) as assignees,
  tasks.reviewer_id as reviewer,
  (select json_build_object('id', id, 'name', name) from dandori.buckets where id = tasks.bucket_id) as bucket,
  (select json_build_object('id', id, 'name', name, 'start', starts_on, 'end', ends_on) from dandori.sprints where id = tasks.sprint_id) as sprint,
  (select coalesce(json_agg(json_build_object('id', tags.id, 'name', tags.name, 'color', tags.color) order by task_tags.added_at), '[]')
   from dandori.task_tags join dandori.tags on tags.id = task_tags.tag_id where task_tags.task_id = tasks.id) as tags,
  (select coalesce(json_agg(json_build_object('id', id, 'name', name, 'url', url) order by added_at), '[]')
   from dandori.attachments where task_id = tasks.id) as attachments,
  (select coalesce(json_agg(${githubLinkObject} order by added_at), '[]') from dandori.github_links where task_id = tasks.id) as "githubLinks",
  (select coalesce(json_agg(json_build_object('id', id, 'title', title, 'status', status, 'progress', ${subtaskProgress},
     'assignees', array(select person_id from dandori.subtask_assignees where subtask_id = subtasks.id order by assigned_at, person_id),
     'dueDate', due_date, 'actualFinish', actual_finish) order by created_at, id), '[]')
   from dandori.subtasks where task_id = tasks.id) as subtasks,
  tasks.actual_start::text as "actualStart", tasks.actual_finish::text as "actualFinish",
  (select coalesce(json_agg(json_build_object('from', began_on, 'to', ended_on) order by id), '[]')
   from dandori.pauses where task_id = tasks.id) as pauses,${repeatColumn}`;

export const dependencyColumns = `
  dependencies.id, predecessor_id as predecessor, successor_id as successor, dependencies.type, dependencies.delay`;

export const goalColumns = "goals.id, goals.statement, goals.milestone_id as milestone";

/** Someone in `people` as the model has them, which leaves out what only the other kind has. */
export const participant = `jsonb_strip_nulls(jsonb_build_object(
  'id', people.id, 'kind', people.kind, 'name', people.name, 'githubLogin', people.github_login, 'icon', people.icon,
  'owner', (select jsonb_build_object('id', owners.id, 'name', owners.name) from dandori.people owners where owners.id = people.owner_id)))`;

/** The projects this person is a member of. */
export async function listProjects(person: Participant, db: Pick<PoolClient, "query"> = database()): Promise<Project[]> {
  const { rows } = await db.query<Project>(
    `select ${projectColumns} from dandori.projects
     join dandori.memberships on memberships.project_id = projects.id
     where memberships.person_id = $1 order by projects.name, projects.id`,
    [person.id],
  );
  return rows;
}

/** A project, or null when it doesn't exist or this person isn't a member of it. */
export async function getProject(person: Participant, id: string): Promise<Project | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const { rows } = await database().query<Project>(
    `select ${projectColumns} from dandori.projects
     join dandori.memberships on memberships.project_id = projects.id
     where projects.id = $1 and memberships.person_id = $2`,
    [id, person.id],
  );
  return rows[0] ?? null;
}

/** The projects this person is a member of, or only the one with this id, each with its plan and the name of its Lead. */
export async function listPlans(person: Participant, projectId: string | null = null): Promise<(ProjectPlan & { lead: string })[]> {
  const [{ rows: projects }, tasks, dependencies, baselines] = await Promise.all([
    database().query<Project & { lead: string }>(
      `select ${projectColumns}, people.name as lead from dandori.projects
       join dandori.memberships on memberships.project_id = projects.id
       join dandori.memberships as leads on leads.project_id = projects.id and leads.role = 'Lead'
       join dandori.people on people.id = leads.person_id
       where memberships.person_id = $1 and ($2::uuid is null or projects.id = $2) order by projects.name, projects.id`,
      [person.id, projectId],
    ),
    listTasks(person, projectId),
    listDependencies(person, projectId),
    listBaselines(person, projectId),
  ]);
  const projectOf = new Map(tasks.map((task) => [task.id, task.projectId]));
  const tasksIn = Map.groupBy(tasks, ({ projectId }) => projectId);
  const dependenciesIn = Map.groupBy(dependencies, ({ successor }) => projectOf.get(successor));
  const picked = new Map(baselines.filter(({ isPicked }) => isPicked).map((baseline) => [baseline.projectId, baseline]));
  return projects.map(({ lead, ...project }) => ({
    project,
    lead,
    tasks: tasksIn.get(project.id) ?? [],
    dependencies: dependenciesIn.get(project.id) ?? [],
    baseline: picked.get(project.id) ?? null,
  }));
}

/**
 * A project's tasks, oldest first, or those of all this person's projects when it is null. There are none for someone who
 * isn't a member of it. Without a command's connection, it first adds the repeats of recurring tasks whose date has come.
 */
export async function listTasks(person: Participant, projectId: string | null, db?: PoolClient): Promise<Task[]> {
  if (!db) await addDueRepeats(person, projectId);
  const { rows } = await (db ?? database()).query<Task>(
    `select ${taskColumns} from dandori.tasks
     join dandori.memberships on memberships.project_id = tasks.project_id
     where ($1::uuid is null or tasks.project_id = $1) and memberships.person_id = $2 order by tasks.created_at, tasks.id`,
    [projectId, person.id],
  );
  return rows;
}

/** A title as it is compared in a search: without accents, which are marks of their own once a letter is taken apart, or capitals. */
const plain = (text: string) => String.raw`regexp_replace(lower(normalize(${text}, nfd)), '[\u0300-\u036f]', '', 'g')`;
const mostFound = 20;

/**
 * The tasks with this text in their title, in all this person's projects: the open ones first, and of those the ones that
 * start with it.
 */
export async function findTasks(person: Participant, text: string): Promise<FoundTasks> {
  if (!text.trim()) return { tasks: [], hasMore: false };
  await addDueRepeats(person, null);
  const place = `strpos(${plain("tasks.title")}, ${plain("$2")})`;
  const { rows } = await database().query<FoundTasks["tasks"][number]>(
    `select tasks.id, tasks.title, tasks.status, tasks.duration, json_build_object('id', projects.id, 'name', projects.name) as project
     from dandori.tasks
     join dandori.projects on projects.id = tasks.project_id
     join dandori.memberships on memberships.project_id = tasks.project_id
     where memberships.person_id = $1 and ${place} > 0
     order by tasks.status in ('Completed', 'Cancelled'), ${place} > 1, ${plain("tasks.title")}, tasks.created_at desc, tasks.id
     limit $3`,
    [person.id, text.trim(), mostFound + 1],
  );
  return { tasks: rows.slice(0, mostFound), hasMore: rows.length > mostFound };
}

/** The id of the project a task is in, which never changes, or null when there is no such task for this person. */
export async function findProjectId(person: Participant, taskId: string, db: Pick<PoolClient, "query"> = database()): Promise<string | null> {
  const { rows } = await db.query<Pick<Task, "projectId">>(
    `select tasks.project_id as "projectId" from dandori.tasks
     join dandori.memberships on memberships.project_id = tasks.project_id
     where tasks.id = $1 and memberships.person_id = $2`,
    [taskId, person.id],
  );
  return rows[0]?.projectId ?? null;
}

/** A project with who is in it and who is looking, or null when getProject has nothing for this person. */
export async function openProject(person: Participant, id: string) {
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
export async function listMembers(person: Participant, projectId: string, db: Pick<PoolClient, "query"> = database()): Promise<Member[]> {
  return (await groupMembers(person, projectId, db)).get(projectId) ?? [];
}

/** The members of all this person's projects, or of one, by the project's id. */
export async function groupMembers(person: Participant, projectId: string | null = null, db: Pick<PoolClient, "query"> = database()) {
  const { rows } = await db.query<{ projectId: string; member: Member }>(
    `select memberships.project_id as "projectId", ${participant} || jsonb_build_object('role', memberships.role) as member
     from dandori.memberships
     join dandori.memberships as own on own.project_id = memberships.project_id and own.person_id = $2
     join dandori.people on people.id = memberships.person_id
     where ($1::uuid is null or memberships.project_id = $1)
     order by memberships.role <> 'Lead', people.name, people.id`,
    [projectId, person.id],
  );
  return groupByProject(rows, ({ member }) => member);
}

/** A project's buckets, in the Lead's order. There are none for someone who isn't a member of it. */
export async function listBuckets(person: Participant, projectId: string, db: Pick<PoolClient, "query"> = database()): Promise<Bucket[]> {
  return (await groupBuckets(person, projectId, db)).get(projectId) ?? [];
}

/** The buckets of all this person's projects, or of one, by the project's id. */
export async function groupBuckets(person: Participant, projectId: string | null = null, db: Pick<PoolClient, "query"> = database()) {
  const { rows } = await db.query<{ projectId: string } & Bucket>(
    `select buckets.project_id as "projectId", buckets.id, buckets.name from dandori.buckets
     join dandori.memberships on memberships.project_id = buckets.project_id
     where ($1::uuid is null or buckets.project_id = $1) and memberships.person_id = $2 order by buckets.position`,
    [projectId, person.id],
  );
  return groupByProject(rows, ({ id, name }): Bucket => ({ id, name }));
}

/** A project's sprints, first one first. There are none for someone who isn't a member of it. */
export async function listSprints(person: Participant, projectId: string, db: Pick<PoolClient, "query"> = database()): Promise<Sprint[]> {
  return (await groupSprints(person, projectId, db)).get(projectId) ?? [];
}

/** The sprints of all this person's projects, or of one, by the project's id. */
export async function groupSprints(person: Participant, projectId: string | null = null, db: Pick<PoolClient, "query"> = database()) {
  const { rows } = await db.query<{ projectId: string } & Sprint>(
    `select sprints.project_id as "projectId", sprints.id, sprints.name, starts_on::text as start, ends_on::text as "end"
     from dandori.sprints
     join dandori.memberships on memberships.project_id = sprints.project_id
     where ($1::uuid is null or sprints.project_id = $1) and memberships.person_id = $2 order by starts_on`,
    [projectId, person.id],
  );
  return groupByProject(rows, ({ id, name, start, end }): Sprint => ({ id, name, start, end }));
}

const groupByProject = <R extends { projectId: string }, T>(rows: R[], read: (row: R) => T): Map<string, T[]> =>
  new Map([...Map.groupBy(rows, ({ projectId }) => projectId)].map(([projectId, rows]) => [projectId, rows.map(read)]));

/** The links between a project's tasks, oldest first, or for null those in all this person's projects. There are none for someone who isn't a member of it. */
export async function listDependencies(
  person: Participant,
  projectId: string | null,
  db: Pick<PoolClient, "query"> = database(),
): Promise<Dependency[]> {
  const { rows } = await db.query<Dependency>(
    `select ${dependencyColumns} from dandori.dependencies
     join dandori.memberships on memberships.project_id = dependencies.project_id
     where ($1::uuid is null or dependencies.project_id = $1) and memberships.person_id = $2 order by dependencies.created_at, dependencies.id`,
    [projectId, person.id],
  );
  return rows;
}

/** What a project is for, oldest first, or for null what all this person's projects are for. There is nothing for someone who isn't a member of it. */
export async function listGoals(person: Participant, projectId: string | null): Promise<Goal[]> {
  const { rows } = await database().query<Goal>(
    `select ${goalColumns} from dandori.goals
     join dandori.memberships on memberships.project_id = goals.project_id
     where ($1::uuid is null or goals.project_id = $1) and memberships.person_id = $2 order by goals.created_at, goals.id`,
    [projectId, person.id],
  );
  return rows;
}

/** A project's baselines, oldest first, or for null those of all this person's projects. There are none for someone who isn't a member of it. */
export async function listBaselines(
  person: Participant,
  projectId: string | null,
  db: Pick<PoolClient, "query"> = database(),
): Promise<Baseline[]> {
  const { rows } = await db.query<Baseline>(
    `select baselines.id, baselines.project_id as "projectId", baselines.name, baselines.taken_on::text as "takenOn",
       baselines.id = coalesce(projects.picked_baseline_id, first_value(baselines.id) over (
         partition by baselines.project_id order by baselines.created_at, baselines.id)) as "isPicked",
       (select coalesce(json_object_agg(task_id, json_build_object('start', planned_start, 'finish', planned_finish, 'duration', duration)), '{}')
        from dandori.baseline_tasks where baseline_id = baselines.id) as tasks
     from dandori.baselines
     join dandori.projects on projects.id = baselines.project_id
     join dandori.memberships on memberships.project_id = baselines.project_id
     where ($1::uuid is null or baselines.project_id = $1) and memberships.person_id = $2 order by baselines.created_at, baselines.id`,
    [projectId, person.id],
  );
  return rows;
}

/**
 * Who the Lead can still add to a project: everyone who has signed in and may use Dandori, and the agents of those people
 * that aren't revoked. A command passes its own connection, to read what it has locked.
 */
export async function listPeopleToAdd(lead: Participant, projectId: string, db: Pick<PoolClient, "query"> = database()): Promise<Participant[]> {
  const { rows } = await db.query<{ candidate: Participant; responsible: string }>(
    `select ${participant} as candidate, coalesce(people.github_login, owner_account.github_login) as responsible from dandori.people
     left join dandori.people owner_account on owner_account.id = people.owner_id
     where exists (select from dandori.memberships where project_id = $1 and person_id = $2 and role = 'Lead')
       and not exists (select from dandori.memberships where project_id = $1 and person_id = people.id)
       and (people.kind = 'person' or people.token_hash is not null)
     order by people.name, people.id`,
    [projectId, lead.id],
  );
  return rows.filter(({ responsible }) => isAllowed(responsible)).map(({ candidate }) => candidate);
}
