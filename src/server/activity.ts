import { z } from "zod";
import type { ActivityEntry, ActivityPage, ActivitySummary, Participant } from "@/model";
import { describeChange, listPeopleIn, type SavedChange } from "./activity-words";
import { timeZone } from "./config";
import { database } from "./database";
import { participant } from "./projects";

/**
 * The Blocked note that still counts, or null, from the `entries` of one task. A note and a move to another status each
 * decide whether the task is blocked, and the last one counts.
 */
export const blockedBy = `(array_agg(case when is_blocked then note end order by entries.id desc)
  filter (where note is not null or (subtask_id is null and changes ? 'status')))[1]`;

/** What each task's activity comes down to, by the task's id. There is nothing for someone who isn't a member of the project. */
export async function summarizeActivity(person: Participant, projectId: string | null): Promise<Record<string, ActivitySummary>> {
  const { rows } = await database().query<ActivitySummary & { taskId: string }>(
    `select tasks.id as "taskId", count(note)::integer as notes, coalesce(max(entries.id), 0)::text as "lastEntry",
       to_char(coalesce(max(at), tasks.created_at) at time zone $3, 'YYYY-MM-DD') as "lastDay",
       ${blockedBy} as "blockedBy",
       case when tasks.status = 'In Review' then to_char(max(at)
         filter (where subtask_id is null and changes -> 'status' ->> 'to' = 'In Review') at time zone $3, 'YYYY-MM-DD') end as "inReviewSince",
       to_char(tasks.created_at at time zone $3, 'YYYY-MM-DD') as "addedOn",
       (array_agg(json_build_object('author', json_build_object('name', people.name), 'app', app))
         filter (where action = 'added the task'))[1] as "addedBy"
     from dandori.tasks
     join dandori.memberships on memberships.project_id = tasks.project_id
     left join dandori.activity_entries entries on entries.task_id = tasks.id
     left join dandori.people on people.id = author_id
     where ($1::uuid is null or tasks.project_id = $1) and memberships.person_id = $2 group by tasks.id`,
    [projectId, person.id, timeZone()],
  );
  return Object.fromEntries(rows.map(({ taskId, ...activity }) => [taskId, activity]));
}

type ActivityFilter = {
  projectId?: string;
  taskId?: string;
  /** Only tasks that at least one member of this kind is assigned to now. */
  heldBy?: Participant["kind"];
  /** Only what came before the entry with this id. */
  before?: string;
  /** The most entries to answer with. */
  limit?: number;
};

const filterIds = z.object({ projectId: z.uuid().optional(), taskId: z.uuid().optional(), before: z.string().regex(/^\d{1,18}$/).optional() });

/** What happened to the tasks of this person's projects, newest first. */
export async function listActivity(person: Participant, { limit = 50, heldBy, ...filter }: ActivityFilter = {}): Promise<ActivityPage> {
  const ids = filterIds.safeParse(filter);
  if (!ids.success) return { entries: [], hasOlder: false };
  const { projectId, taskId, before } = ids.data;
  const { rows } = await database().query<SavedEntry>(
    `select entries.id::text, to_char(at at time zone $6, 'YYYY-MM-DD') as day, to_char(at at time zone $6, 'HH24:MI') as time,
       ${participant} as author,
       json_build_object('id', projects.id, 'name', projects.name) as project,
       json_build_object('id', tasks.id, 'title', tasks.title) as task,
       app, action, changes, subtasks.title as "subtaskTitle", note, is_blocked as "isBlocked"
     from dandori.activity_entries entries
     join dandori.memberships on memberships.project_id = entries.project_id and memberships.person_id = $1
     join dandori.projects on projects.id = entries.project_id
     join dandori.tasks on tasks.id = entries.task_id
     join dandori.people on people.id = author_id
     left join dandori.subtasks on subtasks.id = subtask_id
     where ($2::uuid is null or entries.project_id = $2) and ($3::uuid is null or entries.task_id = $3)
       and ($4::bigint is null or entries.id < $4)
       and ($7::text is null or exists (
         select from dandori.task_assignees join dandori.people holders on holders.id = person_id
         where task_id = entries.task_id and holders.kind = $7))
     order by entries.id desc limit $5`,
    [person.id, projectId, taskId, before, limit + 1, timeZone(), heldBy],
  );
  const { rows: people } = await database().query<Pick<Participant, "id" | "name">>("select id, name from dandori.people where id = any ($1)", [
    rows.flatMap(({ changes }) => listPeopleIn(changes)),
  ]);
  const names = new Map(people.map(({ id, name }) => [id, name]));
  const entries = rows.slice(0, limit).map(({ action, changes, subtaskTitle, note, isBlocked, ...entry }): ActivityEntry => {
    if (note !== null) return { ...entry, kind: "note", text: note, isBlocked };
    return { ...entry, kind: "change", text: describeChange({ action, changes, subtaskTitle }, names) };
  });
  return { entries, hasOlder: rows.length > limit };
}

type SavedEntry = Pick<ActivityEntry, "id" | "day" | "time" | "author" | "app" | "project" | "task"> &
  SavedChange & { note: string | null; isBlocked: boolean };
