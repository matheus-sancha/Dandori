# The agents as an org chart

The design for [#103](https://github.com/matheus-sancha/Dandori/issues/103). `mock.html` opens in any browser without a network: pick a screen at the bottom right, click the cards and the tabs. The people, agents, tasks and repos in it are made up.

Colours, sizes and type come from `src/ui/theme.css`, and icons from `src/ui/icons.tsx`. Nothing new is needed in either.

## Agents, Org chart

Pictures: `chart.png`, `chart-dark.png`, `chart-open.png`, `phone-chart.png`, `phone-chart-dark.png`.

### Two views

- The tabs **Cards** and **Org chart** sit beside the title, with the same `Tabs` as Projects. Cards is unchanged (`cards.png`).
- The view that was used last is kept in a cookie, so that the server draws the right one at once. That makes it the last one *on this device*: someone can keep the chart on a computer and the cards on a phone.
- The chart takes the whole space under the header (`Page` with `fill`) and scrolls inside it. Its background is `--page` with dots in `--line`, 20 px apart.

### Where the cards stand

- An agent that reports to nobody stands at the top. Those with reports come first, then the others, each group by name. The card of the team's work on GitHub comes last.
- The first reports of a top agent stand in a row under it. Everyone below those hangs under the one they report to, indented 20 px, with a line at the left. This keeps a team of about ten inside a window of 1440 px.
- Agents of the same level are ordered by name, not by status as in Cards. A card then keeps its place when a status changes, so people learn where to look.
- What doesn't fit beside the others goes to a next row. Only a tree that is itself wider than the window scrolls sideways.
- Lines are 1 px in `--text-soft`, because they carry meaning and `--line` is too faint for that.
- When someone can see an agent but not the one it reports to, it stands at the top, and nothing says that there is another. The server leaves the other out of what it sends.
- When nobody reports to anyone, a line above the chart says so and links to Settings (`chart-no-lines.png`).

### A card

- 208 px wide, on `--surface` with `--line`, `--corner-large` and `--shadow-low`. A hanging card is narrower by its indent. After the third level the indent stops growing.
- It shows the agent's hexagon, its name, "Agent of …" when it is someone else's, and one status:

| Status | Look |
|---|---|
| Blocked | `BlockedIcon` and the word, `--danger` on `--danger-surface`, edge `--danger-line`. The card has an edge of 2 px in `--danger` |
| 2 On Going | `HalfCircleIcon` and the number, `--text` on `--accent-soft` |
| No task On Going | No icon, `--text-soft`, edge `--line-strong` |

- An agent with a blocked task shows Blocked, whatever else it has.
- The top of the card is one button that opens and closes it. Several can be open. All are closed at first, and an open one stays open when news arrives. Opening one only pushes down what is under it.
- Open, it shows the same tasks and last notes as in Cards, with the same component, each a link to the task's activity.

### The team's work on GitHub

- One card with a dashed edge in `--text-soft` and a square picture in `--accent-soft`, with `RepeatIcon`. It is no agent, so it is no hexagon. Under its name it says "From GitHub".
- Its name is **Hourly run** when its claims can be told apart from those of live sessions, and **Team** when they can't. Today both write the same comment, `Claimed by session <id>`, so it says Team until that changes in MS-Home.
- Open, it lists each claimed item: its title, its repo, and "Being built" or "Being reviewed" with "started 25 minutes ago", counted from the claim. "Being reviewed" is an item with an open pull request that has no fix pending after its last verdict. Each links to GitHub in a new tab.
- It is there only for the person whose team it is, and only when they chose a repo in Settings.

| State | It says | Open, it says | Picture |
|---|---|---|---|
| Something is claimed | Building 2 items | The items | `chart-open.png` |
| Nothing is claimed | Nothing being built | No issue or pull request is claimed in the 2 repos you chose. | `chart-closed.png` |
| GitHub hasn't answered yet | Looking at GitHub… | This can take a few seconds. | `chart-loading.png` |
| GitHub can't be read | Can't read GitHub, in `--warning` with `WarningIcon` | Dandori tries again by itself. The rest of the chart still works. | `chart-trouble.png` |

The agents never wait for GitHub: this card fills in afterwards.

### Other states

- **No agents:** the empty state that Cards has (`empty.png`).
- **Dandori can't be reached:** the line that Cards has, above the chart, in `--warning` (`chart-trouble.png`).

## Settings

Pictures: `settings.png`, `settings-refused.png`, `phone-settings.png`.

- **Reports to** is a new field beside Name, for a new agent and under Change. It offers Nobody and the person's other agents, by name. It is left out when there is no other agent.
- An agent's line in the list starts with "Reports to Lead" when it reports to someone.
- A circle is refused under the field, and names who is in it: "Lead can't report to Reviewer, because Reviewer reports to Engineer, who reports to Lead." It uses `Refusal`, with its button to close it.
- When an agent is deleted, those that reported to it report to nobody.
- **Your team on GitHub** is a new section under Agents. It lists the repos to look in, with the same list and form as GitHub repos in a project's settings. Without a repo, the chart has no GitHub card.

## Narrow and wide

- **Up to 700 px**, the app's phone width, the whole chart hangs: every card takes the width that is left, and reports are indented under the one they report to. Nothing scrolls sideways. In Settings, Reports to goes under Name.
- **Wider than that** it is a chart as above, in the middle of the window.
- Checked from 320 to 1920 px: no text leaves its card, and the only width that scrolled sideways was 701 px, by 63 px.

## Reading and the keyboard

- All text has a contrast of at least 4.5:1 in light and dark, measured in the mock on every screen.
- Blocked is told by an icon, a word and a thicker edge, not only by red.
- The chart is a list with lists in it, each labelled "Reports to …", so a screen reader tells who is under whom. The lines are only drawn.
- Tab goes through the cards from the top down, each agent followed by those under it. Enter or Space opens a card (`aria-expanded`), and Tab then goes into its tasks.
- The chart itself can hold the focus, so that the arrow keys scroll it.
