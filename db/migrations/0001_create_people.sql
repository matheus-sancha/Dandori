create table dandori.people (
  -- The person's user id in Supabase Auth.
  id uuid primary key,
  github_login text not null,
  name text not null,
  created_at timestamptz not null default now()
);
