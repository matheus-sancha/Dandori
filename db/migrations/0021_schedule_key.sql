-- The SHA-256 of the key with which a person's program reads what is due to start. It is empty without one, or once it is revoked.
alter table dandori.people
  add column schedule_key_hash text unique,
  add check (kind = 'person' or schedule_key_hash is null);

-- Whether a link is a pull request, by its address or by what GitHub said, or empty while neither tells. Only a pull request can be a draft or merged.
alter table dandori.github_links add column is_pull_request boolean;
update dandori.github_links set is_pull_request = true where state in ('draft', 'merged');
