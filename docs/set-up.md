# Set up Dandori

How to run Dandori on your computer, and how to host your own. What it does is in the [README](../README.md). How the Claude app, agents and other programs use it is in [Connect to Dandori](connect.md).

- [Run it on your computer](#run-it-on-your-computer)
- [Settings](#settings)
- [Set up the hosting](#set-up-the-hosting)
- [Let Dandori read GitHub](#let-dandori-read-github)
- [Turn on the daily email](#turn-on-the-daily-email)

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
| `GITHUB_APP_CLIENT_ID` | The client ID of the Dandori GitHub App, which reads the issues and pull requests that tasks link to or your team builds. Leave both out to read only public repos, a few times an hour. | Vercel and `.env.local` |
| `GITHUB_APP_PRIVATE_KEY` | That app's private key: everything in the `.pem` file, with its first and last line. In `.env.local`, put it between double quotes. **Secret.** | Vercel, for Production only, and `.env.local` |
| `GITHUB_WEBHOOK_SECRET` | What GitHub signs its messages with, so that nobody else can send them. Leave it out to see changes on GitHub only when a task is opened. **Secret.** | Vercel, for Production only |
| `RESEND_API_KEY` | The key that the daily email is sent with. See [Turn on the daily email](#turn-on-the-daily-email). **Secret.** | Vercel, for Production only |
| `CRON_SECRET` | What Vercel starts the daily email with, so that nobody else can. Leave it out to send none. Only letters and numbers. **Secret.** | Vercel, for Production only |
| `EMAIL_FROM` | Who the daily email is from, such as `Dandori <hello@example.com>`, on a domain that Resend has verified. Leave it out to use the address that Resend lends, which only reaches the owner of the Resend account. | Vercel, for Production only |
| `APP_URL` | The app's address. Set it only when the app has its own domain or runs outside Vercel at an address other than `http://localhost:3000`. | Vercel or `.env.local` |
| `TIME_ZONE` | The [time zone](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones) that decides what day it is, for example when a task starts. One for everybody. Leave it out for `America/Sao_Paulo`. | Vercel or `.env.local` |

Vercel applies a changed setting from the next deployment on. To let someone in or keep someone out, change `ALLOWED_GITHUB_ACCOUNTS` and redeploy.

## Set up the hosting

Dandori runs on the free plans of Vercel and Supabase. Below, APP is the app's address, such as `https://dandori.example.com`.

1. **Vercel:** import this repository, which gives you APP. The first deployment fails, because its settings are still missing.
2. **GitHub:** create an [OAuth app](https://github.com/settings/applications/new). Its redirect URI is the callback URL that Supabase shows under Authentication → Sign In / Providers → GitHub.
3. **Supabase, GitHub provider:** turn it on with that app's client ID and secret, and save.
4. **Supabase, URL Configuration:** set the site URL to APP and add `APP/auth/callback` to the redirect URLs. To sign in on your computer with the same Supabase project, add `http://localhost:3000/auth/callback` too.
5. **Supabase, OAuth Server:** turn it on, set the authorization path to `/oauth/consent`, and turn on **Allow Dynamic OAuth Apps**.
6. **Vercel:** add the settings above, then redeploy. `DATABASE_URL` is the **transaction pooler** address that Supabase shows under **Connect**, with the database password filled in. Choose a password with only letters and numbers: a `/`, `#` or `?` in it breaks the address.

Every push to `main` is then deployed. The deployment first applies new database migrations, and stops if one fails, so the version that is online stays online.

**Pausing:** Supabase [pauses a free project](https://supabase.com/docs/guides/platform/free-project-pausing) whose database is hardly used for a week, and then nobody can use Dandori. It says that a few requests to the database on each day are typically enough to prevent that, without an exact number. The job behind the [daily email](#turn-on-the-daily-email) makes at least that many every day, also when it sends no email, but only runs once `CRON_SECRET` is set. So it should keep the database awake when nobody opens Dandori for a while, but Supabase doesn't promise it. Supabase emails the owner about a week before it pauses a project: opening Dandori on a few days then helps. A paused project can be restored in Supabase for a year, with everything in it.

## Let Dandori read GitHub

A task can link to issues and pull requests, and shows whether each is open, draft, merged or closed. The office on the Agents screen can show [what your team builds](connect.md#show-what-your-team-builds-on-github), and a task how far that work is. Dandori reads all of this as a GitHub App, which can't change anything on GitHub. GitHub also tells Dandori when one of them changes, and a task that is open shows that within 10 seconds. It isn't the OAuth app that people sign in with. Below, APP is the app's address.

1. **Create the app:** fill in APP in both places of this address and open it: `https://github.com/settings/apps/new?url=APP&public=false&webhook_active=true&webhook_url=APP/api/github&events[]=issues&events[]=pull_request&issues=read&pull_requests=read`. Give the app a name that nobody else on GitHub has. As **Webhook secret**, fill in a long random text, such as what `openssl rand -hex 32` prints, and keep it for step 3. Check that the repository permissions are **Issues: Read-only** and **Pull requests: Read-only** and that it is subscribed to **Issues** and **Pull request**, and create it.
2. **Get its settings:** copy the client ID from the app's page, and generate a private key there, which downloads a `.pem` file. The `SHA256:…` that GitHub then shows beside it is only the key's fingerprint, and you need it nowhere.
3. **Vercel:** add both as `GITHUB_APP_CLIENT_ID` and `GITHUB_APP_PRIVATE_KEY`, and the webhook secret as `GITHUB_WEBHOOK_SECRET`: the same text as on GitHub, and another one than `CRON_SECRET`. Redeploy, and delete the file.
4. **Install it:** on the app's page, choose **Install App** and pick the repos that Dandori may read.

What GitHub sent and what Dandori answered is on the app's page under **Advanced**, where a message can also be sent again.

Everyone in a project sees the titles of the issues and pull requests that its tasks link to, and anyone who may use Dandori can link to any repo where the app is installed. So install it only for repos whose titles all of them may see.

## Turn on the daily email

Once a day, Dandori emails everyone for whom something waits: a review, a blocked task that they hold or lead, or an agent's task that needs a reviewer in a project they lead. Someone for whom nothing waits gets no email. It goes to the main address of their GitHub account, as it was when they last signed in.

1. **Resend:** create a free account at [resend.com](https://resend.com/signup), with the main address of your GitHub account. Create an [API key](https://resend.com/api-keys) that has only **Sending access**.
2. **Vercel:** add the key as `RESEND_API_KEY`, and a long random text as `CRON_SECRET`, such as what `openssl rand -hex 32` prints. Redeploy.
3. **Try it:** in the Vercel project, open **Observability → Schedules**, choose **daily-email** and then **Run Schedule**. A second run on the same day sends nothing.
4. **To reach others too:** verify a domain of your own in Resend, and set `EMAIL_FROM` to an address on it. Until then, Resend only delivers to the address of its own account.

The email goes out within 15 minutes after the time in `vercel.json`, in the time zone that is there too. It is meant to be the same one as in `TIME_ZONE`. When an email fails, the reason is in the logs of that run.
