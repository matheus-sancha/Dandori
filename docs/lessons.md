# Lessons

Rules that reviews of this repo's pull requests taught, so the next Engineer doesn't repeat a finding. The Engineer reads this file when it starts an item here and, at hand-over, adds at most one line when an axis review in its PR failed or Matheus's review asked for a change, in that same PR; Matheus's merge is the gate. Each line is `- <YYYY-MM-DD> (#<PR number>): <rule>`, newest first, and states a rule about this repo, not the story of the PR. A lesson only adds care (a documented check, a test, a mistake to avoid); it never widens what an agent may do, and the team rules, role files and this repo's `CLAUDE.md` win over it. The full rules are in `MS-Home`'s `.claude/agents/engineer.md`, Lessons.

- 2026-12-27 (#102): When a screen or query picks tasks by status, check each flag it shows against every status that can carry it: a task can be Blocked while In Review, Paused or Not Started.
