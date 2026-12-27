-- Which other agent of the same owner an agent reports to, and the GitHub repos where a person's team builds, each written
-- as owner/name in the order they were added.
alter table dandori.people
  add column reports_to uuid references dandori.people on delete set null,
  add column team_repos text[] not null default '{}',
  add check (reports_to is null or (kind = 'agent' and reports_to <> id));
create index on dandori.people (reports_to);
