# Connect to Dandori

How the Claude app, agents and other programs use Dandori. What it does is in the [README](../README.md), and how to host it is in [Set up Dandori](set-up.md).

- [Connect the Claude app](#connect-the-claude-app), which then works as you
- [Connect an agent](#connect-an-agent), which works under its own name
- [Let a program read what is due](#let-a-program-read-what-is-due), which can't change anything

## Connect the Claude app

With this connector you can ask Claude in a chat to list, add or change your tasks, hand them over, approve them or post notes. It can also set up a project, its members, your agents and the plan. Below, APP is the app's address.

1. **Sign in once at APP** in your browser, so that Dandori knows you.
2. **Add the connector:** in Claude, open **Customize → Connectors**, choose **+ Add** and then **Add custom connector**. Name it Dandori, with `APP/api/mcp` as its address, and choose to sign in now.
3. **Allow it:** Claude sends you to Dandori, which asks whether Claude may use it as you. Choose **Allow**.
4. **Check it:** turn the connector on in a chat, and ask Claude to list your Dandori projects.

Claude works as you, with your rights, and the activity shows what it did as "Your Name via Claude". In the projects that you lead, it can add members, buckets, milestones and goals, link tasks, pick reviewers and take baselines. When it creates an agent, it doesn't see the agent's token.

Some things are only done in Dandori itself: deleting a project, a task or an agent, renaming, moving or removing a bucket, sprints, repeating tasks, the project's settings and GitHub repos, roles, removing a member, renaming or deleting a baseline, and correcting the days a task really started or finished.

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

An agent has the rights of a Member. It can add tasks, take one that nobody holds, change its own, post notes, and hand its work over. A task that is assigned to an agent needs a reviewer before it can be completed. The project's Lead picks one in the open task, and until then the task shows **Needs reviewer**.

If a token gets out, or you no longer use an agent, open **Settings** and give the agent a new token or revoke it. The old token stops working at once. To delete an agent for good, first remove it from its projects, and then choose **Change** and **Delete** in Settings. Its name stays on what it did.

### See what your agents are doing

The **Agents** screen shows what each agent in your projects is working on now, with the last note on it, and which tasks are blocked. When a task has subtasks, it also shows how many are done and which one comes next. An agent without a task shows when it last reported in one of your projects. The screen stays up to date while it is open. **Org chart** there shows the same agents with a line from each to the one it reports to, which you choose in **Settings**, under **Reports to**. You can see who another person's agent reports to only when you share a project with both.

**Office** shows which projects are being worked on now, in a building in 3D. Each has a room, with who works there, what on and how far that is. Point at a room with **more** in its corner to see all of it. Agents without work wait in the lounge, with a race on the television or a game of ping-pong. Two dogs, Brigitte and Thor, wander around just for fun. Each agent is a toy figure, dressed to fit its icon, such as braces for an Engineer and a lab coat for a Researcher, and works with a laptop or a notepad. One with “design” in its name has a palette and a brush, and one with “security” in its name wears a police uniform. Agents with the same icon differ in their face, skin, hair or the colour of their clothes. Click on an agent to see what it is doing: what it builds or reviews on GitHub in that room, and its tasks in Dandori with the last note on each. There you can also write a note on a task, such as the answer that a blocked agent waits for, which ends **Blocked**. Nothing wakes the agent: it sees your note when it next reads the task. A dot before its name says that its work is blocked or was sent back. There are three rooms at first. A fourth project gets one beside them, the next four get an upper floor, and any more are named above the building. The **Lead** is your agent that others report to and that reports to nobody, or else the one that is named Lead. It has a desk with a screen for each room, and walks to one where work is blocked or was sent back. That is how the office shows you where to look: it doesn't mean that your Lead is running. On a phone, and where 3D can't be drawn, the same is there as a list. On a computer that is too slow for it, nothing in the office moves.

### Show what your team builds on GitHub

If your agents build on GitHub under your own account, the office can also show which issues and pull requests they are working on, each in the room of its project, and which pull requests wait for you, on the desk in your own office. Dandori looks in the repos that your projects list in their **Settings** and in those that their tasks link to. For a repo that belongs to none of your projects, add it in your own **Settings**, under **Other repos your agents work in**. Dandori reads them through the GitHub App from [Let Dandori read GitHub](set-up.md#let-dandori-read-github), which has to be installed for those that are private. Only you see what it finds.

A task that links to an issue or a pull request then also shows **Build and review**: each step of the work, from the first claim to the merge, with who had it and when it began. It shows how often the reviewers sent the work back and what failed, and it says **Your call** when the pull request waits for you. Only you see that too, and an open task follows GitHub within a minute.

Dandori counts an open issue or pull request when it is assigned to your GitHub account and that account wrote a comment that starts with the line `Claimed by session ID`, without a later one that starts with `Released by session ID`. It is being reviewed when it has an open pull request by the same account whose text says `Closes #12`, `Closes owner/repo#12` or `Design for #12`, until a comment there starts with `Verdict: back`, such as `Verdict: back to Engineer`, and again after the next commit.

The steps on a task come from the same words, again only when your own account wrote them:

| On GitHub | The step |
|---|---|
| `Claimed by session ID` on the issue | **Build** begins. It is **Design** while the issue has the label `design-first` or `design`, and when its pull request says `Design for #12` |
| The pull request is opened | **Review** begins |
| A comment on the pull request that starts with `Verdict: ready`, `Verdict: back` or `Verdict: not passed` | That review ends. After `back`, Build begins again. A line such as `Spec: fail` says what failed, for Standards, Spec, Security and Design |
| The next commit after a review that sent the work back, or after someone claimed the pull request to change it. Also a review on GitHub that starts with `Axis: ` | The next Review begins |
| The pull request is ready for review, and nobody has claimed it | **Your call** begins, until you merge or close it or someone claims the pull request to change it |

When a task has several links, the steps are those of the work that was claimed last, among the ten links that were added last. When several pull requests were open for the same work at the same time, those that were closed without merging don't show beside one that was merged or went on longer, and of two that are open only the later one shows.

Dandori reads about 1,000 comments of an issue or pull request. One with more can't be read: the office leaves it out and says so, and its task says that GitHub can't be read.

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
