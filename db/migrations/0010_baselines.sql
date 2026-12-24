-- A named copy of a project's plan, to see later how far it has moved. Only its name ever changes.
create table dandori.baselines (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references dandori.projects,
  name text not null,
  -- In the time zone that everyone shares, like every other day.
  taken_on date not null,
  created_at timestamptz not null default clock_timestamp(),
  unique (id, project_id)
);
create index on dandori.baselines (project_id);

-- Every task that had planned dates when it was taken, as it was then.
create table dandori.baseline_tasks (
  baseline_id uuid not null,
  task_id uuid not null,
  -- The baseline's own. It is here so that a baseline only holds tasks of its project.
  project_id uuid not null,
  planned_start date not null,
  planned_finish date not null,
  duration integer not null,
  primary key (baseline_id, task_id),
  foreign key (baseline_id, project_id) references dandori.baselines (id, project_id),
  foreign key (task_id, project_id) references dandori.tasks (id, project_id)
);
create index on dandori.baseline_tasks (task_id);

-- The baseline that the Lead picked to measure the project against. Until then it is the oldest one.
alter table dandori.projects add column picked_baseline_id uuid;
alter table dandori.projects add foreign key (picked_baseline_id, id) references dandori.baselines (id, project_id);
