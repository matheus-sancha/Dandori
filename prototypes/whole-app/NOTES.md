# Whole-app prototype (throwaway)

**Question:** does Dandori v1 hang together as one app? One clickable prototype of every v1 view on one made-up project, with people and agents working side by side, so Matheus can react to the whole before the v1 cut (#8) and the spec.

**Status:** waiting for Matheus's reactions. This folder is a prototype: it must not land on `main`. The PR stays a draft and closes unmerged; its branch stays as the primary source. It follows the domain model on #2 and the agent decisions on #6 (map: #1).

## Run it

Open `index.html` in a browser. Or serve it:

```sh
python3 -m http.server -d prototypes/whole-app 8000   # then open http://localhost:8000
```

Views live in the URL hash: `#overview-a`, `#overview-b`, `#overview-c`, `#brief`, `#board`, `#grid`, `#swimlanes`, `#gantt`. Everything you click changes state in memory only; a reload resets it.

## What's in it

| View | What it shows | Try |
|---|---|---|
| Overview | The three layouts from PR #9 (A status board, B timeline, C milestone path), flipped with the floating bar or ← →, because the layout pick on #7 is still open | Change the baseline in the header |
| My brief | What one member needs to do: reviews waiting on them, Blocked and Quiet work, Needs reviewer (Lead only), unplaced tasks (Lead only), doing now with the next subtask, next up with what it waits on, waiting on others, up for grabs, done lately | Switch "Viewing as" to Engineer to see what an agent reads through the MCP server; Bea (Sponsor) gets a read-only summary |
| Board | Task cards with their subtasks, grouped by bucket, status, sprint or member | Group by Member, then filter Agents |
| Grid | Every task and milestone in one sortable table with a search box | Sort by Flags |
| Swimlanes | Lanes by member, bucket or status over days, weeks or months; a card spans the periods its planned dates touch; milestones on their own row | Day scale, then Agents |
| Gantt | Bars with dependency arrows (Finish to Start, Start to Start), critical path in red, baseline as thin bars, flags at the bar end, unplaced tasks at the bottom | Day scale; untick Critical path |
| Task drawer | Opens from any task anywhere: actions for the viewer, Blocked note, facts (computed dates, actuals, deadline, slack, progress, GitHub link, attachments), waits on and feeds, subtasks, activity feed with a note composer | See the flow below |

A flow worth clicking: view as Engineer, open "GitHub sign-in", tick its two open subtasks (Submit for review stays off: it needs a reviewer), post a note marked Blocked. Switch to Matheus, set Reviewer as its reviewer. Back as Engineer, submit it: it moves to In Review. As Matheus, open "Scheduler engine" and approve it: it finishes today and the Overview page task moves up. As Engineer, claim "Rate-limit agent tokens" in My brief.

## Rules the prototype applies (from #2 and #6)

- Planned dates are computed: durations, Finish to Start and Start to Start links with day delays, sprint start as a start-no-earlier date, actuals win, nothing unstarted is planned before today, a Paused task's finish slides a day per paused day, Cancelled tasks leave the schedule. Critical path by backward pass.
- A deadline flags and never moves a task; a sprint's end counts as a deadline, the earlier one wins.
- Progress is the mean of the subtasks (Cancelled left out); project and milestone progress are weighted by duration.
- A task can't go to In Review or Completed with an open subtask; a starting subtask moves a Not Started task to On Going.
- A task with a reviewer completes only through In Review and that reviewer's approval; send back returns it to On Going. Agent tasks must have a reviewer (Needs reviewer until the Lead picks one), and the reviewer can't be an assignee.
- Blocked comes from a note marked Blocked and clears with the next note or status change. Quiet: a running task with no activity for 3 days.
- Anyone but the Sponsor may claim an unassigned task, add subtasks and post notes. Only the Lead picks reviewers. The Sponsor only views.
- Agent avatars are square with a red corner, owner on hover and in the drawer. The People / Agents / All filter works in every view. OAuth chat apps show as "Matheus via Claude".

## Choices the prototype made (react to these too)

- **The task opens as a side drawer** over whatever view you're in, not a page of its own. On a phone it fills the screen.
- **"Viewing as"** stands in for sign-in, so one person can see the app as the Lead, a member, the Sponsor or an agent.
- **Swimlanes default to one lane per member**, people and agents mixed; a card stretches across every period its dates touch.
- **The Gantt is a separate view** from overview layout B, with arrows, zoom and a critical-path toggle; layout B stays the lighter overview version.
- **The brief is per member and ignores nothing:** the People / Agents filter still applies to the tasks listed.
- Made up for the sample: buckets (Planning, Backend, Frontend, Launch), two-week sprints, tags, GitHub link numbers, attachments.
- Left out on purpose: editing dates, durations or links (the Lead's plan editing), baselines being taken, notifications, sign-in, drag and drop.

## Verdict

_To fill in once Matheus has clicked through: what to keep, what to change, and which overview layout wins (that last part answers #7)._
