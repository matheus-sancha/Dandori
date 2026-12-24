-- What a task waits on. Both tasks are in one project, and a loop is refused by the command that adds the link.
create table dandori.dependencies (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  predecessor_id uuid not null,
  successor_id uuid not null,
  type text not null check (type in ('Finish to Start', 'Start to Start')),
  -- Whole days to wait after the predecessor's finish or start. Below 0 it is how many days early the successor may start.
  delay integer not null default 0,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (predecessor_id, project_id) references dandori.tasks (id, project_id),
  foreign key (successor_id, project_id) references dandori.tasks (id, project_id),
  unique (predecessor_id, successor_id),
  check (predecessor_id <> successor_id)
);
create index on dandori.dependencies (project_id);
create index on dandori.dependencies (successor_id);

-- A day the task isn't planned to start before.
alter table dandori.tasks add column earliest_start date;

-- How many days a started task was paused, up to the pause it is in, and the day that one began.
alter table dandori.tasks add column days_paused integer not null default 0 check (days_paused >= 0);
alter table dandori.tasks add column paused_since date;
-- Pauses weren't counted until now, so this starts with the ones that are still going on.
update dandori.tasks set paused_since = (
  select max(at)::date from dandori.activity_entries
  where task_id = tasks.id and subtask_id is null and changes -> 'status' ->> 'to' = 'Paused'
) where status = 'Paused';
