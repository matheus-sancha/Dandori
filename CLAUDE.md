# Dandori

A Next.js app with an MCP endpoint, on Vercel and Supabase. What to build is in [the v1 spec, issue #12](https://github.com/matheus-sancha/Dandori/issues/12), and its sub-issues are the tickets. Set-up and settings are in `docs/set-up.md`, how apps and agents connect is in `docs/connect.md`, and `README.md` presents the app to people who don't know it.

## Commands

| Command | Does |
|---|---|
| `npm run dev` | Runs the app at http://localhost:3000 |
| `npm run check` | Runs everything a pull request must pass: lint, type check and tests |
| `npx vitest run tests/mcp.test.ts` | Runs one test file |
| `npm run db:migrate` | Applies new migrations to the database in `DATABASE_URL` |

The tests build the app and call it over HTTP or in Chrome, with stand-ins for Supabase's sign-in service, for GitHub and for Resend, and a real Postgres. The rules in `commands.ts` are tested by calling it directly, on the same kind of database, and those in `schedule.ts`, `recurrence.ts`, `flags.ts`, `project-status.ts` and `brief.ts` with none, like those in `work-steps.ts` and what the Gantt works out in `time-line.ts` and `link-path.ts`, the Overview in `strip.ts` and the Grid in `sort-rows.ts`. On a machine without Chrome, set `CHROMIUM_PATH`.

## Where things go

| Folder | Holds |
|---|---|
| `src/app/` | Pages and HTTP routes, kept thin. Screens inside the app frame are in `(app)/`, and so are the search box in its header (`task-search.tsx`) and the route that answers it (`search/`). `use-latest.ts` is how an open screen keeps asking for what changed. `github-links/` is the route that checks a task's GitHub links when it opens, and that it looks at while it stays open, and `work-path/` the one that says how far its work is on GitHub. `api/github/` is where GitHub sends what changed, `api/daily-email/` what Vercel calls once a day, at the time in `vercel.json`, and `api/schedule/` where a program with a schedule key reads what is due. What is a person's own, such as their agents and their schedule key, is in `settings/`, while `agents/` shows what all agents in their projects are working on now, as cards, as an org chart or as an office, and its `work/` and `team/` are the routes that the open screen looks at. There, `workbench.tsx` says when an agent counts as at work and shows that, and `signals.tsx` draws a pulse between agents that are in touch, along the lines that `org-chart.module.css` draws. In its `office/`, `rooms.ts` says which projects are being worked on, by whom and in which room, `people.ts` who looks how, `clothes.ts` which character plays whom and in which colours, `characters.ts` opens the characters, which an artist made and which are in `characters/`, `tools.ts` what they work with, `plan.ts` where everything in the building is, `own-things.ts` makes what is in the office of who looks at it, with its car in `car.ts`, `coffee.ts` lets them drink from their mug, `games.ts` is what those without work play in the lounge, `dogs.ts` has the two dogs that wander around, and `scene.ts` draws it with three.js, which a browser loads only for the office. Every word there is HTML that `picture.tsx` puts in its place over the picture, so that the office can be read without it. The views of a project's tasks share what is beside them in `[projectId]/`: `project-view.ts` reads the data, `use-project-tasks.ts` adds the changes that are still being saved, `held-by.ts` limits them to the tasks of people or agents, `complete.ts` says what a click on the circle of a task does, and `open-task.tsx` shows the open task, which My brief uses too. A project's first page is the Overview, whose parts are in `overview/`. `projects/roadmap/` shows all projects on one time line, which it draws with the Gantt's `time-line-chart.tsx` |
| `src/ui/` | The shared look: `theme.css` holds the colours and sizes, and the components use them |
| `src/model.ts` | The shape of projects, tasks and goals, for the server and the screens. A milestone is a task of duration 0 |
| `src/rights.ts` | What each role may do, for the commands that refuse it and the screens that don't offer it |
| `src/schedule.ts` | The Scheduler: works out the dates of a project's tasks from their links, their sprints and what really happened, and with them the slack and the critical path, with no database. None of it is stored, except in a baseline: the copy of the plan that it is later compared with |
| `src/recurrence.ts` | Works out the dates that a recurring task comes on. `isInPlan` in `src/model.ts` keeps those tasks out of the plan and of everything that is counted |
| `src/project-tasks.ts` | Works out the dates and flags of a project's tasks from all of them together, for the screens and the tools, and lists those that need attention |
| `src/flags.ts` | Works out what about a task needs attention: Blocked, Needs reviewer, Quiet, Late and Unplaced, and a subtask that is due outside its task's dates |
| `src/project-status.ts` | Works out how a project is doing from its plan: its status and why, its progress, its milestones and the progress of each, the next one, its finish and the sentence that compares it with a baseline |
| `src/brief.ts` | Sorts what a person has to do in all their projects into the groups of My brief, each task once and with the reason why. `listWaiting` is what the daily email is about. `needsYou` in `src/server/brief.ts` is the list behind the count in the navigation |
| `src/github-address.ts` | Reads and writes the addresses of issues, pull requests and repos on GitHub |
| `src/subtasks.ts` | Which subtasks are open, which count and which comes next, for the commands and the screens |
| `src/team-words.ts` | Reads the words that a team of agents writes on GitHub: claims, verdicts and which issue a pull request is for |
| `src/work-steps.ts` | Works out the steps of a piece of work, from the first claim to the merge, from what happened to its issue and pull requests on GitHub |
| `src/server/` | Code that runs only on the server. `people.ts` says who is asking, `agents.ts` holds the agents that people own and their tokens, `schedule-key.ts` the key with which a person's program reads what is due, and all that it gets to know, `agent-work.ts` reads what agents are working on now, `team-work.ts` reads from GitHub what a person's own team has claimed there, `work-path.ts` what happened to the work that a task links to, `apps.ts` the names of the apps that act for people, `commands.ts` makes every change to a project, `projects.ts` reads them, `repeats.ts` adds the repeats of recurring tasks that are due, which every read of tasks does first, so that no scheduled job is needed, except `agent-work.ts`, because a new repeat is never On Going or blocked, and `schedule-key.ts`, because its key may change nothing, `activity.ts` reads what happened to tasks, with `activity-words.ts` to say it in words, `tags.ts` reads the tags that all projects share, `github.ts` asks GitHub about an issue, a pull request or a list in a repo and reads the messages that it sends, and `github-links.ts` keeps what it said about a task's links, which is no change of the task, and `daily-email.ts` sends the daily email through `email.ts`, which hands it to Resend, with the words and the look from `write-daily-email.ts` |
| `src/mcp/` | The tools that agents, and apps that act for people, can call, in `tools.ts`, those that set up projects, agents and the plan, which only an app that acts for a person gets, in `setup-tools.ts`, and what they answer, in `reads.ts` |
| `db/migrations/` | Database changes. Read its `README.md` before adding one |

## Rules

- This repository is public. No keys, no tokens, and only made-up people and projects in tests and examples.
- Start every page in `(app)/` with `requirePerson`, because the frame around it doesn't keep anyone out.
- Ask `people.ts` who someone is, also for a token. Never read it from `user_metadata`, which people can edit themselves.
- Change a project or a task only through a command in `commands.ts`, which checks the rules and writes the activity entry. Every read in `projects.ts` and `activity.ts` takes the person and leaves out what they aren't a member of.
- A new field of a task or a subtask also needs its words in `activity-words.ts`, or its changes only say that the task changed. Agents get it too, because the tools take their fields from the schemas in `commands.ts`. Give it a `describe` where its name doesn't say enough.
- Start a command on a project, task or subtask that exists with `enterProject`, `enterTask` or `enterSubtask`, one on a link between tasks with `enterDependency`, one on a goal with `enterGoal`, one on a sprint with `enterSprint`, and one on a baseline with `enterBaseline`. They lock what it changes and check the rights. To move a task to another status, start with `enterMove` instead and let `moveByHand` check the rights, because a reviewer may make moves that their role doesn't allow.
- A successful command answers the id of its activity entry as `entry`. `undoChange` takes that id to undo a change of a task's duration, earliest start or links.
- End a command that can finish or reopen a task, or that adds or removes a link between tasks, with `settleMilestones`, which completes and reopens the milestones that it affects.
- A new table with something of a task or a project also has to be emptied in `deleteTasks` or `deleteProject`, and filled in `tests/deleting.test.ts`.
- Take colours from `theme.css`, and name a new one there with its light and dark value. Only the accent block may hold the accent. An email can't read that file, so `write-daily-email.ts` repeats the ones it uses, and a test compares them.
- Redirect people only to addresses that pass through `safeReturnPath` or come from Supabase. A link that someone added to a task is always `http` or `https`, which `commands.ts` checks.
- When a setting, a command or a set-up step changes, update `docs/set-up.md` or `docs/connect.md` in the same pull request, and `README.md` when it says something that is no longer true.
