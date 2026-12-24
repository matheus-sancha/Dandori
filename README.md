# Dandori

Project management for humans and agents. It runs at one web address, and the Claude app can use it through a connector.

What it will do is written down in [the v1 spec](https://github.com/matheus-sancha/Dandori/issues/12).

## Run it on your computer

You need Node.js 22.18 or later, Chrome, a Postgres server, and a Supabase project set up as described below.

```sh
docker run -d --name dandori-postgres -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:17-alpine
docker exec dandori-postgres createdb -U postgres dandori

npm install
cp .env.example .env.local   # then fill it in
npm run db:migrate
npm run dev
```

`npm run check` runs the linter, the type check and the tests. The tests make their own databases on that Postgres server, and need no settings or Supabase project. Two settings change what they use:

- `TEST_DATABASE_URL`: another Postgres server where they can create databases.
- `CHROMIUM_PATH`: another Chromium than the Chrome installed on your computer.

## Settings

| Name | What it is | Where it goes |
|---|---|---|
| `SUPABASE_URL` | The Supabase project's URL | Vercel and `.env.local` |
| `SUPABASE_PUBLISHABLE_KEY` | The project's publishable key (`sb_publishable_…`), which isn't a secret | Vercel and `.env.local` |
| `ALLOWED_GITHUB_ACCOUNTS` | The GitHub usernames that may use Dandori, separated by commas. Nobody else gets in. | Vercel and `.env.local` |
| `DATABASE_URL` | The Postgres database. **Secret.** | Vercel, for Production only, and `.env.local` for a database on your computer |
| `APP_URL` | The app's address. Set it only when the app has its own domain or runs outside Vercel at an address other than `http://localhost:3000`. | Vercel or `.env.local` |
| `TIME_ZONE` | The [time zone](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones) that decides what day it is, for example when a task starts. One for everybody. Leave it out for `America/Sao_Paulo`. | Vercel or `.env.local` |

Vercel applies a changed setting from the next deployment on. To let someone in or keep someone out, change `ALLOWED_GITHUB_ACCOUNTS` and redeploy.

## Set up the hosting

Dandori runs on the free plans of Vercel and Supabase. Below, APP is the app's address, such as `https://dandori.example.com`.

1. **Vercel:** import this repository, which gives you APP. The first deployment fails, because its settings are still missing.
2. **GitHub:** create an [OAuth app](https://github.com/settings/applications/new). Its redirect URI is the callback URL that Supabase shows under Authentication → Sign In / Providers → GitHub.
3. **Supabase, GitHub provider:** turn it on with that app's client ID and secret, and save.
4. **Supabase, URL Configuration:** set the site URL to APP and add `APP/auth/callback` to the redirect URLs.
5. **Supabase, OAuth Server:** turn it on, set the authorization path to `/oauth/consent`, and turn on **Allow Dynamic OAuth Apps**.
6. **Vercel:** add the settings above, then redeploy. `DATABASE_URL` is the **transaction pooler** address that Supabase shows under **Connect**, with the database password filled in. Choose a password with only letters and numbers: a `/`, `#` or `?` in it breaks the address.

Every push to `main` is then deployed. The deployment first applies new database migrations, and stops if one fails, so the version that is online stays online.

To use Dandori from the Claude app, add a custom connector with the address `APP/api/mcp`.
