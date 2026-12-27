import { expect, test } from "vitest";
import { listBrief, listWaiting, type BriefProject } from "../src/brief.ts";
import type { ActivitySummary, Dependency, Member, Subtask, Task } from "../src/model.ts";

/* What is in someone's brief, on March 10, 2026, from the tasks of their projects. */

const today = "2026-03-10";

const ada: Member = { id: "ada", kind: "person", name: "Ada Lovelace", githubLogin: "ada-l", role: "Lead" };
const grace: Member = { id: "grace", kind: "person", name: "Grace Hopper", githubLogin: "grace-h", role: "Member" };
const scout: Member = { id: "scout", kind: "agent", name: "Scout", icon: "Researcher", owner: { id: "ada", name: "Ada Lovelace" }, role: "Member" };

type Seed = Partial<Task> & { activity?: Partial<ActivitySummary> };
type Plan = Record<string, Seed>;
/** The first two are the tasks, and the third is what differs from a Finish to Start link without a delay. */
type Links = [predecessor: string, successor: string, link?: Partial<Dependency>][];

const running = { status: "On Going", actualStart: "2026-03-10" } as const;
const inReview = { ...running, status: "In Review" } as const;
const finishedOn = (actualFinish: string) => ({ status: "Completed", actualStart: "2026-02-01", actualFinish }) as const;
const subtask = (title: string, status: Subtask["status"]): Subtask => ({ id: title, title, status, progress: 0, assignees: [], dueDate: null, actualFinish: null });

/** A project whose tasks take a day, and are Not Started unless they say otherwise. */
function makeProject(viewer: Member, plan: Plan, links: Links = [], name = "Spring fair"): BriefProject {
  return {
    project: { id: name, name, startDate: "2026-03-01", quietDays: 3, repos: [] },
    members: [ada, grace, scout].map((member) => (member.id === viewer.id ? viewer : member)),
    viewer,
    dependencies: links.map(([predecessor, successor, link], place) => ({ id: String(place), predecessor, successor, type: "Finish to Start", delay: 0, ...link })),
    tasks: Object.entries(plan).map(([id, task]) => ({
      id,
      projectId: name,
      title: id,
      notes: "",
      duration: 1,
      earliestStart: null,
      deadline: null,
      status: "Not Started",
      progress: 0,
      priority: "Medium",
      assignees: [],
      reviewer: null,
      bucket: null,
      sprint: null,
      tags: [],
      attachments: [],
      githubLinks: [],
      subtasks: [],
      actualStart: null,
      actualFinish: null,
      pauses: [],
      repeat: null,
      ...task,
    })),
    activity: Object.fromEntries(
      Object.entries(plan).map(([id, { activity }]) => [
        id,
        { notes: 0, blockedBy: null, inReviewSince: null, lastDay: today, lastEntry: "1", addedOn: today, addedBy: null, ...activity },
      ]),
    ),
  };
}

/** Every item as "group: title, why". */
const brief = (...projects: BriefProject[]) => listBrief(projects, today).map(({ group, task, why }) => `${group}: ${task.title}, ${why}`);

test("what needs someone says why, with reviews first and the work of the Lead last", () => {
  const plan: Plan = {
    "no reviewer": { assignees: ["scout", "grace"] },
    quiet: { ...running, assignees: ["ada"], activity: { lastDay: "2026-03-05" } },
    blocked: { ...running, assignees: ["ada"], activity: { blockedBy: "Which hall?", lastDay: "2026-03-01" } },
    review: { ...inReview, assignees: ["grace"], reviewer: "ada" },
    "review of two": { ...inReview, assignees: ["grace", "scout"], reviewer: "ada" },
    end: { duration: 0 },
  };
  const links: Links = ["no reviewer", "quiet", "blocked", "review", "review of two"].map((task) => [task, "end"]);
  expect(brief(makeProject(ada, plan, links))).toEqual([
    "Needs you: review, Grace Hopper is waiting for your review",
    "Needs you: review of two, Grace Hopper and Scout are waiting for your review",
    "Needs you: blocked, Blocked: Which hall?",
    "Needs you: quiet, Quiet for 5 days, post a note",
    "Needs you: no reviewer, Pick a reviewer for the work of Scout",
  ]);
});

test("what only the Lead can solve doesn't need anyone else, and neither does what others are stuck on", () => {
  const plan: Plan = {
    unlinked: { assignees: ["ada"] },
    "no reviewer": { ...running, assignees: ["scout"] },
    blocked: { ...running, assignees: ["ada"], activity: { blockedBy: "Which hall?" } },
    review: { ...inReview, assignees: ["scout"], reviewer: "ada" },
  };
  expect(brief(makeProject(grace, plan))).toEqual([]);
});

test("a task that isn't linked to the plan doesn't need the Lead, also when they will review it later", () => {
  const plan: Plan = {
    "theirs to review": { assignees: ["scout"], reviewer: "ada" },
    "being made": { ...running, assignees: ["scout"], reviewer: "ada" },
    "someone else's": { assignees: ["grace"] },
    mine: { assignees: ["ada"] },
    "nobody's": {},
  };
  expect(brief(makeProject(ada, plan))).toEqual(["Up next: mine, Ready to start", "Free to pick up: nobody's, 1 day"]);
  const handedIn = { ...plan, "theirs to review": { ...inReview, assignees: ["scout"], reviewer: "ada" } };
  expect(brief(makeProject(ada, handedIn))[0]).toBe("Needs you: theirs to review, Scout is waiting for your review");
});

test("the daily email is about reviews, blocked tasks and agents without a reviewer, and not about Quiet or Unplaced tasks", () => {
  const blockedBy = "Which hall?";
  const plan: Plan = {
    unlinked: { assignees: ["ada"] },
    "no reviewer": { assignees: ["scout"] },
    quiet: { ...running, assignees: ["ada"], activity: { lastDay: "2026-03-01" } },
    "quiet, no reviewer": { ...running, assignees: ["ada", "scout"], activity: { lastDay: "2026-03-01" } },
    "nobody's": { activity: { blockedBy } },
    "blocked for others": { ...running, assignees: ["grace", "scout"], reviewer: "ada", activity: { blockedBy } },
    blocked: { ...running, assignees: ["ada"], activity: { blockedBy } },
    review: { ...inReview, assignees: ["grace"], reviewer: "ada", activity: { blockedBy } },
    done: { ...finishedOn(today), assignees: ["ada"], activity: { blockedBy } },
    dropped: { status: "Cancelled", assignees: ["ada"], activity: { blockedBy } },
    end: { duration: 0, activity: { blockedBy } },
  };
  const email = (viewer: Member) => listWaiting([makeProject(viewer, plan)], today).map(({ task, project, why }) => `${project.name}, ${task.title}: ${why}`);
  expect(email(ada)).toEqual([
    "Spring fair, review: Grace Hopper is waiting for your review",
    "Spring fair, blocked: Blocked: Which hall?",
    "Spring fair, nobody's: Blocked: Which hall?",
    "Spring fair, blocked for others: Grace Hopper and Scout are blocked: Which hall?",
    "Spring fair, no reviewer: Pick a reviewer for the work of Scout",
    "Spring fair, quiet, no reviewer: Pick a reviewer for the work of Scout",
  ]);
  // Someone who doesn't lead the project only hears about their own tasks.
  expect(email(grace)).toEqual(["Spring fair, blocked for others: Blocked: Which hall?", "Spring fair, review: Blocked: Which hall?"]);
});

test("the email says why each task is there and whether it is late", () => {
  const review = { ...inReview, assignees: ["grace"], reviewer: "ada", deadline: "2026-03-09" };
  const plan = { blocked: { assignees: ["grace"], activity: { blockedBy: "Which hall?" } }, review };
  expect(listWaiting([makeProject(ada, plan)], today)).toMatchObject([
    { task: { title: "review" }, need: "In Review", finish: today, late: "Late, deadline 09/03/26" },
    { task: { title: "blocked" }, need: "Blocked for others", finish: today, late: null },
  ]);
});

test("a task is in one group only, the first that fits", () => {
  const all = { ...running, assignees: ["ada", "scout"], activity: { blockedBy: "Which hall?", lastDay: "2026-03-01" } };
  expect(brief(makeProject(ada, { all }))).toEqual(["Needs you: all, Blocked: Which hall?"]);
});

test("a task that is done needs nobody, however it was planned", () => {
  const done = { ...finishedOn("2026-03-09"), activity: { blockedBy: "Too late?", lastDay: "2026-03-01" } };
  expect(brief(makeProject(ada, { mine: { ...done, assignees: ["ada"] }, agent: { ...done, assignees: ["scout"] } }))).toEqual([
    "Finished lately: mine, Finished yesterday",
  ]);
});

test("a task that is being worked on says what comes next", () => {
  const mine = { ...running, assignees: ["grace"] };
  const plan: Plan = {
    subtasks: { ...mine, subtasks: [subtask("Call them", "Completed"), subtask("Sign", "Not Started"), subtask("Pay", "Not Started")] },
    "subtasks done": { ...mine, subtasks: [subtask("Call them", "Completed"), subtask("Sign", "Cancelled")] },
    "by hand": { ...mine, progress: 40 },
    paused: { ...mine, status: "Paused", progress: 10, pauses: [{ from: today, to: null }] },
    reviewed: { ...inReview, assignees: ["grace"], reviewer: "ada" },
    "without a reviewer": { ...inReview, assignees: ["grace"] },
  };
  expect(brief(makeProject(grace, plan))).toEqual([
    "In progress: subtasks, Next: Sign",
    "In progress: subtasks done, All subtasks done",
    "In progress: by hand, 40% done",
    "In progress: paused, Paused. 10% done",
    "Waiting on others: reviewed, Ada Lovelace is reviewing it",
    "Waiting on others: without a reviewer, In review, without a reviewer",
  ]);
});

test("Up next looks 14 days ahead and says what a task waits for", () => {
  const mine = { assignees: ["grace"] };
  const plan: Plan = {
    "in 15 days": { ...mine, earliestStart: "2026-03-25" },
    "in 14 days": { ...mine, earliestStart: "2026-03-24" },
    ready: mine,
    hall: { ...running, duration: 3 },
    printer: {},
    done: finishedOn("2026-03-09"),
    dropped: { status: "Cancelled" },
    posters: mine,
    "after done": mine,
    beside: mine,
    "ahead of the hall": mine,
    "long after": mine,
  };
  const links: Links = [
    ["hall", "posters"],
    ["printer", "posters"],
    ["done", "after done"],
    ["dropped", "after done"],
    ["hall", "beside", { type: "Start to Start" }],
    ["printer", "beside", { type: "Start to Start" }],
    ["hall", "ahead of the hall", { delay: -3 }],
    ["printer", "long after", { delay: 20 }],
  ];
  expect(brief(makeProject(grace, plan, links)).filter((item) => !item.startsWith("Free"))).toEqual([
    "Up next: ready, Ready to start",
    "Up next: after done, Ready to start",
    "Up next: beside, Waits for printer",
    "Up next: ahead of the hall, Ready to start",
    "Up next: posters, Waits for hall and printer",
    "Up next: in 14 days, Can start on 24/03/26",
    "Later: in 15 days, Can start on 25/03/26",
    "Later: long after, Waits for printer",
  ]);
});

test("Finished lately covers 14 days, today included, with the latest first", () => {
  const plan: Plan = Object.fromEntries(["2026-02-24", "2026-02-25", today].map((day) => [day, { ...finishedOn(day), assignees: ["grace"] }]));
  expect(brief(makeProject(grace, plan))).toEqual([
    `Finished lately: ${today}, Finished today`,
    "Finished lately: 2026-02-25, Finished 25/02/26",
  ]);
});

test("what nobody holds is free to pick up for a Member, and not for the Sponsor or its reviewer", () => {
  const plan: Plan = {
    free: { duration: 3, activity: { addedBy: { author: { name: "Ada Lovelace" }, app: null } } },
    started: running,
    "theirs to review": { reviewer: "grace" },
    held: { assignees: ["ada"] },
    "with the reviewer": { ...inReview, reviewer: "ada" },
    done: finishedOn(today),
    dropped: { status: "Cancelled" },
    end: { duration: 0 },
  };
  expect(brief(makeProject(grace, plan))).toEqual(["Free to pick up: started, 1 day", "Free to pick up: free, 3 days, added by Ada Lovelace"]);
  expect(brief(makeProject({ ...grace, role: "Sponsor" }, plan))).toEqual([]);
});

test("the tasks of all projects are sorted together", () => {
  const mine = (day: string) => ({ assignees: ["grace"], earliestStart: day });
  const fair = makeProject(grace, { first: mine("2026-03-11"), third: mine("2026-03-13") });
  const playground = makeProject(grace, { second: mine("2026-03-12") }, [], "Playground");
  expect(listBrief([fair, playground], today).map(({ task, project, finish }) => [task.title, project.name, finish])).toEqual([
    ["first", "Spring fair", "2026-03-11"],
    ["second", "Playground", "2026-03-12"],
    ["third", "Spring fair", "2026-03-13"],
  ]);
});
