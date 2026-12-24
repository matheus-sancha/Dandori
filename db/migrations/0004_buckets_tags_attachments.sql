-- A project's own groups for its tasks, in the order the Lead gives them.
create table dandori.buckets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references dandori.projects,
  name text not null,
  position integer not null,
  unique (id, project_id)
);
create index on dandori.buckets (project_id);

alter table dandori.tasks add column bucket_id uuid;
alter table dandori.tasks add foreign key (bucket_id, project_id) references dandori.buckets (id, project_id);
create index on dandori.tasks (bucket_id);

-- One list for all projects. A colour is one of those that tagColors in src/model.ts names.
create table dandori.tags (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  color text not null
);
create unique index tags_one_per_name on dandori.tags (lower(name));

create table dandori.task_tags (
  task_id uuid not null references dandori.tasks,
  tag_id uuid not null references dandori.tags,
  added_at timestamptz not null default clock_timestamp(),
  primary key (task_id, tag_id)
);
create index on dandori.task_tags (tag_id);

-- Links to files that are kept elsewhere.
create table dandori.attachments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references dandori.tasks,
  name text not null,
  url text not null,
  added_at timestamptz not null default clock_timestamp()
);
create index on dandori.attachments (task_id);
