import { priorities, taskStatuses, type Bucket, type Member, type Outcome, type Priority, type Task } from "@/model";
import { claimTask, setTaskStatus, updateTask } from "../../actions";
import { findAssignable } from "../assignees";

/** What the Board can have a column for. */
export const groupings = ["status", "bucket", "priority", "member"] as const;
export type Grouping = (typeof groupings)[number];

export type BoardColumn = {
  key: string;
  name: string;
  holds: (task: Task) => boolean;
  /** What a card dropped here shows while its move is being saved. */
  shows: Partial<Task>;
  /** Saves such a move. */
  take: (task: Task) => Promise<Outcome<Task>>;
  /** What a task that is added here starts with, or null where none can be added. */
  start: { bucket?: string; priority?: Priority; assignee?: string } | null;
  /** The bucket it stands for, which the Lead can change. */
  bucket?: Bucket;
};

export const readGrouping = (value: unknown): Grouping => groupings.find((grouping) => grouping === value) ?? "status";

/** The two sides of an open task. */
export type TaskTab = "details" | "activity";
export const readTaskTab = (value: unknown): TaskTab => (value === "activity" ? value : "details");

/** Where the Board is, with what it is grouped by, the task that is open and which side of it. */
export function writeBoardAddress(path: string, { group = "status", task, tab }: { group?: Grouping; task?: string; tab?: TaskTab }) {
  const query = new URLSearchParams({
    ...(group !== "status" && { group }),
    ...(task && { task }),
    ...(task && tab === "activity" && { tab }),
  });
  return query.size > 0 ? `${path}?${query}` : path;
}

/** Opens an address of this same page when its link is clicked. What it shows is already here, so nothing is fetched. */
export const openInPage = (address: string) => (event: { preventDefault: () => void }) => {
  event.preventDefault();
  window.history.pushState(null, "", address);
};

export function listColumns(grouping: Grouping, buckets: Bucket[], members: Member[], viewer: Member): BoardColumn[] {
  if (grouping === "bucket") return [null, ...buckets].map(describeBucket);
  if (grouping === "priority") return priorities.map(describePriority);
  if (grouping === "member") return [null, ...findAssignable(members)].map((member) => describeMember(member, viewer));
  return taskStatuses.map((status) => ({
    key: status,
    name: status,
    holds: (task) => task.status === status,
    shows: { status },
    take: (task) => setTaskStatus(task, status),
    start: status === "Not Started" ? {} : null,
  }));
}

const describeBucket = (bucket: Bucket | null): BoardColumn => ({
  key: bucket?.id ?? "none",
  name: bucket?.name ?? "No bucket",
  holds: (task) => task.bucket?.id === bucket?.id,
  shows: { bucket },
  take: (task) => updateTask(task, { bucket: bucket?.id ?? null }),
  start: { bucket: bucket?.id },
  bucket: bucket ?? undefined,
});

const describePriority = (priority: Priority): BoardColumn => ({
  key: priority,
  name: priority,
  holds: (task) => task.priority === priority,
  shows: { priority },
  take: (task) => updateTask(task, { priority }),
  start: { priority },
});

/** A task of several members is in the column of each. */
const describeMember = (member: Member | null, viewer: Member): BoardColumn => ({
  key: member?.id ?? "nobody",
  name: member?.name ?? "Not assigned",
  holds: (task) => (member ? task.assignees.includes(member.id) : task.assignees.length === 0),
  shows: { assignees: member ? [member.id] : [] },
  take: async (task) => {
    if (task.assignees.length > 1) {
      return { ok: false, reason: "Several people hold this task, so it can't be moved to one of them. Open it to change who does." };
    }
    if (task.assignees.length === 0 && member?.id === viewer.id) return claimTask(task);
    return updateTask(task, { assign: member ? [member.id] : [], unassign: task.assignees });
  },
  start: { assignee: member?.id },
});
