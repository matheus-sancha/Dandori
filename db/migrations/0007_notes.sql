-- What a member wrote, for an entry that is a note. A Blocked one says that the task is stuck.
alter table dandori.activity_entries add column note text;
alter table dandori.activity_entries add column is_blocked boolean not null default false check (note is not null or not is_blocked);

-- After how many days without an entry a running task shows Quiet.
alter table dandori.projects add column quiet_days integer not null default 3 check (quiet_days >= 1);
