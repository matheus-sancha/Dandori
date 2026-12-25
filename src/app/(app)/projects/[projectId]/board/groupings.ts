import { priorities, taskStatuses, type Bucket, type Member, type Outcome, type Priority, type Sprint, type Task } from "@/model";
import { claimTask, setTaskStatus, updateTask } from "../../actions";
import { findAssignable } from "../assignees";
import type { HeldBy } from "../held-by";
import { writeViewAddress, type OpenTaskAddress } from "../task-address";
import type { ProjectView } from "../use-project-tasks";

/** What the Board can have a column for. */
export const groupings = ["status", "bucket", "sprint", "priority", "member"] as const;
export type Grouping = (typeof groupings)[number];

export type BoardColumn = {
  key: string;
  name: string;
  /** The days it stands for, when it is a sprint. */
  days?: Pick<Sprint, "start" | "end">;
  holds: (task: Task) => boolean;
  /** What a card dropped here shows while its move is being saved. */
  shows: Partial<Task>;
  /** Saves such a move. */
  take: (task: Task) => Promise<Outcome<Task>>;
  /** What a task that is added here starts with, or null where none can be added. */
  start: { bucket?: string; sprint?: string; priority?: Priority; assignee?: string } | null;
  /** The bucket it stands for, which the Lead can change. */
  bucket?: Bucket;
  /** Whose tasks it holds. */
  member?: Member;
};

export const readGrouping = (value: unknown): Grouping => groupings.find((grouping) => grouping === value) ?? "status";

/** Where the Board is, with what it is grouped by, whose tasks it shows and the task that is open. */
export const writeBoardAddress = (path: string, { group = "status", ...open }: { group?: Grouping; held?: HeldBy } & OpenTaskAddress) =>
  writeViewAddress(path, { group: group === "status" ? undefined : group, ...open });

export function listColumns(
  grouping: Grouping,
  { buckets, sprints, members, viewer }: Pick<ProjectView, "buckets" | "sprints" | "members" | "viewer">,
): BoardColumn[] {
  if (grouping === "bucket") return [null, ...buckets].map(describeBucket);
  if (grouping === "sprint") return [null, ...sprints].map(describeSprint);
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

const describeSprint = (sprint: Sprint | null): BoardColumn => ({
  key: sprint?.id ?? "none",
  name: sprint?.name ?? "No sprint",
  days: sprint ?? undefined,
  holds: (task) => task.sprint?.id === sprint?.id,
  shows: { sprint },
  take: (task) => updateTask(task, { sprint: sprint?.id ?? null }),
  start: { sprint: sprint?.id },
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
  member: member ?? undefined,
});
