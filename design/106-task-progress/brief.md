# How far a task is

The design for [#106](https://github.com/matheus-sancha/Dandori/issues/106). `mock.html` opens in any browser without a network: pick a screen at the bottom right, and switch between light and dark. The people, agents, tasks and repos in it are made up.

Colours, sizes and type come from `src/ui/theme.css`, where nothing new is needed. `src/ui/icons.tsx` needs one new icon, `SentBackIcon`: "Arrow Circle Left", 20 px, filled, from the same Fluent set. Its path is in the mock.

## The open task: the strip

| Picture | State |
|---|---|
| `task.png`, `task-dark.png`, `phone-task.png` | Three rounds of review, and now the viewer's call |
| `task-not-passed.png`, `phone-task-dark.png` | The same, but the review ended without passing |
| `task-design.png` | Designed first, then built, and now in review |
| `task-building.png` | Only claimed so far |
| `task-merged.png` | Merged: no step is the current one |
| `task-loading.png` | GitHub hasn't answered yet |
| `task-trouble.png` | GitHub can't be read, and gave no answer before |
| `task-behind.png` | GitHub stopped answering while the task was open |
| `task-missing.png` | The repo can't be found |
| `task-none.png` | Nothing claimed: no strip and no space for it |
| `steps.png` | Every step there is, one by one |

### Where it stands

- A `TaskSection` titled **Build and review**, on the Details side, right under the box with Approve and Send back, so that those buttons never move when GitHub answers. When that box isn't there, it is the first thing after the flags.
- It is the same in the window over a view and in the place beside My brief.
- At the right of the title stands the item that the steps are about, such as `ada-l/website#42`, in `--text-soft`, 12 px. With several links it shows which one was claimed last. It is no link: the GitHub section below has that.

### A step

The steps are a list from the top down, one line each, in a box with `--line` and `--corner`. The issue draws them side by side with arrows; this is the same order, but seven steps with their role, result and time don't fit side by side.

A line has, from the left: an icon, the name of the step (weight 600) with its role in `--text-soft`, what came of it, and when it began in `--text-soft`, 12 px. The four are columns, so that they line up from step to step. A line is at least 28 px high. A line of 1 px in `--text-soft` runs from icon to icon.

| Step | Who |
|---|---|
| Design | Designer |
| Build | Engineer |
| Review | Reviewers |
| Your call | You |

| What came of it | It says | Icon | Colour |
|---|---|---|---|
| Design or Build is over | Done | `CheckmarkIcon` | Icon `--success`, words `--text-soft` |
| The review passed | Passed | `CheckmarkIcon` | The same |
| The reviewers sent it back | Sent back: Spec and Security | `SentBackIcon` | Icon and words `--warning` |
| The review ended without passing | Not passed: Standards | `WarningIcon` | Icon and words `--warning` |
| The viewer merged it | Merged | `CheckmarkIcon` | As Done |
| The viewer asked for changes | You sent it back | `SentBackIcon` | `--warning` |
| The pull request was closed | Closed without merging | `CancelIcon` | `--text-soft` |
| The issue was closed without a pull request | Closed | `CancelIcon` | `--text-soft` |
| It is the current step | **Now** | `HalfCircleIcon` | All of it `--text`, on `--accent-soft` |

- **The current step** is always the last one. It is 36 px high, with 4 px above it. After **Now** it can say more, after a dot:
  - `the review didn’t pass`, with `WarningIcon`, 16 px, on Your call, when the last verdict is `Verdict: not passed` or one that sent it back. A later verdict takes the place of an earlier one, so this goes when the review passes after all.
  - `passed, not handed over yet` on Review: it passed, but it isn't Your call yet, because the pull request is still a draft or someone still has it claimed. It is `not passed, not handed over yet` when it ended that way.
  - `nobody has it` on Design or Build: the claim was released before there was a pull request that is ready.
  - `not started yet` on Build: the design is merged, and nobody has claimed the build.
- **When it began** is `Started 3 hours ago`, with `describeAge` in lower case after the first word, as on the Team card. Your call says `Ready 40 minutes ago`, and so does a Build that isn't started yet.
- **Which reviews failed** come in the order of the verdict, joined as `Intl.ListFormat("en-GB")` does: "Standards, Spec and Security". Read them wherever the verdict says one of the four names, Standards, Spec, Security or Design, followed by `: fail` or `: [fail`, because verdicts put them on lines, in lists and in sentences. When none can be read, it says only "Sent back" or "Not passed". No other word of a verdict is shown.

### What the controls do

Your call is the only one. Its name is a link to its pull request, underlined, that opens in a new tab. The whole line can be clicked: under the pointer it gets `--surface-hover`, or an inner edge of 1 px in `--accent` when it is the current step. Nothing here changes the task.

### Which steps there are

For the issue that was claimed last, with its pull requests. All of it counts only when the viewer's own GitHub account wrote it, and only in the repos they chose in Settings. Whoever isn't a member of the task's project gets nothing for its id, and GitHub isn't asked, as in `readGitHubLinks`.

| Step | Begins | Ends |
|---|---|---|
| Design, Build | With the claim of the issue. After a review that sent it back, with that verdict. After Your call, with the claim of the pull request | When its Review or Your call begins, or when the issue is closed |
| Review | The first one when the pull request is opened. A later one with the first commit or the first review of an axis since the last verdict, or since the claim of the pull request | With the next verdict |
| Your call | When the pull request is ready and nobody has claimed the pull request itself: at the latest of its `ready_for_review` event (or its opening, if it never was a draft), its last verdict and the last release of its claim | When it is merged or closed, or when someone claims the pull request |

A verdict is a comment on the pull request that starts with `Verdict: `. The review of an axis is a review of it that starts with `Axis: `. Other reviews and comments begin and end nothing.

- **Every verdict ends one Review of its own,** so no round is ever missing. The fix is often committed just before the verdict that asks for it, or is only a change of the pull request's text. The next Review then begins with its first review of an axis. When there is none of those either, it begins with its own verdict.
- **Every Review that was sent back is followed by a Build,** also when nothing was committed.
- **After a review that passed, or ended on `not passed`,** a commit begins no new Review, because the team adds a last line of its own there. The review of an axis or another verdict does, with no Build in between.
- **"Passed" is what the last verdict says.** It doesn't say that nothing was committed since.
- **A pull request that is ready is Your call,** whatever its last verdict says, until someone claims it. A verdict that comes after that puts its Review before Your call, which begins again with that verdict. A Review that still has no verdict when Your call begins is left out, so work that nobody reviewed goes from Build to Your call.
- **A closing check** is a Review like any other. It ends on `Verdict: ready for Matheus` or `Verdict: not passed`.
- **It is Design** as long as the issue has the label `design-first`, and in every pull request that says `Design for #<n>`. On an issue with the label `design` it is always Design, also when its pull request says `Closes #<n>`. Everything else is Build.
- **A claim that follows a released one,** with nothing in between, goes on with the same step. It keeps its first time.
- **A pull request that goes back to a draft** loses its Your call until it is ready again.
- **A merged design** ends with Your call, Merged. The next step is Build, `not started yet`, until someone claims the issue again.
- **When everything is over,** no step is the current one. An issue that was closed without a pull request ends its last step with "Closed".
- **When the task links to a pull request itself,** and it closes or designs an issue, the steps are those of that issue. One that belongs to no issue has the same steps, but its first Build begins when it was opened, because GitHub has no earlier moment. It is Design when it has the label `design`.

An example, with the moments that decide it:

| On GitHub | The strip |
|---|---|
| 9:00 The issue is claimed | Build, 9:00 |
| 10:00 The pull request is opened as a draft | Review, 10:00 |
| 10:19 A commit, with the fix | Nothing changes |
| 10:20 `Verdict: back to Engineer`, `Spec: fail` | That Review: Sent back: Spec. Then Build, 10:20 |
| 10:25 A review that starts with `Axis: spec` | Review, 10:25 |
| 10:30 `Verdict: ready for Matheus` | That Review: Now · passed, not handed over yet |
| 10:31 A commit | Nothing changes |
| 10:32 It is marked as ready | That Review: Passed. Then Your call, 10:32 |

### While GitHub is asked

- A task without a link to an item in the viewer's chosen repos asks GitHub nothing and never shows the section.
- With such a link, the section shows its title and "Looking at GitHub…" in `--text-soft`, 12 px, until the first answer. When nothing turns out to be claimed, the section goes.
- When the first answer fails: "Can’t read GitHub" with `WarningIcon` in `--warning`, and under it "Dandori tries again by itself. The rest of the task still works."
- When a later one fails, the last known steps stay, under "GitHub can’t be read, so this may be out of date." in `--warning`.
- When the repo can't be found and there are no steps to show, it says the same "Can’t read GitHub", and under it what the Team card says: "Dandori can’t find ada-l/website. If it is private, the Dandori GitHub App has to be installed there."
- An open task asks again every 45 seconds, as the Team card does, and at once when its page comes back to the front. A task that isn't in view asks nothing.
- **The server first looks for a claim** by the viewer's account: on the linked item, and on the issue when that item is a pull request that belongs to one. Only when there is one, it reads the rest: the pull requests with their verdicts, reviews, commits and events. GitHub answers a limited number of questions an hour, which everyone in Dandori shares.

## The agent's card: the steps of the running job

Pictures: `cards.png`, `cards-dark.png`, `phone-cards.png` for the Cards view, `chart.png` and `phone-chart.png` for the opened cards of the org chart. Both use `AgentTasks`, so this is built once.

### A task with subtasks

Two lines, between the project (or Blocked) and the last note:

1. `SubtasksIcon` and "3 of 5 done", in `--text-soft`, 12 px.
2. The next open subtask: "Next: Set the times", or "Now: Write the email with the ticket" when that subtask is On Going. The first word is `--text-soft`, the title `--text`, 14 px, over as many lines as it needs.

- Subtasks count as `listCountedSubtasks` says, so a Cancelled one is in neither number. "Done" is Completed.
- The next open one is the first that is On Going, or else the first open one, in the order of the task.
- When all are done, only the first line shows.
- A task without subtasks, or with only Cancelled ones, shows neither line.
- They aren't links of their own: the whole task still opens its activity.

### An agent without a task

Under "No task On Going", in `--text-soft`, 12 px:

- "Last reported 2 days ago", counted from the last activity entry that the agent itself made. It never turns into a warning, however long ago it was.
- "No report in your projects yet" when there is none. It says "your projects" because the agent can have reported in one that the viewer isn't in, and nothing may tell that. Only entries in the viewer's own projects count.

In the org chart this shows when the card is open. A closed card stays as it is. Everything follows changes with the rest of the card, every 20 seconds.

## Narrow and wide

The strip looks at its own width and not at that of the window, with a container query, because it can also stand beside My brief.

| Width of the strip | How it looks |
|---|---|
| 600 px or more | One line for each step, in four columns |
| 330 to 599 px, such as a phone | The time stays at the right. What came of the step goes under its name. Done and Passed are left to the icon there, and stay for screen readers |
| Under 330 px, a phone of 320 px | The time goes under that too |

Three rounds of review take 300 px on a phone of 390 px, so Your call is on the first screen (`phone-task.png`). On the agents' cards nothing changes with the width.

## Reading and the keyboard

- All text has a contrast of at least 4.5:1 in light and dark, measured in the mock on every screen: the lowest is 5.06:1. On `--accent-soft`, `--text-soft` and `--warning` would be too faint in light, so the current step uses only `--text`.
- Done, sent back, not passed and current each have their own icon and their own word, so none needs its colour. The current step also has a filled background.
- The steps are an `ol`, and the current one has `aria-current="step"`. A screen reader hears "Review, Reviewers, Sent back: Spec and Security, Started 22 hours ago". The icons are hidden from it.
- Tab goes from Send back to Your call. The link is called "Your call: open the pull request ada-l/website#45 on GitHub". The focus ring goes around the whole line.
- "Looking at GitHub…" and every message about trouble are in one `role="status"` that is always there while the section is, also when it is empty and takes no space. The steps are outside it, so that an update isn't read out as a whole.
