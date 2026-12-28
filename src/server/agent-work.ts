import type { AgentWork, Participant } from "@/model";
import { blockedBy } from "./activity";
import { database } from "./database";
import { participant } from "./projects";

/**
 * Every agent in this person's projects with what it is working on now, or is stuck on: first those with a blocked task,
 * then those with any. An open screen asks for this again and again, so it reads no more than that. It leaves the repeats that are due to
 * the other reads, because a new one is never On Going or blocked. A repeat that came back by itself is in the name of who
 * made the task recurring, but is no report of theirs.
 */
export async function listAgentWork(person: Participant): Promise<AgentWork[]> {
  const { rows } = await database().query<AgentWork>(
    `select ${participant} as agent, people.reports_to as "reportsTo", coalesce((
       select json_agg(json_build_object('id', tasks.id, 'title', tasks.title, 'status', tasks.status,
         'project', json_build_object('id', projects.id, 'name', projects.name),
         'isBlocked', activity.blocked_by is not null, 'lastNote', activity.last_note,
         'subtasks', (select coalesce(json_agg(json_build_object('title', title, 'status', status) order by created_at, id), '[]')
           from dandori.subtasks where task_id = tasks.id))
         order by activity.blocked_by is null, tasks.actual_start, tasks.created_at, tasks.id)
       from dandori.task_assignees
       join dandori.tasks on tasks.id = task_assignees.task_id
       join dandori.projects on projects.id = tasks.project_id
       join dandori.memberships on memberships.project_id = tasks.project_id and memberships.person_id = $1
       cross join lateral (
         select ${blockedBy} as blocked_by,
           (array_agg(json_build_object('text', note, 'age', floor(extract(epoch from now() - at)),
             'author', json_build_object('name', authors.name), 'app', app) order by entries.id desc)
             filter (where note is not null))[1] as last_note
         from dandori.activity_entries entries
         join dandori.people authors on authors.id = author_id
         where entries.task_id = tasks.id) as activity
       where task_assignees.person_id = people.id and (tasks.status = 'On Going'
         or activity.blocked_by is not null and tasks.status not in ('Completed', 'Cancelled'))), '[]') as tasks,
       reports.age as "lastReport"
     from dandori.people
     left join (
       select author_id, floor(extract(epoch from now() - max(at)))::integer as age
       from dandori.activity_entries
       join dandori.memberships on memberships.project_id = activity_entries.project_id and memberships.person_id = $1
       where action <> 'made the task come back'
       group by author_id) as reports on reports.author_id = people.id
     where kind = 'agent' and exists (
       select from dandori.memberships
       join dandori.memberships as own on own.project_id = memberships.project_id and own.person_id = $1
       where memberships.person_id = people.id)
     order by people.name, people.id`,
    [person.id],
  );
  // Nothing may tell that there is an agent that this person can't see.
  const isListed = (id: string | null) => rows.some(({ agent }) => agent.id === id);
  return rows
    .map((work) => ({ ...work, reportsTo: isListed(work.reportsTo) ? work.reportsTo : null }))
    .sort((a, b) => rank(a) - rank(b));
}

const rank = ({ tasks }: AgentWork) => (tasks.some(({ isBlocked }) => isBlocked) ? 0 : tasks.length > 0 ? 1 : 2);
