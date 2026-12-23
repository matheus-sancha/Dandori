# Dandori

Project management for humans and agents. It runs at one web address, and the Claude app can use it through a connector.

What it will do is written down in [the v1 spec](https://github.com/matheus-sancha/Dandori/issues/12).

## Run it on your computer

You need Node.js 22.18 or later, a Supabase project set up as described below, and Postgres for the tests.

```sh
npm install
cp .env.example .env.local   # then fill it in
npm run dev
```

The tests need a Postgres server where they can create databases:

```sh
docker run -d --name dandori-postgres -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:17-alpine
npm run check
```

They use `postgres://postgres:postgres@localhost:5432/postgres` unless `TEST_DATABASE_URL` names another one.

## Settings

| Name | What it is | Where it goes |
|---|---|---|
| `SUPABASE_URL` | The Supabase project's URL | Vercel and `.env.local` |
| `SUPABASE_PUBLISHABLE_KEY` | The project's publishable key (`sb_publishable_…`), which isn't a secret | Vercel and `.env.local` |
| `APP_URL` | The app's address. Set it only when the app has its own domain or runs outside Vercel at an address other than `http://localhost:3000`. | Vercel or `.env.local` |
| `DATABASE_URL` | The Postgres database for `npm run db:migrate`. **Secret.** | The shell that runs the command |

## Set up the hosting

Dandori runs on the free plans of Vercel and Supabase. Below, APP is the app's address, such as `https://dandori.example.com`.

1. **Vercel:** import this repository and add `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. Every push to `main` is then deployed.
2. **GitHub:** create an [OAuth app](https://github.com/settings/applications/new) with the callback URL that Supabase shows under Authentication → Sign In / Providers → GitHub.
3. **Supabase, GitHub provider:** turn it on with that app's client ID and secret.
4. **Supabase, URL Configuration:** set the site URL to APP and add `APP/auth/callback` to the redirect URLs.
5. **Supabase, OAuth Server:** turn it on, set the authorization path to `/oauth/consent`, and allow dynamic client registration.

To use Dandori from the Claude app, add a custom connector with the address `APP/api/mcp`.
