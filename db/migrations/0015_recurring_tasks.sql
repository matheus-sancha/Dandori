-- How often a task comes back, on fixed dates. Each time that it does is a task of its own, which is called a repeat.
create table dandori.recurrences (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references dandori.projects,
  every integer not null check (every >= 1),
  unit text not null check (unit in ('day', 'week', 'month')),
  -- Only for weeks, and at least one then.
  weekdays text[] not null check ((unit = 'week') = (cardinality(weekdays) > 0)),
  -- The day that the dates are counted from.
  starts_on date not null,
  -- No repeat comes after this day.
  ends_on date,
  -- The first fixed date that is still to become a repeat or to be skipped. Empty when no more come.
  next_on date,
  -- Whoever made the task recurring, and can change or stop it beside the Lead.
  created_by uuid not null references dandori.people,
  created_at timestamptz not null default clock_timestamp(),
  unique (id, project_id)
);
create index on dandori.recurrences (project_id);

alter table dandori.tasks add column recurrence_id uuid;
-- The fixed date that a repeat is for.
alter table dandori.tasks add column repeats_on date;
alter table dandori.tasks add foreign key (recurrence_id, project_id) references dandori.recurrences (id, project_id);
alter table dandori.tasks add check ((recurrence_id is null) = (repeats_on is null));
-- A milestone doesn't repeat.
alter table dandori.tasks add check (recurrence_id is null or duration > 0);
create unique index on dandori.tasks (recurrence_id, repeats_on);
