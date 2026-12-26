-- When the issue or pull request last changed, by GitHub's clock. What GitHub said earlier can arrive later.
alter table dandori.github_links add column changed_at timestamptz;

-- GitHub's messages name an item, and any number of tasks can link to it.
create index github_links_by_item on dandori.github_links (lower(repo), number);
