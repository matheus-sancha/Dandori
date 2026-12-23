One SQL file per change, named `0001_what_it_does.sql` and applied in name order by `npm run db:migrate`.

- Create tables in the `dandori` schema, never in `public`, which Supabase can publish through its Data API.
- Never edit a file that is already on `main`. Add another one.
- A deployment applies migrations while the previous version is still online, so that version must keep working with the new tables. To drop or rename something, first deploy code that no longer uses it.
