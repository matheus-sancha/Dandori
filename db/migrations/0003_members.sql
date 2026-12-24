-- Whoever can be a member: a person who signs in or, once they can be created, an agent.
alter table dandori.people add column kind text not null default 'person' check (kind in ('person', 'agent'));

alter table dandori.memberships add check (role in ('Lead', 'Member', 'Sponsor'));
create unique index memberships_one_sponsor on dandori.memberships (project_id) where role = 'Sponsor';

-- Who a task is assigned to. The project is here so that only its members can be, and it always is the task's own.
alter table dandori.tasks add unique (id, project_id);
create table dandori.task_assignees (
  task_id uuid not null,
  project_id uuid not null,
  person_id uuid not null,
  assigned_at timestamptz not null default clock_timestamp(),
  primary key (task_id, person_id),
  foreign key (task_id, project_id) references dandori.tasks (id, project_id),
  foreign key (project_id, person_id) references dandori.memberships (project_id, person_id)
);
create index on dandori.task_assignees (project_id, person_id);

-- Whose membership changed, for an entry about that.
alter table dandori.activity_entries add column member_id uuid references dandori.people;
