-- Where the daily email goes, which GitHub tells when someone signs in, and the last day that they got one.
alter table dandori.people
  add column email text,
  add column emailed_on date,
  add check (kind = 'person' or email is null);

-- Who signed in before. Only a database of Supabase has the accounts to read this from.
do $$
begin
  if to_regclass('auth.identities') is not null then
    update dandori.people set email = nullif(identities.identity_data ->> 'email', '')
    from auth.identities where identities.user_id = people.id and identities.provider = 'github';
  end if;
end
$$;
