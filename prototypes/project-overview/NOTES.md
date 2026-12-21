# Project overview prototype (throwaway)

**Question (issue #7):** What should the Project overview page show and look like? It is v1's lead view: progress, timeline, milestones and critical path for one project, readable at a glance and ready for a team meeting.

**Status:** waiting for Matheus to pick a layout (or mix parts of them). This folder is a prototype: it must not land on `main`. Once the answer is recorded on #7, the PR closes unmerged and its branch stays as the primary source.

## Run it

Open `index.html` in a browser. Or serve it:

```sh
python3 -m http.server -d prototypes/project-overview 8000   # then open http://localhost:8000
```

Flip layouts with the bar at the bottom, the ← → keys, or the URL hash (`#a`, `#b`, `#c`; `?variant=b` works too). The header's People / Agents / All filter and the baseline picker work in every layout.

## The three layouts

| Key | Name | Leads with | Bets that |
|---|---|---|---|
| A | Status board | One sentence: forecast finish vs baseline, then goals, a milestone strip, Needs attention, Unplaced tasks, People vs agents, this week's activity | The overview is a meeting page: "are we on track, and what needs us" |
| B | Timeline | A Gantt of every task grouped by milestone, critical path in red, baseline as thin bars under each task, today line, flags at each bar's end | The overview is the plan itself: people read the dates and the chain |
| C | Milestone path | The milestones as stops on a path, each with its goal, forecast and only the critical-path tasks; other tasks fold away; one sentence says which task drives the finish date | The overview is a story: "what stands between us and the next milestone" |

## Choices the prototype made (react to these too)

- **Project progress is weighted by duration** (a 7-day task counts 7 times a 1-day task), not a count of tasks.
- **Needs attention** collects Blocked, Quiet, Needs reviewer, In Review (with days waiting) and Late against a deadline.
- **Unplaced** means a task with no dependency in or out. It starts today until the Lead wires it (#2 open risk).
- **Tasks are grouped under the nearest milestone downstream** of them. Unplaced tasks have none.
- **Baseline:** the page compares with one named baseline at a time, picked in the header. Default: the first one.
- **People vs agents:** a filter in the header (decided on #6), plus progress per kind in layout A.
- Agent avatars are square with a red corner; hover shows the owner (decided on #6).
- Left out on purpose: sprints, dependency arrows, editing anything, notifications.

The scheduler inside `index.html` follows the #2 rules closely enough for believable sample dates (Finish to Start and Start to Start with delays, actuals win, nothing planned before today, critical path by backward pass). It is not the real engine and has no tests.

## Verdict

_To fill in once Matheus picks: which layout, what to take from the others, and why._
