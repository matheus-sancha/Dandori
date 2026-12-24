-- Who has to approve a task before it is Completed. That they aren't one of its assignees is checked by the commands.
alter table dandori.tasks
  add column reviewer_id uuid,
  add foreign key (project_id, reviewer_id) references dandori.memberships (project_id, person_id);
create index on dandori.tasks (project_id, reviewer_id);
