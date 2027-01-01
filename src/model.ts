/** What Dandori keeps, in the shape that both the server and the screens use. Days are written as YYYY-MM-DD. */

import type { GitHubAddress } from "./github-address";

export type Project = {
  id: string;
  name: string;
  startDate: string;
  /** After how many days without an activity entry a running task shows Quiet. */
  quietDays: number;
  /** The GitHub repos it is about, each written as owner/name, in the order they were added. */
  repos: string[];
};

/** A project has exactly one Lead and at most one Sponsor. */
export const roles = ["Lead", "Member", "Sponsor"] as const;
export type Role = (typeof roles)[number];

/** Someone who signs in with GitHub. They are stored the first time they get in. */
export type Person = {
  id: string;
  kind: "person";
  name: string;
  githubLogin: string;
  /** The name of the app that acts for them now, such as Claude. There is none when they use Dandori themselves. */
  app?: string;
};

/** What an agent can be shown as, by the kind of work it does. */
export const agentIcons = ["Assistant", "Engineer", "Researcher", "Reviewer", "Planner", "Writer", "Teacher", "Analyst"] as const;
export type AgentIcon = (typeof agentIcons)[number];

/** A program that works under its own name, with its own token. */
export type Agent = {
  id: string;
  kind: "agent";
  name: string;
  icon: AgentIcon;
  /** The person who created it, and the only one who can change it. */
  owner: Pick<Person, "id" | "name">;
};

/** Whoever can be in a project, and make changes to it. */
export type Participant = Person | Agent;

export type Member = Participant & { role: Role };

/** One of the groups a project's Lead sorts its tasks into. */
export type Bucket = { id: string; name: string };

/**
 * A time box in a project's plan. Its tasks aren't planned to start before it does, and are Late when they are planned to
 * finish after it ends. The sprints of one project don't overlap.
 */
export type Sprint = {
  id: string;
  name: string;
  start: string;
  /** Its last day, which can be the one it starts on. */
  end: string;
};

/** A word to find related tasks by. All projects share one list. */
export type Tag = { id: string; name: string; color: TagColor };

/**
 * The colours of Planner's labels, ordered so that the first few tags look as different as they can. `theme.css` holds
 * the colours themselves.
 */
export const tagColors = [
  "blue",
  "orange",
  "green",
  "pink",
  "yellow",
  "purple",
  "teal",
  "red",
  "lime",
  "brown",
  "lavender",
  "marigold",
  "gray",
  "aqua",
  "cranberry",
  "bronze",
  "light-blue",
  "light-green",
  "peach",
  "plum",
  "silver",
  "dark-blue",
  "dark-green",
  "light-gray",
  "dark-gray",
] as const;
export type TagColor = (typeof tagColors)[number];

/** A link to a file that is kept elsewhere. */
export type Attachment = { id: string; name: string; url: string };

export type GitHubState = "open" | "draft" | "merged" | "closed";

/** An issue or a pull request that a task is about, with what GitHub last said. It never changes anything on either side. */
export type GitHubLink = GitHubAddress & {
  id: string;
  /** Both are null while GitHub hasn't told, or doesn't let Dandori see it. */
  title: string | null;
  state: GitHubState | null;
  /** When GitHub last told, in UTC. */
  checkedAt: string | null;
};

/** A link of a task that was just opened. */
export type CheckedGitHubLink = GitHubLink & {
  /** When it was last checked, in the time zone that everyone shares, if GitHub couldn't be reached now. */
  lastKnown: { day: string; time: string } | null;
};

/** In the order the Board shows them. */
export const taskStatuses = ["Not Started", "On Going", "In Review", "Completed", "Paused", "Cancelled"] as const;
export type TaskStatus = (typeof taskStatuses)[number];

/** Planner's, most pressing first. A task is Medium until someone says otherwise. */
export const priorities = ["Urgent", "Important", "Medium", "Low"] as const;
export type Priority = (typeof priorities)[number];

export type Task = {
  id: string;
  projectId: string;
  title: string;
  notes: string;
  /** In whole calendar days, and 0 for a milestone. */
  duration: number;
  /** A day it isn't planned to start before. */
  earliestStart: string | null;
  /** The day it has to be finished. It never moves the task, which is Late when it is planned to finish after it. */
  deadline: string | null;
  status: TaskStatus;
  /**
   * A percentage. A Completed task is always at 100. Before that it is the mean of the subtasks, rounded down and
   * leaving out the Cancelled ones, or what was set by hand when there are none.
   */
  progress: number;
  priority: Priority;
  /** The ids of the members it is assigned to, in the order they were. */
  assignees: string[];
  /** The id of the member who has to approve it before it is Completed. They aren't one of the assignees. */
  reviewer: string | null;
  bucket: Bucket | null;
  /** A milestone has none. */
  sprint: Sprint | null;
  /** In the order they were added, and so are the attachments and the GitHub links. */
  tags: Tag[];
  attachments: Attachment[];
  githubLinks: GitHubLink[];
  subtasks: Subtask[];
  /** The day it first entered On Going, unless the Lead corrected it. */
  actualStart: string | null;
  /** The day it reached Completed, for as long as it is Completed. The Lead can correct this one too. */
  actualFinish: string | null;
  /** Oldest first, and also those from before it started. */
  pauses: Pause[];
  /** Which repeat it is of a recurring task, or null for a task that is in the plan. */
  repeat: Repeat | null;
};

/**
 * A task of duration 0: a moment to work toward, and not work itself. It has no assignees, subtasks or sprint. It is Not
 * Started until everything before it is done, and then completes by itself.
 */
export type Milestone = Task & { duration: 0 };

export const isMilestone = <T extends Pick<Task, "duration">>(task: T): task is T & { duration: 0 } => task.duration === 0;

/** What a search for tasks answers. */
export type FoundTasks = {
  tasks: (Pick<Task, "id" | "title" | "status" | "duration"> & { project: Pick<Project, "id" | "name"> })[];
  /** Whether more tasks match than these. */
  hasMore: boolean;
};

/** In the order of a week. */
export const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export type Weekday = (typeof weekdays)[number];

export const recurrenceUnits = ["day", "week", "month"] as const;

/** On which fixed dates a task comes back: every so many days, weeks or months. */
export type Recurrence = {
  every: number;
  unit: (typeof recurrenceUnits)[number];
  /** The days it comes on in such a week, in the order of the week. Days and months have none. */
  weekdays: Weekday[];
  /** The day it is counted from, which is also the first date unless its weekday isn't chosen. */
  start: string;
  /** No repeat comes after this day. */
  end: string | null;
};

/**
 * What makes a task one of the repeats of a recurring task. It sits beside the plan: it has dates of its own, no links, no
 * sprint, and counts in nothing. Only one repeat is open at a time.
 */
export type Repeat = {
  /** An id that all repeats of the same recurring task share. */
  series: string;
  /** The fixed date it is for, on which it starts. */
  date: string;
  recurrence: Recurrence;
  /** The id of whoever made the task recurring. */
  createdBy: string;
  /** The first fixed date that is still to become a repeat or to be skipped, or null when no more come. */
  next: string | null;
};

/** Whether a task is part of the plan, which a repeat isn't. */
export const isInPlan = (task: Pick<Task, "repeat">) => task.repeat === null;

/** What a project is for, in a sentence. It is reached when its milestone completes. */
export type Goal = {
  id: string;
  statement: string;
  /** The id of that milestone. */
  milestone: string;
};

/** A named copy of a project's plan, to see later how far it has moved. Only its name ever changes. */
export type Baseline = {
  id: string;
  projectId: string;
  name: string;
  /** The day it was taken. */
  takenOn: string;
  /** Whether it is the one that the project is measured against. When there are any, one of them is. */
  isPicked: boolean;
  /** By the task's id. A task that was Cancelled then, or added later, isn't in it. */
  tasks: Record<string, BaselineTask>;
};

/** A task as it was planned when a baseline was taken. */
export type BaselineTask = Pick<Task, "duration"> & { start: string; finish: string };

/** A time when a task was Paused: the day that began, and the day it went on, or null when it hasn't yet. */
export type Pause = { from: string; to: string | null };

/** From what moment of the first task the second one counts its days. */
export const dependencyTypes = ["Finish to Start", "Start to Start"] as const;
export type DependencyType = (typeof dependencyTypes)[number];

/** A link between two tasks of one project, where one waits on the other. */
export type Dependency = {
  id: string;
  /** The id of the task that comes first. */
  predecessor: string;
  /** The id of the task that waits on it. */
  successor: string;
  type: DependencyType;
  /** In whole days. Below 0 it is how many days early the successor may start. */
  delay: number;
};

/** A subtask isn't reviewed on its own. */
export const subtaskStatuses = ["Not Started", "On Going", "Completed", "Paused", "Cancelled"] as const satisfies TaskStatus[];
export type SubtaskStatus = (typeof subtaskStatuses)[number];

/** A part of one task. It has no place in the schedule. */
export type Subtask = {
  id: string;
  title: string;
  status: SubtaskStatus;
  /** A percentage. A Completed subtask is always at 100. */
  progress: number;
  /** The ids of the members it is assigned to, in the order they were. */
  assignees: string[];
  dueDate: string | null;
  /** The day it reached Completed, for as long as it is Completed. */
  actualFinish: string | null;
};

/** What a task's activity comes down to. */
export type ActivitySummary = {
  /** How many notes were posted. */
  notes: number;
  /** The Blocked note that no later note or move to another status has answered yet. */
  blockedBy: string | null;
  /** The day it was last moved to In Review, for as long as it is. */
  inReviewSince: string | null;
  /** The day of the last entry. */
  lastDay: string;
  /** The last entry's id, which tells whether anything was added since. */
  lastEntry: string;
  /** The day the task was added, and who did it, or null when no entry says so. */
  addedOn: string;
  addedBy: Authorship | null;
};

/** Who did something, and the name of the app that did it for them, or null when they did it themselves. */
export type Authorship = { author: Pick<Participant, "name">; app: string | null };

/** One thing that happened to a task. */
export type ActivityEntry = {
  id: string;
  /** Written as YYYY-MM-DD and HH:MM, in the time zone that everyone shares. */
  day: string;
  time: string;
  author: Participant;
  /** The name of the app that did it for the author, or null when they did it themselves. */
  app: string | null;
  project: Pick<Project, "id" | "name">;
  task: Pick<Task, "id" | "title">;
} & (
  | { kind: "note"; text: string; isBlocked: boolean }
  /** What changed, in words that follow the author's name. */
  | { kind: "change"; text: string }
);

/** Some entries, newest first. */
export type ActivityPage = { entries: ActivityEntry[]; hasOlder: boolean };

/** An agent, and what it is working on now or stuck on. */
export type AgentWork = {
  agent: Agent;
  /** The id of the agent in this same list that it reports to. It is null too when it reports to one that isn't in the list. */
  reportsTo: string | null;
  /** Its tasks that are On Going, and those that are blocked in another status before they are over. The blocked ones come first. */
  tasks: (Pick<Task, "id" | "title" | "status"> & {
    project: Pick<Project, "id" | "name">;
    /** What whoever is looking may do in that project. */
    role: Role;
    isBlocked: boolean;
    /** In the order they were added. */
    subtasks: Pick<Subtask, "title" | "status">[];
    lastNote: LastNote | null;
  })[];
  /** How many seconds ago it last did something in a project of whoever is looking, or null when it never did. */
  lastReport: number | null;
  /** The agents it was in touch with a moment ago, each once. The latest comes first. */
  contacts: AgentContact[];
};

/** That an agent handed work to another one, or did something on a task that the other one is on. */
export type AgentContact = {
  kind: "handed over" | "took part";
  /** The id of the other agent, which is in the same list. */
  to: string;
  /** How many seconds ago. */
  age: number;
};

/** The last note of a task, which anyone in its project can have posted. */
export type LastNote = Authorship & {
  text: string;
  /** How many seconds ago it was posted. */
  age: number;
};

/** A repo where a person's own team of agents works, and which of this person's projects that is for, if any. */
export type TeamRepo = { repo: string; project: Pick<Project, "id" | "name"> | null };

/** What a person's own team of agents does on GitHub now. */
export type TeamWork = {
  /** What is claimed. The one that was claimed first comes first. */
  items: (GitHubAddress & TeamRepo & {
    title: string;
    step: Extract<WorkStep["name"], "Design" | "Build" | "Review">;
    /** Whether a design is made or reviewed, and not what is built after it. */
    isDesign: boolean;
    /** Which review this is, or the last one that there was. It is 0 before the first one. */
    round: number;
    /** The number of its pull request, when there is one. */
    pull: number | null;
    /** How many seconds ago it was claimed. */
    age: number;
  })[];
  /** The pull requests that the reviewers are done with and nobody has claimed, so that they wait for the person. */
  waiting: (GitHubAddress & TeamRepo & {
    title: string;
    /** How many seconds ago the reviewers gave their verdict. */
    age: number;
  })[];
  /** The repos that aren't on GitHub, or are private ones that Dandori may not read. */
  missing: string[];
  /** Whether GitHub couldn't be asked about some repo, so that work can be left out. */
  isIncomplete: boolean;
};

/** What the reviewers of a team look at, each on their own. */
export const reviewAxes = ["Standards", "Spec", "Security", "Design"] as const;
export type ReviewAxis = (typeof reviewAxes)[number];

/** A step in the path of a piece of work to the person who merges it. */
export type WorkStep = {
  name: "Design" | "Build" | "Review" | "Your call";
  /** Whether the work is at this step now. That is the last one, or none when the work is over. */
  isCurrent: boolean;
  /**
   * What came of it. Your call was sent back when the person asked for changes. The current step has one only when there is
   * more to say: its review is over but the work isn't handed over yet, the last review before Your call wasn't passed, or
   * nobody has the work, which is not started when nobody had it at all.
   */
  outcome: "done" | "passed" | "sent back" | "not passed" | "merged" | "closed without merging" | "closed" | "unclaimed" | "not started" | null;
  /** The reviews that failed, when it says which. */
  failed: ReviewAxis[];
  /** The number of the pull request that Your call is about. */
  pull: number | null;
  /** How many seconds ago it began. */
  age: number;
};

/** The path of the work that a task is about, as far as the person's own team did it. */
export type WorkPath = {
  /** The issue that the steps are about, or a pull request without one. It is null when nothing is claimed. */
  item: GitHubAddress | null;
  steps: WorkStep[];
  /** The repos of the task's links that aren't on GitHub, or are private ones that Dandori may not read. */
  missing: string[];
};

/** What came of asking for a change: the changed thing, or why it was refused. */
export type Outcome<T> =
  | {
      ok: true;
      value: T;
      /** The id of the activity entry that says what changed, when a command wrote one. It is what undoing the change needs. */
      entry?: string;
    }
  | { ok: false; reason: string };
