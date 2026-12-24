-- A milestone is a task that takes no days.
alter table dandori.tasks
  drop constraint tasks_duration_check,
  add constraint tasks_duration_check check (duration >= 0),
  -- The day it has to be finished. It only flags the task, and moves nothing.
  add column deadline date;

-- What a project is for. A goal is reached when its milestone completes.
create table dandori.goals (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  -- That it is a milestone is checked by the commands, and no task ever becomes one or stops being one.
  milestone_id uuid not null,
  statement text not null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (milestone_id, project_id) references dandori.tasks (id, project_id)
);
create index on dandori.goals (project_id);
create index on dandori.goals (milestone_id);
