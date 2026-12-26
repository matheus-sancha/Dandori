"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { isMilestone } from "@/model";
import { may } from "@/rights";
import { EmptyState } from "@/ui/empty-state";
import { FlagLabel } from "@/ui/flag-label";
import { ChevronDownIcon, SubtasksIcon } from "@/ui/icons";
import { TaskIcon } from "@/ui/status-icon";
import { RepeatMark } from "@/ui/repeat-mark";
import { Switch } from "@/ui/switch";
import { findAssignees } from "../assignees";
import { NewTask } from "../board/new-task";
import { clickTask } from "../complete";
import { listHeldBy } from "../held-by";
import { NothingHeld } from "../nothing-held";
import { OpenTask } from "../open-task";
import { StatusCircle } from "../status-circle";
import { openInPage } from "../task-address";
import { useProjectTasks, type ProjectView } from "../use-project-tasks";
import { columns, type Row } from "./columns";
import { columnKeys, readShown, writeGridAddress, type ColumnKey, type Shown } from "./grid-address";
import { sortRows } from "./sort-rows";
import styles from "./grid.module.css";

/** All tasks of a project under each other, milestones and Cancelled ones included, sorted by any of their columns. */
export function Grid(view: ProjectView) {
  const { project, members, viewer } = view;
  const projectTasks = useProjectTasks(view);
  const { tasks, dates, flagsOf, move } = projectTasks;
  // What it shows is in the address, so that a link can open it the same way and Back closes the task.
  const pathname = usePathname();
  const shown = readShown(Object.fromEntries(useSearchParams()));
  const show = (change: Partial<Shown>) => window.history.replaceState(null, "", writeGridAddress(pathname, { ...shown, ...change }));

  const openTask = (
    <OpenTask view={view} tasks={projectTasks} writeAddress={(open) => writeGridAddress(pathname, { ...shown, ...open })} />
  );
  if (tasks.length === 0) {
    const canAdd = may(viewer, "add tasks");
    return (
      <>
        {openTask}
        <EmptyState
          icon={<SubtasksIcon />}
          title="No tasks yet"
          action={canAdd && <NewTask projectId={project.id} members={members} start={{}} />}
        >
          {canAdd ? "Add the first one. " : "The project’s members add its tasks. "}
          Every task gets a row here, to compare and sort them.
        </EmptyState>
      </>
    );
  }

  const rows = listHeldBy(shown.held, tasks, members).map(
    (task): Row => ({
      task,
      dates: dates.get(task.id),
      flags: flagsOf(task),
      assignees: findAssignees(task, members),
      reviewer: members.find(({ id }) => id === task.reviewer),
    }),
  );
  if (shown.held && rows.length === 0) {
    return (
      <>
        {openTask}
        <NothingHeld heldBy={shown.held} />
      </>
    );
  }
  const valueOf = shown.sort === "title" ? ({ task }: Row) => task.title : columns[shown.sort].valueOf;
  // A column that is sorted by stays in sight.
  const shownColumns = columnKeys.filter(isAfterTitle).filter((key) => shown.hasAllColumns || !columns[key].isExtra || key === shown.sort);
  const header = (key: ColumnKey, name: string) => {
    const isSorted = key === shown.sort;
    return (
      <th key={key} scope="col" aria-sort={isSorted ? (shown.isReversed ? "descending" : "ascending") : undefined}>
        <button type="button" onClick={() => show({ sort: key, isReversed: isSorted && !shown.isReversed })}>
          {name}
          {isSorted && <ChevronDownIcon />}
        </button>
      </th>
    );
  };
  return (
    <>
      {openTask}
      <div className={styles.tools}>
        <Switch label="All columns" isOn={shown.hasAllColumns} onChange={(hasAllColumns) => show({ hasAllColumns })} />
      </div>
      <div className={styles.grid} role="region" aria-label="Tasks" tabIndex={0}>
        <table>
          <thead>
            <tr>
              {header("title", "Title")}
              {shownColumns.map((key) => header(key, columns[key].name))}
            </tr>
          </thead>
          <tbody>
            {sortRows(rows, valueOf, shown.isReversed).map((row) => {
              const { task, flags } = row;
              const [flag] = flags;
              const address = writeGridAddress(pathname, { ...shown, task: task.id });
              const open = openInPage(address);
              return (
                <tr
                  key={task.id}
                  data-status={task.status}
                  // The link in it does this by itself, also for the keyboard, and the circle does something else.
                  onClick={(event) => {
                    if (!(event.target as Element).closest("a, button")) open(event);
                  }}
                >
                  <th scope="row">
                    <span className={styles.title}>
                      {isMilestone(task) ? (
                        <TaskIcon task={task} />
                      ) : (
                        <span className={styles.circle}>
                          <StatusCircle status={task.status} name={task.title} click={clickTask(task, view, move)} />
                        </span>
                      )}
                      <span>
                        <Link href={address} data-milestone={isMilestone(task)} prefetch={false} onNavigate={open}>
                          {task.title}
                        </Link>
                        {task.repeat && <RepeatMark repeat={task.repeat} />}
                        {flag && <FlagLabel flag={flag} />}
                      </span>
                    </span>
                  </th>
                  {shownColumns.map((key) => {
                    const { valueOf, show } = columns[key];
                    return <td key={key}>{valueOf(row) !== null && show(row)}</td>;
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

const isAfterTitle = (key: ColumnKey): key is Exclude<ColumnKey, "title"> => key !== "title";
