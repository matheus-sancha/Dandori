One SQL file per change, named `0001_what_it_does.sql` and applied in name order by `npm run db:migrate`.

- Create tables in the `dandori` schema, never in `public`, which Supabase can publish through its Data API.
- Never edit a file that is already on `main`. Add another one.
