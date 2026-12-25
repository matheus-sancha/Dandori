-- A project's time boxes. That they don't overlap is checked by the commands, which lock the project for it.
create table dandori.sprints (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references dandori.projects,
  name text not null,
  starts_on date not null,
  ends_on date not null,
  check (ends_on >= starts_on),
  unique (id, project_id)
);
create index on dandori.sprints (project_id);

alter table dandori.tasks add column sprint_id uuid;
alter table dandori.tasks add foreign key (sprint_id, project_id) references dandori.sprints (id, project_id);
create index on dandori.tasks (sprint_id);
