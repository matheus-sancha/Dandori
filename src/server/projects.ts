import { z } from "zod";
import type { Project, Task } from "@/model";
import { database } from "./database";
import type { Person } from "./people";

export const projectColumns = `projects.id, projects.name, projects.start_date::text as "startDate"`;

export const taskColumns = `
  tasks.id, tasks.project_id as "projectId", tasks.title, tasks.notes, tasks.duration, tasks.status,
  case when tasks.status = 'Completed' then 100 else tasks.progress end as progress,
  tasks.actual_start::text as "actualStart", tasks.actual_finish::text as "actualFinish"`;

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
