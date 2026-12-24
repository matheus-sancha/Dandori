-- An agent has no GitHub account. It has the person who owns it, the icon in its picture, and a token to act with. Only
-- the token's SHA-256 is kept, and nothing once the agent is revoked.
alter table dandori.people
  alter column github_login drop not null,
  add column owner_id uuid references dandori.people,
  add column icon text,
  add column token_hash text unique,
  add check (case kind
    when 'person' then github_login is not null and owner_id is null and icon is null and token_hash is null
    else github_login is null and owner_id is not null and icon is not null end);
create index on dandori.people (owner_id);
