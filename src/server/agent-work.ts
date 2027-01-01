import type { AgentContact, AgentWork, Participant } from "@/model";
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
  const askWork = database().query<Omit<AgentWork, "contacts">>(
    `select ${participant} as agent, people.reports_to as "reportsTo", coalesce((
       select json_agg(json_build_object('id', tasks.id, 'title', tasks.title, 'status', tasks.status,
         'project', json_build_object('id', projects.id, 'name', projects.name),
         'role', memberships.role, 'isBlocked', activity.blocked_by is not null, 'lastNote', activity.last_note,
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
  const [{ rows }, contacts] = await Promise.all([askWork, listContacts(person)]);
  // Nothing may tell that there is an agent that this person can't see.
  const isListed = (id: string | null) => rows.some(({ agent }) => agent.id === id);
  return rows
    .map((work) => ({
      ...work,
      reportsTo: isListed(work.reportsTo) ? work.reportsTo : null,
      contacts: contacts.filter(({ from, to }) => from === work.agent.id && isListed(to)).map(({ kind, to, age }) => ({ kind, to, age })),
    }))
    .sort((a, b) => rank(a) - rank(b));
}

/**
 * Which agents were in touch in the last quarter of an hour, in this person's projects. There are three ways: an agent did
 * something on a task that another one is on, it handed its task to another one for review, or its task was completed and the
 * next one, which waited for that, is another one's.
 */
async function listContacts(person: Participant): Promise<(AgentContact & { from: string })[]> {
  const { rows } = await database().query<AgentContact & { from: string }>(
    `with recent as (
       select entries.* from dandori.activity_entries entries
       join dandori.memberships on memberships.project_id = entries.project_id and memberships.person_id = $1
       where at > now() - interval '15 minutes' and action <> 'made the task come back'),
     contacts as (
       select author_id as "from", others.person_id as "to", 'took part' as kind, at from recent
       cross join lateral (
         select person_id from dandori.task_assignees where task_id = recent.task_id
         union select person_id from dandori.subtask_assignees join dandori.subtasks on subtasks.id = subtask_id
         where subtasks.task_id = recent.task_id) as others
       union all
       select author_id, reviewer_id, 'handed over', at from recent join dandori.tasks on tasks.id = task_id
       where action = 'handed the task over for review'
       union all
       select holders.person_id, next_holders.person_id, 'handed over', at from recent
       join dandori.tasks on tasks.id = task_id and tasks.status = 'Completed'
       join dandori.task_assignees holders on holders.task_id = tasks.id
       join dandori.dependencies on predecessor_id = tasks.id and type = 'Finish to Start'
       join dandori.tasks as next on next.id = successor_id and next.status not in ('Completed', 'Cancelled')
       join dandori.task_assignees next_holders on next_holders.task_id = next.id
       where subtask_id is null and changes -> 'status' ->> 'to' = 'Completed'),
     latest as (
       select distinct on ("from", "to") * from contacts
       where "from" <> "to" and 2 = (select count(*) from dandori.people where id in ("from", "to") and kind = 'agent')
       order by "from", "to", at desc, kind)
     select "from", "to", kind, floor(extract(epoch from now() - at))::integer as age from latest order by at desc, "to"`,
    [person.id],
  );
  return rows;
}

const rank = ({ tasks }: Pick<AgentWork, "tasks">) => (tasks.some(({ isBlocked }) => isBlocked) ? 0 : tasks.length > 0 ? 1 : 2);
