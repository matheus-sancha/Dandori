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
| `GITHUB_APP_CLIENT_ID` | The client ID of the Dandori GitHub App, which reads issues and pull requests that tasks link to. Leave both out to read only public repos, a few times an hour. | Vercel and `.env.local` |
| `GITHUB_APP_PRIVATE_KEY` | That app's private key: everything in the `.pem` file, with its first and last line. In `.env.local`, put it between double quotes. **Secret.** | Vercel, for Production only, and `.env.local` |
| `GITHUB_WEBHOOK_SECRET` | What GitHub signs its messages with, so that nobody else can send them. Leave it out to see changes on GitHub only when a task is opened. **Secret.** | Vercel, for Production only |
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

## Let Dandori read GitHub

A task can link to issues and pull requests, and shows whether each is open, draft, merged or closed. Dandori reads that as a GitHub App, which can't change anything on GitHub. GitHub also tells Dandori when one of them changes, and a task that is open shows that within 10 seconds. It isn't the OAuth app that people sign in with. Below, APP is the app's address.

1. **Create the app:** fill in APP in both places of this address and open it: `https://github.com/settings/apps/new?url=APP&public=false&webhook_active=true&webhook_url=APP/api/github&events[]=issues&events[]=pull_request&issues=read&pull_requests=read`. Give the app a name that nobody else on GitHub has. As **Webhook secret**, fill in a long random text, such as what `openssl rand -hex 32` prints, and keep it for step 3. Check that the repository permissions are **Issues: Read-only** and **Pull requests: Read-only** and that it is subscribed to **Issues** and **Pull request**, and create it.
2. **Get its settings:** copy the client ID from the app's page, and generate a private key there, which downloads a `.pem` file.
3. **Vercel:** add both as `GITHUB_APP_CLIENT_ID` and `GITHUB_APP_PRIVATE_KEY`, and the webhook secret as `GITHUB_WEBHOOK_SECRET`. Redeploy, and delete the file.
4. **Install it:** on the app's page, choose **Install App** and pick the repos that Dandori may read.

What GitHub sent and what Dandori answered is on the app's page under **Advanced**, where a message can also be sent again.

Everyone in a project sees the titles of the issues and pull requests that its tasks link to, and anyone who may use Dandori can link to any repo where the app is installed. So install it only for repos whose titles all of them may see.

## Connect the Claude app

With this connector you can ask Claude in a chat to list, add or change your tasks, hand them over, approve them or post notes. Below, APP is the app's address.

1. **Sign in once at APP** in your browser, so that Dandori knows you.
2. **Add the connector:** in Claude, open **Customize → Connectors**, choose **+ Add** and then **Add custom connector**. Name it Dandori, with `APP/api/mcp` as its address, and choose to sign in now.
3. **Allow it:** Claude sends you to Dandori, which asks whether Claude may use it as you. Choose **Allow**.
4. **Check it:** turn the connector on in a chat, and ask Claude to list your Dandori projects.

Claude works as you, with your rights, and the activity shows what it did as "Your Name via Claude". It can't change links, sprints, milestones or baselines, nor make a task repeat.

If Claude says that it has to connect to Dandori again, do that under **Customize → Connectors**. A connection from before Dandori kept the names of apps needs that once.

## Connect an agent

An agent is a program that works in Dandori under its own name, such as a Claude Code session. Below, APP is the app's address.

1. **Create it:** open the menu under your name, choose **Settings**, and create an agent. Copy its token, which is shown only once.
2. **Add it to a project:** a project's Lead does that under **Members**, as for a person. An agent sees only the projects it is in.
3. **Keep the token out of files:** put it in an environment variable where the agent runs, for example `DANDORI_TOKEN`. Whoever has the token can work as the agent.
4. **Connect Claude Code,** in one of two ways. To connect it on one computer, run:

   ```sh
   claude mcp add --transport http --scope user dandori APP/api/mcp --header "Authorization: Bearer $DANDORI_TOKEN"
   ```

   This saves the token in Claude Code's own settings, outside your projects. To connect it in one repository, also in the cloud, add this `.mcp.json` to it. It names the variable and doesn't hold the token:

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

An agent has the rights of a Member. It can add tasks, take one that nobody holds, change its own, post notes, and hand its work over. A task that is assigned to an agent needs a reviewer before it can be completed. The project's Lead picks one in the open task, and until then the task shows **Needs reviewer**.

If a token gets out, or you no longer use an agent, open **Settings** and give the agent a new token or revoke it. The old token stops working at once.
