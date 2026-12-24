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

-- When a task was paused. Each pause is kept, because which of its days count depends on when the task really started.
create table dandori.pauses (
  id bigint generated always as identity primary key,
  task_id uuid not null references dandori.tasks,
  began_on date not null,
  -- The day the task went on. Empty while it is paused.
  ended_on date
);
create index on dandori.pauses (task_id);
-- The pauses until now are in the activity. A day is the one it was in the default time zone.
insert into dandori.pauses (task_id, began_on, ended_on)
select task_id, (at at time zone 'America/Sao_Paulo')::date, (next_at at time zone 'America/Sao_Paulo')::date
from (
  select task_id, at, changes, lead(at) over (partition by task_id order by id) as next_at
  from dandori.activity_entries where subtask_id is null and changes ? 'status'
) as moves
where changes -> 'status' ->> 'to' = 'Paused'
order by at;
