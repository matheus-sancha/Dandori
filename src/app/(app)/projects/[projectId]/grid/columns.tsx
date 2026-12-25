import type { ReactNode } from "react";
import { findLate, type Flag } from "@/flags";
import { isMilestone, priorities, taskStatuses, type Member, type Task } from "@/model";
import { hasStarted, type TaskDates } from "@/schedule";
import { Avatar, nameWithOwner } from "@/ui/avatar";
import { formatDay } from "@/ui/day";
import { PriorityIcon } from "@/ui/priority-icon";
import { ProgressBar } from "@/ui/progress-bar";
import { tagColor } from "@/ui/tag-color";
import type { ColumnKey } from "./grid-address";
import type { SortValue } from "./sort-rows";
import styles from "./grid.module.css";

/** A task with what the Grid says about it. */
export type Row = {
  task: Task;
  /** A Cancelled task has none. */
  dates: TaskDates | undefined;
  /** Most pressing first. */
  flags: Flag[];
  assignees: Member[];
  reviewer: Member | undefined;
};

type Column = {
  name: string;
  /** Shown only with all columns. */
  isExtra?: true;
  /** What it sorts by. An empty cell has null. */
  valueOf: (row: Row) => SortValue;
  /** What its cells show when that isn't null. */
  show: (row: Row) => ReactNode;
};

/** A column that shows a day, or nothing when there is none. */
const dayColumn = (name: string, dayOf: (row: Row) => string | null | undefined): Column => ({
  name,
  valueOf: (row) => dayOf(row) ?? null,
  show: (row) => formatDay(dayOf(row)!),
});

/** Every column but the title, which also opens the task. A new field of a task joins the Grid here and in `columnKeys`. */
export const columns: Record<Exclude<ColumnKey, "title">, Column> = {
  status: { name: "Status", valueOf: ({ task }) => taskStatuses.indexOf(task.status), show: ({ task }) => task.status },
  assignees: {
    name: "Assigned to",
    valueOf: ({ assignees }) => assignees.map(({ name }) => name).join(", ") || null,
    show: ({ assignees }) => <Names members={assignees} />,
  },
  start: dayColumn("Planned start", ({ dates }) => dates?.start),
  finish: {
    ...dayColumn("Planned finish", ({ dates }) => dates?.finish),
    show: ({ dates, flags }) => <span data-late={findLate(flags) !== undefined}>{formatDay(dates!.finish)}</span>,
  },
  progress: {
    name: "Progress",
    valueOf: ({ task }) => (isMilestone(task) ? null : task.progress),
    show: ({ task }) => (
      <span className={styles.progress}>
        <ProgressBar progress={task.progress} />
        {task.progress}%
      </span>
    ),
  },
  bucket: { name: "Bucket", valueOf: ({ task }) => task.bucket?.name ?? null, show: ({ task }) => task.bucket!.name },
  sprint: { name: "Sprint", isExtra: true, valueOf: ({ task }) => task.sprint?.start ?? null, show: ({ task }) => task.sprint!.name },
  priority: {
    name: "Priority",
    isExtra: true,
    valueOf: ({ task }) => (isMilestone(task) ? null : priorities.indexOf(task.priority)),
    show: ({ task }) => (
      <span className={styles.pictured}>
        <PriorityIcon priority={task.priority} />
        {task.priority}
      </span>
    ),
  },
  duration: {
    name: "Duration",
    isExtra: true,
    valueOf: ({ task }) => (isMilestone(task) ? null : task.duration),
    show: ({ task }) => (task.duration === 1 ? "1 day" : `${task.duration} days`),
  },
  "earliest-start": { ...dayColumn("Earliest start", ({ task }) => task.earliestStart), isExtra: true },
  deadline: { ...dayColumn("Deadline", ({ task }) => task.deadline), isExtra: true },
  reviewer: {
    name: "Reviewer",
    isExtra: true,
    valueOf: ({ reviewer }) => reviewer?.name ?? null,
    show: ({ reviewer }) => <Names members={[reviewer!]} />,
  },
  tags: {
    name: "Tags",
    isExtra: true,
    valueOf: ({ task }) => task.tags.map(({ name }) => name).join(", ") || null,
    show: ({ task }) => (
      <span className={styles.tags}>
        {task.tags.map(({ id, name, color }) => (
          <span key={id} style={tagColor(color)}>
            {name}
          </span>
        ))}
      </span>
    ),
  },
  "actual-start": { ...dayColumn("Actual start", ({ task }) => (hasStarted(task) ? task.actualStart : null)), isExtra: true },
  "actual-finish": { ...dayColumn("Actual finish", ({ task }) => task.actualFinish), isExtra: true },
};

const Names = ({ members }: { members: Member[] }) => (
  <span className={styles.pictured} title={members.map(nameWithOwner).join(", ")}>
    {members.map((member) => (
      <Avatar key={member.id} who={member} small />
    ))}
    <span>{members.map(({ name }) => name).join(", ")}</span>
  </span>
);
