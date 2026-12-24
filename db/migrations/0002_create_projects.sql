create table dandori.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  start_date date not null,
  created_at timestamptz not null default now()
);

create table dandori.memberships (
  project_id uuid not null references dandori.projects,
  person_id uuid not null references dandori.people,
  role text not null,
  primary key (project_id, person_id)
);
create index on dandori.memberships (person_id);
create unique index memberships_one_lead on dandori.memberships (project_id) where role = 'Lead';

create table dandori.tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references dandori.projects,
  title text not null,
  notes text not null default '',
  -- Whole calendar days.
  duration integer not null default 1 check (duration >= 1),
  status text not null default 'Not Started'
    check (status in ('Not Started', 'On Going', 'In Review', 'Completed', 'Paused', 'Cancelled')),
  -- The percentage set by hand. A Completed task counts as 100 whatever this says.
  progress integer not null default 0 check (progress between 0 and 100),
  -- The days the work really started and finished.
  actual_start date,
  actual_finish date,
  created_at timestamptz not null default now()
);
create index on dandori.tasks (project_id);

-- What happened, one row per change. Rows are only ever added.
create table dandori.activity_entries (
  id bigint generated always as identity primary key,
  project_id uuid not null references dandori.projects,
  -- Empty for a change to the project itself.
  task_id uuid references dandori.tasks,
  author_id uuid not null references dandori.people,
  at timestamptz not null default now(),
  action text not null,
  -- The fields that changed: {"duration": {"from": 1, "to": 3}}
  changes jsonb not null
);
create index on dandori.activity_entries (project_id);
create index on dandori.activity_entries (task_id);
