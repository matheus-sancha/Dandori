import { z } from "zod";
import type { Member, Project, Task } from "@/model";
import { isAllowed } from "./config";
import { database } from "./database";
import type { Person } from "./people";

export const projectColumns = `projects.id, projects.name, projects.start_date::text as "startDate"`;

export const taskColumns = `
  tasks.id, tasks.project_id as "projectId", tasks.title, tasks.notes, tasks.duration, tasks.status,
  case when tasks.status = 'Completed' then 100 else tasks.progress end as progress,
  array(select person_id::text from dandori.task_assignees where task_id = tasks.id order by assigned_at, person_id) as assignees,
  tasks.actual_start::text as "actualStart", tasks.actual_finish::text as "actualFinish"`;

export const memberColumns = `
  people.id, people.kind, people.name, people.github_login as "githubLogin", memberships.role`;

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
export async function listTasks(person: Person, projectId: string): Promise<Task[]> {
  const { rows } = await database().query<Task>(
    `select ${taskColumns} from dandori.tasks
     join dandori.memberships on memberships.project_id = tasks.project_id
     where tasks.project_id = $1 and memberships.person_id = $2 order by tasks.created_at, tasks.id`,
    [projectId, person.id],
  );
  return rows;
}

/** Who is in a project: the Lead, then the others by name. There is nobody for someone who isn't a member of it. */
export async function listMembers(person: Person, projectId: string): Promise<Member[]> {
  const { rows } = await database().query<Member>(
    `select ${memberColumns} from dandori.memberships
     join dandori.people on people.id = memberships.person_id
     where memberships.project_id = $1
       and exists (select from dandori.memberships as own where own.project_id = $1 and own.person_id = $2)
     order by memberships.role <> 'Lead', people.name, people.id`,
    [projectId, person.id],
  );
  return rows;
}

/** Who the Lead can still add to a project: everyone who has signed in and may use Dandori. */
export async function listPeopleToAdd(lead: Person, projectId: string): Promise<Omit<Member, "role">[]> {
  const { rows } = await database().query<Omit<Member, "role">>(
    `select people.id, people.kind, people.name, people.github_login as "githubLogin" from dandori.people
     where exists (select from dandori.memberships where project_id = $1 and person_id = $2 and role = 'Lead')
       and not exists (select from dandori.memberships where project_id = $1 and person_id = people.id)
     order by people.name, people.id`,
    [projectId, lead.id],
  );
  return rows.filter(({ githubLogin }) => isAllowed(githubLogin));
}
