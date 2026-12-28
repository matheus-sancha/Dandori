"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { describeWait, findLate, type Flag } from "@/flags";
import { isMilestone, type Member, type Subtask, type Task } from "@/model";
import { may, mayReview, mayTake } from "@/rights";
import { findMissedDay, type TaskDates } from "@/schedule";
import { listCountedSubtasks, listOpenSubtasks } from "@/subtasks";
import { Avatar } from "@/ui/avatar";
import { formatDay, formatPeriod } from "@/ui/day";
import { FlagLabel } from "@/ui/flag-label";
import {
  AttachIcon,
  CalendarCheckmarkIcon,
  CalendarClockIcon,
  CalendarIcon,
  ChevronRightIcon,
  CommentIcon,
  MoreIcon,
  SubtasksIcon,
} from "@/ui/icons";
import { Picker } from "@/ui/picker";
import { PriorityIcon } from "@/ui/priority-icon";
import { RepeatMark } from "@/ui/repeat-mark";
import { tagColor } from "@/ui/tag-color";
import { findAssignees } from "../assignees";
import { clickOpenSubtask, clickTask, type CircleClick } from "../complete";
import { listHeldBy, readHeldBy } from "../held-by";
import { NothingHeld } from "../nothing-held";
import { OpenTask } from "../open-task";
import { People } from "../people";
import { CircleOverLink, circleScope, CircleSpot } from "../status-circle";
import { openInPage } from "../task-address";
import { useProjectTasks, type ProjectView } from "../use-project-tasks";
import { BucketDialog, NewBucket } from "./buckets";
import {
  groupings,
  listColumns,
  readGrouping,
  writeBoardAddress,
  type BoardColumn,
  type Grouping,
} from "./groupings";
import { NewTask } from "./new-task";
import styles from "./board.module.css";

/** A project's tasks as cards, with a column per status, bucket, sprint or member. Dragging a card to another column changes that. */
export function Board(view: ProjectView) {
  const { project, buckets, sprints, members, viewer } = view;
  const projectTasks = useProjectTasks(view);
  const { dates, activityOf, flagsOf, move } = projectTasks;
  /** The card being dragged, and the key of the column it comes from. */
  const [dragged, setDragged] = useState<{ task: Task; from: string } | null>(null);
  const [openBucketId, setOpenBucketId] = useState<string | null>(null);

  // The grouping and the open task are in the address, so that a link can open them and Back closes the task.
  const pathname = usePathname();
  const query = useSearchParams();
  const grouping = readGrouping(query.get("group"));
  const held = readHeldBy(query.get("held"));
  // A milestone isn't work that someone moves along.
  const tasks = listHeldBy(held, projectTasks.tasks, members).filter((task) => !isMilestone(task));
  const columns = listColumns(grouping, view);
  const canManage = may(viewer, "manage the project");
  const openBucket = buckets.find(({ id }) => id === openBucketId);

  return (
    <>
      <OpenTask view={view} tasks={projectTasks} writeAddress={(open) => writeBoardAddress(pathname, { group: grouping, held, ...open })} />
      <div className={styles.grouping}>
        <Picker
          label="Group by"
          value={grouping}
          onChange={(event) => {
            const group = event.target.value as Grouping;
            window.history.replaceState(null, "", writeBoardAddress(pathname, { group, held }));
          }}
        >
          {groupings.map((grouping) => (
            <option key={grouping} value={grouping}>
              {groupingNames[grouping]}
            </option>
          ))}
        </Picker>
        {grouping === "sprint" && may(viewer, "change the plan") && (
          <Link href={`/projects/${project.id}/settings`}>{sprints.length > 0 ? "Change the sprints" : "Add a sprint"}</Link>
        )}
      </div>
      {held && tasks.length === 0 ? (
        <NothingHeld heldBy={held} />
      ) : (
        <div className={styles.board}>
          {columns.map((column) => (
            <Column
              key={column.key}
              name={column.name}
              days={column.days}
              member={column.member}
              menu={
                canManage &&
                column.bucket && (
                  <button
                    type="button"
                    className={styles.menu}
                    aria-label={`Change the bucket ${column.name}`}
                    onClick={() => setOpenBucketId(column.key)}
                  >
                    <MoreIcon />
                  </button>
                )
              }
              tasks={tasks.filter(column.holds)}
              // Another column can hold the task too, and dropping it there has to say why it can't move.
              canDrop={dragged !== null && dragged.from !== column.key}
              onDrop={() => {
                if (dragged) move(dragged.task, column.shows, column.take);
                // The card leaves its column at once, and then Chrome doesn't say that the drag ended.
                setDragged(null);
              }}
              cardOf={(task) => (
                <Card
                  key={task.id}
                  task={task}
                  address={writeBoardAddress(pathname, { group: grouping, held, task: task.id })}
                  dates={dates.get(task.id)}
                  assignees={findAssignees(task, members)}
                  notes={activityOf(task).notes}
                  wait={task.status === "In Review" ? describeWait(activityOf(task).inReviewSince, view.today) : null}
                  flags={flagsOf(task)}
                  click={clickTask(task, view, move)}
                  clickSubtask={(subtask) => clickOpenSubtask(task, subtask, viewer, move)}
                  canMove={canMove(task, grouping, viewer)}
                  onDrag={(isDragged) => setDragged(isDragged ? { task, from: column.key } : null)}
                />
              )}
            >
              {/* A task that is added starts without anyone in most columns, and would be gone at once. */}
              {!held && column.start && may(viewer, "add tasks") && (
                <NewTask projectId={project.id} members={members} start={column.start} />
              )}
            </Column>
          ))}
          {grouping === "bucket" && canManage && <NewBucket projectId={project.id} />}
        </div>
      )}
      {openBucket && (
        // Outside the columns, because Chrome lets go of an open dialog that moves along with its column.
        <BucketDialog
          key={openBucket.id}
          projectId={project.id}
          bucket={openBucket}
          position={buckets.indexOf(openBucket) + 1}
          isLast={openBucket === buckets.at(-1)}
          onClose={() => setOpenBucketId(null)}
        />
      )}
    </>
  );
}

const groupingNames: Record<Grouping, string> = { status: "Status", bucket: "Bucket", sprint: "Sprint", priority: "Priority", member: "Member" };

/**
 * With a column per member, whoever may take a free task can also drag it to themselves. With one per status, a reviewer
 * approves a task by dragging it.
 */
const canMove = (task: Task, grouping: Grouping, viewer: Member) =>
  may(viewer, "change a task", task) ||
  (grouping === "status" && mayReview(viewer, task)) ||
  (grouping === "member" && mayTake(viewer, task));

type ColumnProps = {
  name: string;
  days: BoardColumn["days"];
  /** Whose tasks it holds, when it is about someone. */
  member?: Member;
  /** What can be done with the column itself. */
  menu: React.ReactNode;
  tasks: Task[];
  canDrop: boolean;
  onDrop: () => void;
  cardOf: (task: Task) => React.ReactNode;
  children: React.ReactNode;
};

function Column({ name, days, member, menu, tasks, canDrop, onDrop, cardOf, children }: ColumnProps) {
  const [isOver, setIsOver] = useState(false);
  const completed = tasks.filter(({ status }) => status === "Completed");
  return (
    <section
      className={styles.column}
      aria-label={name}
      data-over={canDrop && isOver}
      onDragOver={(event) => {
        if (!canDrop) return;
        event.preventDefault();
        setIsOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setIsOver(false);
        onDrop();
      }}
    >
      <header>
        {member && <Avatar who={member} small />}
        <h2>{name}</h2>
        {tasks.length > 0 && <span className={styles.count}>{tasks.length}</span>}
        {menu}
      </header>
      {days && <p className={styles.days}>{formatPeriod(days.start, days.end)}</p>}
      {children}
      {tasks.filter((task) => !completed.includes(task)).map(cardOf)}
      {completed.length > 0 && (
        <details className={styles.fold}>
          <summary>
            <ChevronRightIcon />
            Completed tasks
          </summary>
          {completed.map(cardOf)}
        </details>
      )}
    </section>
  );
}

type CardProps = {
  task: Task;
  /** The Board with this task open. */
  address: string;
  /** A Cancelled task has none. */
  dates?: TaskDates;
  assignees: Member[];
  /** How many notes were posted on it. */
  notes: number;
  /** How long it has been In Review, in words. */
  wait: string | null;
  /** Most pressing first. The card shows that one. */
  flags: Flag[];
  /** What a click on its circle does, and on that of one of its open subtasks. */
  click: CircleClick | null;
  clickSubtask: (subtask: Subtask) => CircleClick | null;
  canMove: boolean;
  /** The card is being dragged, or no longer is. */
  onDrag: (isDragged: boolean) => void;
};

type DateMeaning = "deadline" | "planned" | "finished";

const dateNames: Record<DateMeaning, string> = { deadline: "Deadline", planned: "Planned finish", finished: "Finished" };

const dateIcons: Record<DateMeaning, React.ReactNode> = {
  deadline: <CalendarIcon />,
  planned: <CalendarClockIcon />,
  finished: <CalendarCheckmarkIcon />,
};

/** The one date on a card: the day the task finished, else its deadline, else the day it is planned to finish. */
function findCardDate({ status, deadline, actualFinish }: Task, dates: TaskDates, flags: Flag[]): { means: DateMeaning; day: string; isLate: boolean } {
  if (actualFinish) return { means: "finished", day: actualFinish, isLate: false };
  // A task can also be late for its sprint, and that says nothing about its deadline.
  if (deadline) return { means: "deadline", day: deadline, isLate: status !== "Completed" && findMissedDay(dates, [deadline]) !== null };
  return { means: "planned", day: dates.finish, isLate: findLate(flags) !== undefined };
}

/** How many subtasks a card names. */
const mostSubtasks = 3;

function Card({ task, address, dates, assignees, notes, wait, flags, click, clickSubtask, canMove, onDrag }: CardProps) {
  const [flag] = flags;
  const open = listOpenSubtasks(task);
  const named = open.slice(0, mostSubtasks).map((subtask) => ({ subtask, click: clickSubtask(subtask) }));
  const date = dates && findCardDate(task, dates, flags);
  return (
    <div className={circleScope}>
      <Link
        href={address}
        prefetch={false}
        className={styles.card}
        data-status={task.status}
        // A link can be dragged unless it says otherwise.
        draggable={canMove}
        onDragStart={() => onDrag(true)}
        onDragEnd={() => onDrag(false)}
        onNavigate={openInPage(address)}
      >
        {task.tags.length > 0 && (
          <span className={styles.tags}>
            {task.tags.map(({ id, name, color }) => (
              <span key={id} style={tagColor(color)}>{name}</span>
            ))}
          </span>
        )}
        <span className={styles.body}>
          <CircleSpot id={task.id} status={task.status} click={click} />
          <span>
            <span className={styles.title}>{task.title}</span>
            {flag && (
              <span className={styles.flag}>
                <FlagLabel flag={flag} />
              </span>
            )}
            {wait && <span className={styles.wait}>{wait}</span>}
            <span className={styles.facts}>
              <span>{task.duration === 1 ? "1 day" : `${task.duration} days`}</span>
              {task.status !== "Completed" && task.progress > 0 && <span>{task.progress}%</span>}
              {task.repeat && <RepeatMark repeat={task.repeat} />}
              <SubtaskCount task={task} />
              <FileCount count={task.attachments.length} />
              <NoteCount count={notes} />
            </span>
            {open.length > 0 && (
              <span className={styles.subtasks}>
                {named.map(({ subtask, click }) => (
                  <span key={subtask.id}>
                    <CircleSpot id={subtask.id} status={subtask.status} click={click} />
                    {subtask.title}
                  </span>
                ))}
                {open.length > mostSubtasks && <span>+{open.length - mostSubtasks} more</span>}
              </span>
            )}
          </span>
        </span>
        <span className={styles.footer}>
          {(task.priority === "Urgent" || task.priority === "Important") && (
            <span role="img" aria-label={task.priority} title={task.priority}>
              <PriorityIcon priority={task.priority} />
            </span>
          )}
          {date && (
            <span className={styles.date} data-means={date.means} data-late={date.isLate}>
              <span role="img" aria-label={dateNames[date.means]} title={dateNames[date.means]}>
                {dateIcons[date.means]}
              </span>
              {formatDay(date.day)}
            </span>
          )}
          <People assignees={assignees} />
        </span>
      </Link>
      <CircleOverLink id={task.id} status={task.status} name={task.title} click={click} />
      {named.map(({ subtask, click }) => (
        <CircleOverLink key={subtask.id} id={subtask.id} status={subtask.status} name={subtask.title} click={click} small />
      ))}
    </div>
  );
}

function SubtaskCount({ task }: { task: Task }) {
  const counted = listCountedSubtasks(task);
  const done = counted.length - listOpenSubtasks(task).length;
  const label = `${done} of ${counted.length} subtasks completed`;
  return (
    counted.length > 0 && (
      <span className={styles.fact} role="img" aria-label={label} title={label}>
        <SubtasksIcon />
        {done}/{counted.length}
      </span>
    )
  );
}

function FileCount({ count }: { count: number }) {
  const label = count === 1 ? "1 file" : `${count} files`;
  return (
    count > 0 && (
      <span className={styles.fact} role="img" aria-label={label} title={label}>
        <AttachIcon />
        {count}
      </span>
    )
  );
}

function NoteCount({ count }: { count: number }) {
  const label = count === 1 ? "1 note posted" : `${count} notes posted`;
  return (
    count > 0 && (
      <span className={styles.fact} role="img" aria-label={label} title={label}>
        <CommentIcon />
        {count}
      </span>
    )
  );
}
