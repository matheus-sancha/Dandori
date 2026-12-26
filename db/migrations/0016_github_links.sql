-- An issue or a pull request on GitHub that a task is about, with what GitHub last said about it.
create table dandori.github_links (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references dandori.tasks,
  -- Written as owner/name.
  repo text not null,
  number integer not null check (number > 0),
  -- Both are empty while GitHub hasn't told, or doesn't let Dandori see it.
  title text,
  state text check (state in ('open', 'draft', 'merged', 'closed')),
  checked_at timestamptz,
  added_at timestamptz not null default clock_timestamp(),
  check ((title is null) = (state is null))
);
-- GitHub ignores case in the names of repos.
create unique index github_links_once_per_task on dandori.github_links (task_id, lower(repo), number);

-- The repos that a project is about, each written as owner/name, in the order they were added.
alter table dandori.projects add column repos text[] not null default '{}';
