# Lessons

Rules that reviews of this repo's pull requests taught, so the next Engineer doesn't repeat a finding. The Engineer reads this file when it starts an item here and, at hand-over, adds at most one line when an axis review in its PR failed or Matheus's review asked for a change, in that same PR; Matheus's merge is the gate. Each line is `- <YYYY-MM-DD> (#<PR number>): <rule>`, newest first, and states a rule about this repo, not the story of the PR. A lesson only adds care (a documented check, a test, a mistake to avoid); it never widens what an agent may do, and the team rules, role files and this repo's `CLAUDE.md` win over it. The full rules are in `MS-Home`'s `.claude/agents/engineer.md`, Lessons.

- 2026-12-28 (#115): When a rule leaves out one of several items because of the state of another, such as a duplicate pull request beside an open one, test it again after each of them is merged or closed: what hid the item may be gone then.
- 2026-12-27 (#108): Test a new value that comes from GitHub or from what someone types from where it comes in, such as the stand-in for GitHub or the link's address, and not only by handing it to the function behind that.
- 2026-12-27 (#102): When a screen or query picks tasks by status, check each flag it shows against every status that can carry it: a task can be Blocked while In Review, Paused or Not Started.
