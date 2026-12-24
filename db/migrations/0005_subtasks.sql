create table dandori.subtasks (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null,
  -- The task's own. It is here so that only the project's members can be assigned.
  project_id uuid not null,
  title text not null,
  status text not null default 'Not Started' check (status in ('Not Started', 'On Going', 'Completed', 'Paused', 'Cancelled')),
  -- The percentage set by hand. A Completed subtask counts as 100 whatever this says.
  progress integer not null default 0 check (progress between 0 and 100),
  due_date date,
  -- The day it was really finished.
  actual_finish date,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (task_id, project_id) references dandori.tasks (id, project_id),
  unique (id, project_id)
);
create index on dandori.subtasks (task_id);

create table dandori.subtask_assignees (
  subtask_id uuid not null,
  project_id uuid not null,
  person_id uuid not null,
  assigned_at timestamptz not null default clock_timestamp(),
  primary key (subtask_id, person_id),
  foreign key (subtask_id, project_id) references dandori.subtasks (id, project_id),
  foreign key (project_id, person_id) references dandori.memberships (project_id, person_id)
);
create index on dandori.subtask_assignees (project_id, person_id);

-- Which subtask of the task changed, for an entry about that.
alter table dandori.activity_entries add column subtask_id uuid references dandori.subtasks;
