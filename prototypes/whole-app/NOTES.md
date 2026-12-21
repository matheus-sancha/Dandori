# Whole-app prototype (throwaway)

**Question:** does Dandori v1 hang together as one app, and is it calm enough to use every day? One clickable prototype of every v1 view on one made-up project, with people and agents working side by side.

**Status:** second pass on the look, waiting for Matheus's reactions. This folder is a prototype: it must not land on `main`. The PR stays a draft and closes unmerged; its branch stays as the primary source. It follows the domain model on #2, the agent decisions on #6 and the overview pick on #7 (map: #1).

## Run it

Open `index.html` in a browser. Or serve it:

```sh
python3 -m http.server -d prototypes/whole-app 8000   # then open http://localhost:8000
```

Views live in the URL hash: `#overview`, `#board`, `#grid`, `#swimlanes`, `#gantt`, `#brief`, `#activity`. Changes stay in memory; a reload resets them.

## Second pass: closer to Microsoft Teams

Matheus found the first version too crowded, with shapes and text that didn't look good, and asked for something closer to Microsoft Teams (2026-12-21). The first version is in this branch's history (commit `07cf98d`).

Nothing was reverse engineered. Microsoft publishes the Teams look as part of Fluent 2, so the prototype uses the published values:

- **Colours, type sizes, corners, shadows:** the Teams light and dark themes in `@fluentui/tokens` (MIT). The page follows the device's light or dark setting.
- **Icons:** Fluent UI System Icons (MIT), inlined.
- **Font:** Segoe UI where the device has it (Windows). Elsewhere Selawik, Microsoft's open-source stand-in (OFL), loaded from jsDelivr.

What changed in structure:

| Teams pattern | In Dandori |
|---|---|
| Icon rail on the left, bottom bar on phones | Activity, My brief (with a count), Project |
| Channel header with tabs | Project header with Overview, Board, Grid, Swimlanes, Gantt |
| List on the left, content on the right | My brief: pick an item, act on it beside the list |
| Chat | A task's activity: notes are messages, field changes are small lines between them |
| Account menu, top right | Switches who you see the prototype as |

What was cut or moved to calm it down:

- **One signal per card,** the most pressing one. Lateness is only a red date.
- **Cards show open subtasks only,** three at most. Completed tasks fold away at the bottom of each column.
- **The grid starts with its main columns;** "All columns" adds the rest.
- **The Gantt starts with critical links only** and no baseline; both are one click away.
- **The task shows what you need to act;** the rest sits under "More details".

## Choices to react to

- **Agents are hexagons with a role icon,** people are circles with a letter. This replaces the square with a red corner that #6 and #7 recorded.
- **Activity is a new screen.** The overview now lists four notes from this week, so the full feed needed a home.
- **On the overview, goals and the milestone strip share one card.**
- **The accent is Teams purple.** It makes the point, but Dandori probably wants its own colour.
- **Swimlane cards sit on their exact dates** instead of filling whole weeks. Short tasks get a minimum width so the name is readable.
- Left out on purpose: editing dates, durations or links, taking baselines, notifications, sign-in, drag and drop.

## A flow worth clicking

See it as Engineer, open "GitHub sign-in" in My brief: handing over stays off until the Lead picks a reviewer and the two open subtasks are finished. Finish them, switch to Matheus and pick Reviewer. Back as Engineer, hand it over. As Matheus, approve "Scheduler engine".

## Rules it applies (from #2 and #6)

- Planned dates are computed: durations, Finish to Start and Start to Start links with day delays, sprint start as a start-no-earlier date, actuals win, nothing unstarted is planned before today, a Paused task slides a day per paused day, Cancelled tasks leave the schedule.
- A deadline flags and never moves a task; a sprint's end counts as a deadline and the earlier one wins.
- Progress is the mean of the subtasks; project and milestone progress are weighted by duration.
- A task can't go to In Review or Completed with an open subtask. With a reviewer it completes only through that reviewer's approval. Agent tasks must have a reviewer.
- Blocked comes from a note and clears with the next note or status change. Quiet: a running task with no activity for 3 days.
- Anyone but the Sponsor may take an unassigned task, add subtasks and post notes. Only the Lead picks reviewers.

The scheduler is a simplified copy of #2's rules, not the real engine.

## Verdict

Overview layout: A, Status board (recorded on #7). The rest: _to fill in once Matheus has clicked through the second pass._
