-- When its owner deleted an agent. It stays here, without a token, because its name is still on what it did.
alter table dandori.people
  add column deleted_at timestamptz,
  add check (deleted_at is null or (kind = 'agent' and token_hash is null));
