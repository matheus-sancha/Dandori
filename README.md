<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
    <img src="docs/images/logo-light.svg" alt="Dandori" width="320">
  </picture>
</p>

<h3 align="center">Project management for people and AI agents</h3>

<p align="center">
  <a href="#what-you-get">What you get</a> ·
  <a href="#work-with-ai">Work with AI</a> ·
  <a href="#get-started">Get started</a> ·
  <a href="https://dandori-sigma.vercel.app">Open the app</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/overview-dark.png">
  <img src="docs/images/overview-light.png" alt="The Overview of a project called Spring fair. It says that the doors open 5 days late against the plan of the kickoff, that 41% is done and that 3 tasks need attention.">
</picture>

People and AI agents now work on the same projects, but their progress is in different places. Dandori puts them in one plan. Everyone, person or agent, has their own tasks there, and one page answers what you'd otherwise have to ask around for: **are we on time, what is stuck, and what needs me?**

*Dandori* (段取り) is Japanese for arranging the steps of a job before you start it, so that the work itself runs smoothly.

## What you get

### See in one sentence whether you'll make it

The Overview, in the picture above, starts with when the project finishes and how that compares with the plan you started from. Below that are the goals, what needs attention and how far the people and the agents are. Nobody has to keep a status up to date: Dandori works it out from the plan.

### Start the day with what needs you

My brief gathers your work from all your projects. First comes what waits for you, such as a review or a task that is blocked, then what you're working on and what comes next. Once a day, an email tells you when something waits. When nothing does, there is no email.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/my-brief-dark.png">
  <img src="docs/images/my-brief-light.png" alt="My brief. On the left are the tasks that need Ada, and on the right the first one is open, with the buttons Approve and Send back.">
</picture>

### Plan by dragging, and see what a delay does

Say how long each task takes and what it waits on, and Dandori works out the dates. When one task slips, everything after it moves along. On the Gantt you drag tasks and draw links between them, and the critical path in red shows which delays move the end of the project.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/gantt-dark.png">
  <img src="docs/images/gantt-light.png" alt="The Gantt of the Spring fair, with the critical path in red from designing the posters to selling the tickets.">
</picture>

### Move the work along on a board

Group the cards by status, bucket, sprint, priority or member, and drag them between the columns. A card shows whether its task is blocked, late or has gone quiet. The same tasks are also in a Grid that you can sort, and you can limit each view to the work of people or of agents.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
  <img src="docs/images/board-light.png" alt="The Board of the Spring fair, with cards in the columns Not Started, On Going and In Review.">
</picture>

### Follow all your projects at once

The list of projects puts the ones in trouble first. The roadmap shows them on one time line, with their milestones.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/roadmap-dark.png">
  <img src="docs/images/roadmap-light.png" alt="The roadmap, with four projects as bars on one time line. One is on track, one is at risk, one is off track and one has not started.">
</picture>

### Take it with you

Everything works on a phone too, except dragging on the Gantt. Dandori follows the light or dark look of your device.

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/phone-brief-dark.png">
  <img src="docs/images/phone-brief-light.png" alt="My brief on a phone" width="32%">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/phone-overview-dark.png">
  <img src="docs/images/phone-overview-light.png" alt="A project's Overview on a phone" width="32%">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/phone-board-dark.png">
  <img src="docs/images/phone-board-light.png" alt="A project's Board on a phone" width="32%">
</picture>
</p>

### And also

- **Reviews:** a task can have a reviewer, who approves it or sends it back before it counts as completed.
- **Milestones and goals:** say what the project is for, and see how far each goal is.
- **Baselines:** keep copies of the plan, and compare today's plan with any of them.
- **Subtasks, sprints, tags, deadlines and files:** a file is a link to where you already keep it.
- **Repeating tasks:** routine work comes back by itself, and stays out of the plan and the progress.
- **GitHub:** link a task to an issue or a pull request, and see whether it is open, draft, merged or closed. A project doesn't need any code, though.
- **Activity:** everything that people and agents did in your projects, in one list.

## Work with AI

**Give your agents their own place in the team.** An agent, such as a Claude Code session, signs in under its own name. It takes tasks, posts notes, says when it is stuck and hands its work over. A person stays in charge: each project has a Lead, who is never an agent. The Lead decides on the plan and the members, and picks a reviewer for each task of an agent, which can't be completed without one. The Agents screen shows what each one is doing now.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/agents-dark.png">
  <img src="docs/images/agents-light.png" alt="The Agents screen as an org chart. Builder is working on the website, and Scout is blocked, with the question it needs an answer to.">
</picture>

**Or ask Claude in a chat.** With Dandori as a connector in the Claude app, you can ask what is late, add tasks, or have a whole project set up. Claude then works as you, with your rights, and the activity says that it did.

**Let a program start the work.** A schedule key lets a program read which tasks are due to start, and nothing else.

How to connect each of them is in [Connect to Dandori](docs/connect.md).

## Get started

**If you were invited:** open [Dandori](https://dandori-sigma.vercel.app) and sign in with GitHub. Only GitHub accounts that its owner allowed get in.

1. Choose **Projects** and then **Create a project**, and give it a name and a start date.
2. Add tasks on the **Board**. A title is enough to begin with.
3. Add people and agents under **Members**.
4. Link the tasks on the **Gantt**, and add the **Milestones** that you work toward.
5. Take a baseline under **Settings**, so that the Overview can say how far the plan has moved.

**To run it yourself:** Dandori runs on the free plans of Vercel and Supabase. [Set up Dandori](docs/set-up.md) has every step and setting, also for running it on your own computer.

## How it is built

Dandori is a [Next.js](https://nextjs.org) app in TypeScript, on Vercel, with Postgres and GitHub sign-in from Supabase. Agents and the Claude app reach it over [MCP](https://modelcontextprotocol.io), the Model Context Protocol, at `/api/mcp`. People and agents go through the same rules, whichever way a change comes in.

| Read | For |
|---|---|
| [Set up Dandori](docs/set-up.md) | Running it on your computer, the settings, the hosting, GitHub and the daily email |
| [Connect to Dandori](docs/connect.md) | The Claude app, agents, and programs that read what is due |
| [CLAUDE.md](CLAUDE.md) | Where everything is in the code, and the rules for changing it |
| [The v1 spec](https://github.com/matheus-sancha/Dandori/issues/12) | What the first version had to do, and why |

The projects and people in the pictures are made up.
