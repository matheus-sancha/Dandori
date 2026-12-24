-- The apps, such as Claude, that people let act for them. The id is the one that Supabase Auth gave the app.
create table dandori.apps (
  id uuid primary key,
  name text not null
);

-- The name of the app that made the change for its author, and empty when they made it themselves.
alter table dandori.activity_entries add column app text;
