"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffectEvent, useLayoutEffect, useRef } from "react";
import type { Flag } from "@/flags";
import { isMilestone, type Member, type Task } from "@/model";
import { findCriticalPath, type TaskDates } from "@/schedule";
import { ButtonLink } from "@/ui/button";
import { formatDay } from "@/ui/day";
import { EmptyState } from "@/ui/empty-state";
import { CalendarIcon } from "@/ui/icons";
import { TaskIcon } from "@/ui/status-icon";
import { findAssignees } from "../assignees";
import { OpenTask } from "../open-task";
import { People } from "../people";
import { openInPage } from "../task-address";
import { useProjectTasks, type ProjectView } from "../use-project-tasks";
import { readShown, writeGanttAddress, type Shown } from "./gantt-address";
import { LinkLines } from "./link-lines";
import { barHeight, milestoneWidth, rowHeight, type Bar } from "./link-path";
import { layOutTimeLine, zooms, type Zoom } from "./time-line";
import styles from "./gantt.module.css";

/** A project's tasks as bars on a time line, and its milestones as diamonds, in the order they start, with the links between them. */
export function Gantt(view: ProjectView) {
  const { project, dependencies, members, today } = view;
  const projectTasks = useProjectTasks(view);
  const { tasks, dates, flagsOf } = projectTasks;
  // What it shows is in the address, so that a link can open it the same way and Back closes the task.
  const pathname = usePathname();
  const shown = readShown(Object.fromEntries(useSearchParams()));

  const path = findCriticalPath(tasks, dependencies, dates);
  // A Cancelled task has no dates, and isn't drawn.
  const rows = tasks
    .flatMap((task) => {
      const planned = dates.get(task.id);
      return planned ? [{ task, dates: planned }] : [];
    })
    .sort(
      (a, b) =>
        compare(a.dates.start, b.dates.start) ||
        compare(a.dates.finish, b.dates.finish) ||
        // A milestone comes after the tasks of that day, which may lead to it.
        Number(isMilestone(a.task)) - Number(isMilestone(b.task)),
    );
  const criticalLinks = shown.hasCriticalPath ? path.links : new Set<string>();

  const openTask = (
    <OpenTask view={view} tasks={projectTasks} writeAddress={(open) => writeGanttAddress(pathname, { ...shown, ...open })} />
  );
  if (rows.length === 0) {
    return (
      <>
        {openTask}
        <EmptyState
          icon={<CalendarIcon />}
          title="Nothing to draw yet"
          action={<ButtonLink href={`/projects/${project.id}/board`}>Go to the Board</ButtonLink>}
        >
          Add tasks on the Board, and they show up here as bars. Link them in their details to plan one after the other.
          {tasks.length > 0 && " Cancelled tasks aren’t drawn."}
        </EmptyState>
      </>
    );
  }
  return (
    <>
      {openTask}
      <Tools shown={shown} onChange={(change) => window.history.replaceState(null, "", writeGanttAddress(pathname, { ...shown, ...change }))} />
      <Chart
        rows={rows.map(({ task, dates }) => {
          const late = flagsOf(task).find(({ name }) => name === "Late");
          return {
            task,
            dates,
            assignees: findAssignees(task, members),
            address: writeGanttAddress(pathname, { ...shown, task: task.id }),
            description: describe(task, dates, path.slack.get(task.id), late),
            isCritical: shown.hasCriticalPath && path.slack.get(task.id) === 0,
            isLate: late !== undefined,
          };
        })}
        links={shown.hasAllLinks ? dependencies : dependencies.filter(({ id }) => criticalLinks.has(id))}
        criticalLinks={criticalLinks}
        zoom={shown.zoom}
        today={today}
      />
      <Legend hasCriticalPath={shown.hasCriticalPath} />
    </>
  );
}

const compare = (a: string, b: string) => (a < b ? -1 : Number(a > b));

/** What a bar or a diamond says when you point at it. */
function describe(task: Task, { start, finish }: TaskDates, slack: number | undefined, late: Flag | undefined): string {
  const { status, progress } = task;
  const days = start === finish ? formatDay(start) : `${formatDay(start)} to ${formatDay(finish)}`;
  const milestoneStatus = status === "Completed" ? "milestone reached" : "milestone not reached yet";
  const facts = [days, isMilestone(task) ? milestoneStatus : status];
  if (status !== "Completed" && progress > 0) facts.push(`${progress}% done`);
  if (late) facts.push(late.label.toLowerCase());
  if (slack === 0) facts.push("no slack, so a delay moves the end of the project");
  else if (slack !== undefined) facts.push(slack === 1 ? "1 day of slack" : `${slack} days of slack`);
  return facts.join(", ");
}

const zoomNames: Record<Zoom, string> = { day: "Days", week: "Weeks", month: "Months" };

function Tools({ shown, onChange }: { shown: Shown; onChange: (change: Partial<Shown>) => void }) {
  return (
    <div className={styles.tools}>
      <label>
        <input
          type="checkbox"
          role="switch"
          checked={shown.hasCriticalPath}
          onChange={({ target }) => onChange({ hasCriticalPath: target.checked })}
        />
        Critical path
      </label>
      <label>
        <input type="checkbox" role="switch" checked={shown.hasAllLinks} onChange={({ target }) => onChange({ hasAllLinks: target.checked })} />
        All links
      </label>
      <div className={styles.zooms} role="group" aria-label="Show the time line in">
        {zooms.map((zoom) => (
          <button key={zoom} type="button" aria-pressed={shown.zoom === zoom} onClick={() => onChange({ zoom })}>
            {zoomNames[zoom]}
          </button>
        ))}
      </div>
    </div>
  );
}

type Row = {
  task: Task;
  dates: TaskDates;
  assignees: Member[];
  /** The Gantt with this task open. */
  address: string;
  description: string;
  isCritical: boolean;
  isLate: boolean;
};

type ChartProps = {
  rows: Row[];
  links: Parameters<typeof LinkLines>[0]["links"];
  criticalLinks: Set<string>;
  zoom: Zoom;
  today: string;
};

function Chart({ rows, links, criticalLinks, zoom, today }: ChartProps) {
  const chart = useRef<HTMLDivElement>(null);
  const { columns, width, dayWidth, place, hasToday } = layOutTimeLine(rows.map(({ dates }) => dates), zoom, today);
  const now = place(today) + dayWidth / 2;
  const bars = new Map(
    rows.map(({ task, dates }, row): [string, Bar] => {
      if (!isMilestone(task)) return [task.id, { left: place(dates.start), right: place(dates.finish) + dayWidth, row }];
      const middle = place(dates.finish) + dayWidth / 2;
      return [task.id, { left: middle - milestoneWidth / 2, right: middle + milestoneWidth / 2, row }];
    }),
  );

  // It opens on what goes on now, and only another zoom brings it back there.
  const goToToday = useEffectEvent(() => {
    const { clientWidth } = chart.current!;
    chart.current!.scrollLeft = hasToday ? now - clientWidth / 4 : 0;
  });
  useLayoutEffect(() => goToToday(), [zoom]);

  return (
    <div ref={chart} className={styles.chart}>
      <div className={styles.header} aria-hidden="true">
        <span className={styles.name} />
        <span className={styles.time} style={{ width }}>
          {columns.map(({ day, label, left, isCurrent }) => (
            <span key={day} className={styles.column} data-current={isCurrent} style={{ left }}>
              {label}
            </span>
          ))}
        </span>
      </div>
      <div className={styles.body}>
        <div className={styles.lines}>
          {columns.map(({ day, left }) => (
            <span key={day} className={styles.line} style={{ left }} />
          ))}
          {hasToday && <span className={styles.today} role="img" aria-label={`Today, ${formatDay(today)}`} style={{ left: now }} />}
        </div>
        <ul>
          {rows.map(({ task, dates, assignees, address, description, isCritical, isLate }) => {
            const { left, right } = bars.get(task.id)!;
            return (
              <li key={task.id}>
                <Link href={address} prefetch={false} className={styles.row} style={{ height: rowHeight }} onNavigate={openInPage(address)}>
                  <span className={styles.name} data-milestone={isMilestone(task)}>
                    <TaskIcon task={task} />
                    <span className={styles.title}>{task.title}</span>
                    {!isMilestone(task) && <People assignees={assignees} />}
                  </span>
                  <span className={styles.time} style={{ width }}>
                    {isMilestone(task) ? (
                      <>
                        <span
                          className={styles.diamond}
                          role="img"
                          aria-label={description}
                          title={description}
                          data-critical={isCritical}
                          style={{ left, width: right - left, top: (rowHeight - milestoneWidth) / 2, height: milestoneWidth }}
                        />
                        <span className={styles.date} data-late={isLate} style={{ left: right + milestoneWidth }}>
                          {formatDay(dates.finish)}
                        </span>
                      </>
                    ) : (
                      <span
                        className={styles.bar}
                        role="img"
                        aria-label={description}
                        title={description}
                        data-critical={isCritical}
                        data-completed={task.status === "Completed"}
                        style={{ left, width: right - left, top: (rowHeight - barHeight) / 2, height: barHeight }}
                      >
                        <span style={{ width: `${task.progress}%` }} />
                      </span>
                    )}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        <LinkLines links={links} critical={criticalLinks} bars={bars} width={width} height={rows.length * rowHeight} />
      </div>
    </div>
  );
}

const Legend = ({ hasCriticalPath }: { hasCriticalPath: boolean }) => (
  <ul className={styles.legend}>
    <li data-means="done">Done so far</li>
    <li data-means="left">Still to do</li>
    <li data-means="completed">Completed</li>
    <li data-means="milestone">Milestone</li>
    {hasCriticalPath && <li data-means="critical">Critical path: a delay here moves the end of the project</li>}
  </ul>
);
