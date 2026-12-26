import type { Flag } from "@/flags";
import { isMilestone, type Dependency, type Member, type Project, type Task } from "@/model";
import { workOutTasks, type TasksOfProject } from "@/project-tasks";
import { mayReview, mayTake } from "@/rights";
import { addDays, hasStarted, type TaskDates } from "@/schedule";
import { listCountedSubtasks, listOpenSubtasks } from "@/subtasks";
import { formatDay, nameDay } from "@/ui/day";

/** In the order they are shown. A task is in the first one that fits. */
export const briefGroups = [
  "Needs you",
  "In progress",
  "Up next",
  "Waiting on others",
  "Free to pick up",
  "Later",
  "Finished lately",
] as const;
export type BriefGroup = (typeof briefGroups)[number];

export type BriefItem = {
  group: BriefGroup;
  task: Task;
  project: Project;
  /** Why it is there or what comes next for it, in one line. */
  why: string;
  /** The day it finished, or is planned to. */
  finish: string;
};

/** One of someone's projects, and who they are in it. */
export type BriefProject = TasksOfProject & { viewer: Member };

/** How many days ahead Up next looks, and how many Finished lately looks back. */
const daysAhead = 14;
const daysBack = 14;

/** Where a task goes. What has a lower rank comes first in its group, and then what has an earlier day. */
type Place = Pick<BriefItem, "group" | "why"> & { rank?: number; day?: string };

/** What someone has to do in all their projects, by group, with the most pressing first. */
export function listBrief(projects: BriefProject[], today: string): BriefItem[] {
  return projects
    .flatMap((plan) => {
      const { dates, activityOf, flagsOf } = workOutTasks(plan, today);
      const byId = new Map(plan.tasks.map((task) => [task.id, task]));
      const linksInto = Map.groupBy(plan.dependencies, ({ successor }) => successor);
      return plan.tasks.flatMap((task) => {
        const planned = dates.get(task.id);
        // Nobody works on a milestone, and only a Cancelled task has no dates.
        if (isMilestone(task) || !planned) return [];
        const place =
          placeNeed(needsInBrief, task, plan, flagsOf(task), activityOf(task).blockedBy) ??
          (task.assignees.includes(plan.viewer.id)
            ? placeOwn(task, planned, plan.members, linksInto.get(task.id) ?? [], byId, today)
            : placeFree(task, plan.viewer, activityOf(task).addedBy?.author.name));
        return place ? [{ rank: 0, day: planned.finish, ...place, task, project: plan.project, finish: planned.finish }] : [];
      });
    })
    .sort(
      (a, b) =>
        briefGroups.indexOf(a.group) - briefGroups.indexOf(b.group) ||
        a.rank - b.rank ||
        (a.group === "Finished lately" ? compareDays(b.day, a.day) : compareDays(a.day, b.day)),
    )
    .map(({ group, task, project, why, finish }) => ({ group, task, project, why, finish }));
}

export const isNeed = ({ group }: BriefItem) => group === "Needs you";

/** Something that the daily email tells someone about. */
export type WaitingItem = Omit<BriefItem, "group"> & {
  need: Need;
  /** Says that it is late and for what, or null when it isn't. */
  late: string | null;
};

/** What the daily email tells someone about: what waits for them, or for the Lead to step in. Each task is there once. */
export function listWaiting(projects: BriefProject[], today: string): WaitingItem[] {
  return projects
    .flatMap((plan) => {
      const { dates, activityOf, flagsOf } = workOutTasks(plan, today);
      return plan.tasks.flatMap((task) => {
        const planned = dates.get(task.id);
        if (isMilestone(task) || !planned) return [];
        const flags = flagsOf(task);
        const place = placeNeed(needsInEmail, task, plan, flags, activityOf(task).blockedBy);
        if (!place) return [];
        const late = flags.find(({ name }) => name === "Late")?.label ?? null;
        return [{ need: needs[place.rank]!, task, project: plan.project, why: place.why, finish: planned.finish, late }];
      });
    })
    .sort((a, b) => needs.indexOf(a.need) - needs.indexOf(b.need) || compareDays(a.finish, b.finish));
}

/** What can make a task wait for someone, the most pressing first. */
const needs = ["In Review", "Blocked", "Blocked for others", "Quiet", "Needs reviewer", "Unplaced"] as const;
type Need = (typeof needs)[number];
const needsInBrief: Need[] = ["In Review", "Blocked", "Quiet", "Needs reviewer", "Unplaced"];
const needsInEmail: Need[] = ["In Review", "Blocked", "Blocked for others", "Needs reviewer"];

/** Why a task waits for this member, as the first of these needs that it has, or null when it has none of them. */
function placeNeed(among: Need[], task: Task, plan: BriefProject, flags: Flag[], blockedBy: string | null) {
  const reasons = explainNeeds(task, plan, flags, blockedBy);
  const need = among.find((need) => reasons[need] !== undefined);
  return need ? { group: "Needs you" as const, rank: needs.indexOf(need), why: reasons[need]! } : null;
}

/** Everything about a task that waits for this member, in words. What is Completed waits for nobody. */
function explainNeeds(task: Task, { members, viewer }: BriefProject, flags: Flag[], blockedBy: string | null): Partial<Record<Need, string>> {
  if (task.status === "Completed") return {};
  const reasons: Partial<Record<Need, string>> = {};
  const find = (name: Flag["name"]) => flags.find((flag) => flag.name === name);
  const holders = members.filter(({ id }) => task.assignees.includes(id));
  const are = holders.length === 1 ? "is" : "are";

  if (mayReview(viewer, task)) {
    reasons["In Review"] = holders.length === 0 ? "Waiting for your review" : `${listNames(holders)} ${are} waiting for your review`;
  }
  if (task.assignees.includes(viewer.id)) {
    if (find("Blocked")) reasons.Blocked = `Blocked: ${blockedBy}`;
    const quiet = find("Quiet");
    if (quiet) reasons.Quiet = `${quiet.label}, post a note`;
  }
  if (viewer.role === "Lead") {
    if (find("Blocked")) reasons["Blocked for others"] = holders.length === 0 ? `Blocked: ${blockedBy}` : `${listNames(holders)} ${are} blocked: ${blockedBy}`;
    if (find("Needs reviewer")) reasons["Needs reviewer"] = `Pick a reviewer for the work of ${listNames(holders.filter(({ kind }) => kind === "agent"))}`;
    if (find("Unplaced")) reasons.Unplaced = "Not linked to the plan yet";
  }
  return reasons;
}

/** A task that is assigned to them, apart from what needs them. */
function placeOwn(
  task: Task,
  { start }: TaskDates,
  members: Member[],
  linksInto: Dependency[],
  tasks: Map<string, Task>,
  today: string,
): Place | null {
  switch (task.status) {
    case "On Going":
    case "Paused":
      return { group: "In progress", why: task.status === "Paused" ? `Paused. ${describeRest(task)}` : describeRest(task) };
    case "In Review": {
      const reviewer = members.find(({ id }) => id === task.reviewer);
      return { group: "Waiting on others", why: reviewer ? `${reviewer.name} is reviewing it` : "In review, without a reviewer" };
    }
    case "Not Started":
      return { group: start <= addDays(today, daysAhead) ? "Up next" : "Later", why: describeStart(start, linksInto, tasks, today), day: start };
    case "Completed": {
      const finished = task.actualFinish;
      if (!finished || finished <= addDays(today, -daysBack)) return null;
      return { group: "Finished lately", why: `Finished ${nameDay(finished, today).toLowerCase()}` };
    }
    default:
      return null;
  }
}

/** What is still to be done of a task that someone is working on. */
function describeRest(task: Task): string {
  const [next] = listOpenSubtasks(task);
  if (next) return `Next: ${next.title}`;
  return listCountedSubtasks(task).length > 0 ? "All subtasks done" : `${task.progress}% done`;
}

/** What a task that hasn't started waits for. */
function describeStart(start: string, linksInto: Dependency[], tasks: Map<string, Task>, today: string): string {
  const waitsFor = linksInto.flatMap(({ predecessor, type }) => {
    const first = tasks.get(predecessor);
    if (!first || first.status === "Completed" || first.status === "Cancelled") return [];
    // A link can let a task start some days before the other one finishes.
    return (type === "Start to Start" ? !hasStarted(first) : start > today) ? [first.title] : [];
  });
  if (waitsFor.length > 0) return `Waits for ${words.format(waitsFor)}`;
  return start > today ? `Can start on ${formatDay(start)}` : "Ready to start";
}

/** A task that this member could take, unless it is already with its reviewer or done. */
function placeFree(task: Task, viewer: Member, addedBy: string | undefined): Place | null {
  if (!mayTake(viewer, task) || task.status === "In Review" || task.status === "Completed") return null;
  const days = task.duration === 1 ? "1 day" : `${task.duration} days`;
  return { group: "Free to pick up", why: addedBy ? `${days}, added by ${addedBy}` : days };
}

const words = new Intl.ListFormat("en-GB");
const listNames = (members: Member[]) => words.format(members.map(({ name }) => name));
const compareDays = (a: string, b: string) => (a < b ? -1 : Number(a > b));
