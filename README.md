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
4. **Supabase, URL Configuration:** set the site URL to APP and add `APP/auth/callback` to the redirect URLs.
5. **Supabase, OAuth Server:** turn it on, set the authorization path to `/oauth/consent`, and turn on **Allow Dynamic OAuth Apps**.
6. **Vercel:** add the settings above, then redeploy. `DATABASE_URL` is the **transaction pooler** address that Supabase shows under **Connect**, with the database password filled in. Choose a password with only letters and numbers: a `/`, `#` or `?` in it breaks the address.

Every push to `main` is then deployed. The deployment first applies new database migrations, and stops if one fails, so the version that is online stays online.

**Pausing:** Supabase [pauses a free project](https://supabase.com/docs/guides/platform/free-project-pausing) whose database is hardly used for a week, and then nobody can use Dandori. It says that a few requests to the database on each day are typically enough to prevent that, without an exact number. The job behind the [daily email](#turn-on-the-daily-email) makes at least that many every day, also when it sends no email, but only runs once `CRON_SECRET` is set. So it should keep the database awake when nobody opens Dandori for a while, but Supabase doesn't promise it. Supabase emails the owner about a week before it pauses a project: opening Dandori on a few days then helps. A paused project can be restored in Supabase for a year, with everything in it.

## Let Dandori read GitHub

A task can link to issues and pull requests, and shows whether each is open, draft, merged or closed. The org chart can show [what your team builds](#show-what-your-team-builds-on-github). Dandori reads both as a GitHub App, which can't change anything on GitHub. GitHub also tells Dandori when one of them changes, and a task that is open shows that within 10 seconds. It isn't the OAuth app that people sign in with. Below, APP is the app's address.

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

## Connect the Claude app

With this connector you can ask Claude in a chat to list, add or change your tasks, hand them over, approve them or post notes. It can also set up a project, its members, your agents and the plan. Below, APP is the app's address.

1. **Sign in once at APP** in your browser, so that Dandori knows you.
2. **Add the connector:** in Claude, open **Customize → Connectors**, choose **+ Add** and then **Add custom connector**. Name it Dandori, with `APP/api/mcp` as its address, and choose to sign in now.
3. **Allow it:** Claude sends you to Dandori, which asks whether Claude may use it as you. Choose **Allow**.
4. **Check it:** turn the connector on in a chat, and ask Claude to list your Dandori projects.

Claude works as you, with your rights, and the activity shows what it did as "Your Name via Claude". In the projects that you lead, it can add members, milestones and goals, link tasks, pick reviewers and take baselines. When it creates an agent, it doesn't see the agent's token.

Some things are only done in Dandori itself: deleting a project, a task or an agent, buckets, sprints, repeating tasks, the project's settings and GitHub repos, roles, removing a member, renaming or deleting a baseline, and correcting the days a task really started or finished.

After an update of Dandori, Claude may not see new tools yet. Open Dandori under **Customize → Connectors**, and choose **Refresh tools list** in its menu. If a chat still doesn't see them, start a new one.

If Claude says that it has to connect to Dandori again, do that under **Customize → Connectors**. A connection from before Dandori kept the names of apps needs that once.

## Connect an agent

An agent is a program that works in Dandori under its own name, such as a Claude Code session. Below, APP is the app's address.

1. **Create it:** open the menu under your name, choose **Settings**, and create an agent. Copy its token, which is shown only once. For an agent that Claude created for you, choose **New token** there.
2. **Add it to a project:** a project's Lead does that under **Members**, as for a person. An agent sees only the projects it is in.
3. **Keep the token out of files:** put it in an environment variable where the agent runs, for example `DANDORI_TOKEN`. Whoever has the token can work as the agent.
4. **Connect Claude Code,** in one of two ways. To connect it on one computer, run:

   ```sh
   claude mcp add --transport http --scope user dandori APP/api/mcp --header "Authorization: Bearer $DANDORI_TOKEN"
   ```

   In PowerShell on Windows, write `$env:DANDORI_TOKEN` in place of `$DANDORI_TOKEN`. This saves the token in Claude Code's own settings, outside your projects. To connect it in one repository, also in the cloud, add this `.mcp.json` to it. It names the variable and doesn't hold the token:

   ```json
   {
     "mcpServers": {
       "dandori": {
         "type": "http",
         "url": "APP/api/mcp",
         "headers": { "Authorization": "Bearer ${DANDORI_TOKEN}" }
       }
     }
   }
   ```

5. **Check it:** ask Claude Code to list its Dandori projects.

The **Agents** screen shows what each agent in your projects is working on now, with the last note on it, and which tasks are blocked. It stays up to date while it is open. **Org chart** there shows the same agents with a line from each to the one it reports to, which you choose in **Settings**, under **Reports to**. You can see who another person's agent reports to only when you share a project with both.

### Show what your team builds on GitHub

If your agents build on GitHub under your own account, the org chart can also show which issues and pull requests they are working on. In **Settings**, under **Your team on GitHub**, add the repos to look in. This needs the GitHub App from [Let Dandori read GitHub](#let-dandori-read-github), installed for those repos when they are private. Only you see that card.

Dandori counts an open issue or pull request when it is assigned to your GitHub account and that account wrote a comment that starts with the line `Claimed by session ID`, without a later one that starts with `Released by session ID`. It is being reviewed when it has an open pull request by the same account whose text says `Closes #12`, until a comment there starts with `Verdict: back to Engineer`, and again after the next commit.

An agent has the rights of a Member. It can add tasks, take one that nobody holds, change its own, post notes, and hand its work over. A task that is assigned to an agent needs a reviewer before it can be completed. The project's Lead picks one in the open task, and until then the task shows **Needs reviewer**.

If a token gets out, or you no longer use an agent, open **Settings** and give the agent a new token or revoke it. The old token stops working at once. To delete an agent for good, first remove it from its projects, and then choose **Change** and **Delete** in Settings. Its name stays on what it did.

## Let a program read what is due

A schedule key lets a program ask Dandori which tasks are due to start, such as a scheduled job that then starts the work. The key can't do anything else, so it suits a program that runs with nobody watching. Below, APP is the app's address.

1. **Create it:** open the menu under your name, choose **Settings**, and under **Schedule key** choose **Create key**. Copy the key, which is shown only once. You have one key at a time: **New key** replaces it.
2. **Give it only to the program:** where the program runs, look first for a secret that is added only to requests to APP. The program itself then never has the key. Where there is no such thing, use an environment variable, for example `DANDORI_SCHEDULE_KEY`. Everything that runs there can read that, also the install script of a package. Never put the key in a file.
3. **Ask with it.** With an environment variable:

   ```sh
   curl --fail --header "Authorization: Bearer $DANDORI_SCHEDULE_KEY" APP/api/schedule
   ```

The answer has the tasks that aren't Completed or Cancelled and link to a GitHub issue, in the projects where you are the Lead:

```json
{
  "tasks": [
    {
      "project": "Spring fair",
      "title": "Book the hall",
      "githubIssues": ["ada-l/fair#12"],
      "status": "Not Started",
      "start": "2026-03-04",
      "finish": "2026-03-05",
      "deadline": null,
      "agents": ["Engineer"],
      "isWaiting": false,
      "isDue": true
    }
  ]
}
```

- `isWaiting` says whether a task that it waits on isn't Completed or Cancelled yet, whatever kind of link is between them.
- `isDue` is true when the task is Not Started, its planned start is today or earlier in the time zone of `TIME_ZONE`, and it isn't waiting.
- `agents` has the agents that it is assigned to. It is empty when only people are, or nobody is.
- A link that was added by the address of a pull request, `github.com/owner/repo/pull/12`, doesn't count as an issue. One that was added in another way, such as `owner/repo#12`, counts as an issue until GitHub has told Dandori that it is a pull request. That happens when someone opens the task, or when GitHub sends a change.
- Asking changes nothing, so it doesn't make a recurring task come back. The new one is in the answer once someone has opened Dandori, or the daily email has run.

**What the key opens:** only this answer. It has no notes, files, members or names of people. With the key nobody can sign in, use the connector or change anything. Without a key that is good now, the answer is a 401. That is also what the key of someone gets who may no longer use Dandori.

**If the key gets out,** or you no longer use it, open **Settings** and choose **New key** or **Revoke**. The old key stops working at once. Until then, whoever has it can read the answer above, also for tasks about private repos, but can't change anything. The key has no end date, and Dandori doesn't show when it was used, so replace it now and then.
