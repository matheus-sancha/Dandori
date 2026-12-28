import type { PoolClient } from "pg";
import type { Participant, Recurrence, Repeat } from "@/model";
import { findNextDate, listDates } from "@/recurrence";
import { today } from "./config";
import { database } from "./database";

/*
 * Moves recurring tasks on to their next date. No job does this on that day: whoever reads the project first from then on
 * does. The commands that make a task recurring, and change or stop it, are in commands.ts.
 */

/** A recurring task's rule, in the shape that the model has. */
const recurrenceObject = `json_build_object('every', recurrences.every, 'unit', recurrences.unit, 'weekdays', recurrences.weekdays,
  'start', recurrences.starts_on, 'end', recurrences.ends_on)`;

/** Which repeat a task is, or null. It goes in a query on `tasks`. */
export const repeatColumn = `
  (select json_build_object('series', recurrences.id, 'date', tasks.repeats_on, 'recurrence', ${recurrenceObject},
     'createdBy', recurrences.created_by, 'next', recurrences.next_on)
   from dandori.recurrences where recurrences.id = tasks.recurrence_id) as repeat`;

/** Whether a recurring task's next date has come, while no repeat of it is open. The first parameter is today. */
const isDue = `recurrences.next_on <= $1 and not exists (
  select from dandori.tasks where recurrence_id = recurrences.id and status not in ('Completed', 'Cancelled'))`;

/** Adds the repeats whose date has come, to a project or, for null, to all of this person's projects. */
export async function addDueRepeats(person: Participant, projectId: string | null) {
  const { rows } = await database().query<{ projectId: string }>(
    `select distinct recurrences.project_id as "projectId" from dandori.recurrences
     join dandori.memberships on memberships.project_id = recurrences.project_id
     where ${isDue} and memberships.person_id = $2 and ($3::uuid is null or recurrences.project_id = $3)`,
    [today(), person.id, projectId],
  );
  for (const { projectId } of rows) {
    const db = await database().connect();
    let broken: unknown;
    try {
      await db.query("begin");
      // Alone, so that of two readers at the same moment the second one finds nothing left to add.
      await db.query("select from dandori.projects where id = $1 for update", [projectId]);
      await addDueRepeatsIn(db, projectId);
      await db.query("commit");
    } catch (error) {
      await db.query("rollback").catch((failure) => (broken = failure));
      throw error;
    } finally {
      db.release(broken !== undefined);
    }
  }
}

/** The same inside a command, which has the project locked for itself. */
export async function addDueRepeatsIn(db: PoolClient, projectId: string) {
  const { rows } = await db.query<{ id: string; next: string; recurrence: Recurrence }>(
    `select id, next_on::text as next, ${recurrenceObject} as recurrence from dandori.recurrences
     where ${isDue} and project_id = $2 order by next_on, created_at`,
    [today(), projectId],
  );
  for (const { id, next, recurrence } of rows) {
    await addRepeat(db, id, next);
    await db.query("update dandori.recurrences set next_on = $2 where id = $1", [id, findNextDate(recurrence, next)]);
  }
}

/** Copies the last repeat to a new one. Its subtasks are open again, and due as many days later as the task is. */
async function addRepeat(db: PoolClient, series: string, date: string) {
  const { rows } = await db.query<{ source: string; id: string; projectId: string }>(
    `with source as (select * from dandori.tasks where recurrence_id = $1 order by repeats_on desc limit 1)
     insert into dandori.tasks (project_id, title, notes, duration, priority, reviewer_id, bucket_id, recurrence_id, repeats_on)
     select project_id, title, notes, duration, priority, reviewer_id, bucket_id, recurrence_id, $2 from source
     returning id, project_id as "projectId", (select id from source) as source`,
    [series, date],
  );
  const { source, id, projectId } = rows[0]!;
  const copied = [source, id];
  await db.query(
    `insert into dandori.task_assignees (task_id, project_id, person_id, assigned_at)
     select $2, project_id, person_id, assigned_at from dandori.task_assignees where task_id = $1`,
    copied,
  );
  await db.query(
    "insert into dandori.task_tags (task_id, tag_id, added_at) select $2, tag_id, added_at from dandori.task_tags where task_id = $1",
    copied,
  );
  await db.query(
    "insert into dandori.attachments (task_id, name, url, added_at) select $2, name, url, added_at from dandori.attachments where task_id = $1",
    copied,
  );
  await db.query(
    `insert into dandori.github_links (task_id, repo, number, title, state, is_pull_request, checked_at, added_at)
     select $2, repo, number, title, state, is_pull_request, checked_at, added_at from dandori.github_links where task_id = $1`,
    copied,
  );
  await db.query(
    `with copies as (select *, gen_random_uuid() as copy_id from dandori.subtasks where task_id = $1),
     added as (
       insert into dandori.subtasks (id, task_id, project_id, title, due_date, created_at)
       select copy_id, $2, project_id, title, due_date + ($3::date - (select repeats_on from dandori.tasks where id = $1)), created_at from copies)
     insert into dandori.subtask_assignees (subtask_id, project_id, person_id, assigned_at)
     select copy_id, project_id, person_id, assigned_at from copies join dandori.subtask_assignees using (project_id) where subtask_id = copies.id`,
    [...copied, date],
  );
  // Nobody did this, but it follows from what the member did who made the task recurring.
  await db.query(
    `insert into dandori.activity_entries (project_id, task_id, author_id, action, changes)
     select $1, $2, created_by, 'made the task come back', $4 from dandori.recurrences where id = $3`,
    [projectId, id, series, { comesBackOn: { from: null, to: date } }],
  );
}

/** Skips the fixed dates that came while a repeat was open, today included, and answers them. */
export async function skipMissedDates(db: PoolClient, { series, recurrence, next }: Repeat): Promise<string[]> {
  const missed = next ? listDates(recurrence, next, today()) : [];
  const last = missed.at(-1);
  if (last) await db.query("update dandori.recurrences set next_on = $2 where id = $1", [series, findNextDate(recurrence, last)]);
  return missed;
}
