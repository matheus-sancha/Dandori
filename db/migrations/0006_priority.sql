-- The previous version adds tasks without one, so it has a default.
alter table dandori.tasks add column priority text not null default 'Medium'
  check (priority in ('Urgent', 'Important', 'Medium', 'Low'));
