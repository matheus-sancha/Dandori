"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { findLate, type Flag } from "@/flags";
import { isInPlan, isMilestone, type Baseline, type BaselineTask, type Dependency, type DependencyType, type Member, type Task } from "@/model";
import { may } from "@/rights";
import { copyPlan, countDays, countDrift, findCriticalPath, findFirstStart, type FirstStart, type TaskDates } from "@/schedule";
import { Button, ButtonLink } from "@/ui/button";
import { Choices } from "@/ui/choices";
import { describeShift, formatDay, formatPeriod } from "@/ui/day";
import { EmptyState } from "@/ui/empty-state";
import { CalendarIcon } from "@/ui/icons";
import { Picker } from "@/ui/picker";
import { describeRecurrence } from "@/ui/recurrence-words";
import { Switch } from "@/ui/switch";
import { TaskIcon } from "@/ui/status-icon";
import { addDependency, removeDependency, undoChange, updateDependency, updateTask } from "../../actions";
import { attempt } from "../../attempt";
import { findAssignees } from "../assignees";
import { listHeldBy } from "../held-by";
import { NothingHeld } from "../nothing-held";
import { OpenTask } from "../open-task";
import { People } from "../people";
import { openInPage } from "../task-address";
import { useProjectTasks, type ProjectView } from "../use-project-tasks";
import { canHold, dragBar, type Dragged, type Grip } from "./drag";
import { readShown, writeGanttAddress, type Shown } from "./gantt-address";
import { LinkDialog } from "./link-dialog";
import { LinkLines } from "./link-lines";
import { barHeight, baselineHeight, findBarAt, middleOf, milestoneWidth, rowHeight, type Bar } from "./link-path";
import { dayWidths, layOutTimeLine, zooms, type TimeLine, type Zoom } from "./time-line";
import { useDrag, type Held } from "./use-drag";
import { useUndo } from "./use-undo";
import styles from "./gantt.module.css";

/** A project's tasks as bars on a time line, and its milestones as diamonds, in the order they start, with the links between them. */
export function Gantt({ baselines, ...view }: ProjectView & { baselines: Baseline[] }) {
  const { project, dependencies, members, viewer, today } = view;
  const projectTasks = useProjectTasks(view);
  const { tasks, dates, flagsOf, move, setRefusal } = projectTasks;
  const { undo, track, retry } = useUndo();
  // What it shows is in the address, so that a link can open it the same way and Back closes the task.
  const pathname = usePathname();
  const shown = readShown(Object.fromEntries(useSearchParams()));
  const show = (change: Partial<Shown>) => window.history.replaceState(null, "", writeGanttAddress(pathname, { ...shown, ...change }));

  const path = findCriticalPath(tasks, dependencies, dates);
  // The dates and the path come from the whole plan. A Cancelled task has no dates, and isn't drawn.
  const rows = listHeldBy(shown.held, tasks, members)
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
  // It may have been deleted since the address was written.
  const baseline = baselines.find(({ id }) => id === shown.baseline);
  const drift = baseline ? countDrift(baseline.tasks, copyPlan(tasks, dates)) : null;
  const criticalLinks = shown.hasCriticalPath ? path.links : new Set<string>();

  /** Saves what a drag gives a task. A bar that is dropped before its first possible day goes back, and the page says why. */
  const drop = (task: Task, grip: Grip, { fields, dates: dropped }: Dragged) => {
    const linksInto = dependencies.filter(({ successor }) => successor === task.id);
    const first = findFirstStart(project, task, linksInto, (id) => dates.get(id), today);
    if (grip === "bar" && dropped.start < first.day) {
      return setRefusal({ task, reason: explainFirstStart(task, first, tasks, today) });
    }
    const { duration, earliestStart } = task;
    move(task, fields, (task) => track(updateTask(task, fields), (entry) => putBack(task, entry, { duration, earliestStart })));
  };
  const putBack = (task: Task, entry: string, fields: Dragged["fields"] = {}) =>
    move(task, fields, async (task) => {
      try {
        return await undoChange(task.projectId, entry);
      } catch (error) {
        // It never arrived, so it can be tried again.
        retry(() => putBack(task, entry, fields));
        throw error;
      }
    });

  /** The id of the link that was clicked. Someone may have removed it since. */
  const [openLinkId, setOpenLinkId] = useState<string | null>(null);
  const openLink = dependencies.find(({ id }) => id === openLinkId);
  const findTask = (id: string) => tasks.find((task) => task.id === id)!;
  const canLink = may(viewer, "change the plan");
  const drawLink = (link: Pick<Dependency, "predecessor" | "successor" | "type">) => {
    // A new link is often not on the critical path, and drawing one that doesn't show would look like it failed.
    show({ hasAllLinks: true });
    move(findTask(link.successor), {}, (task) => track(addDependency(project.id, link), (entry) => putBack(task, entry)));
  };

  const openTask = (
    <OpenTask view={view} tasks={projectTasks} writeAddress={(open) => writeGanttAddress(pathname, { ...shown, ...open })} />
  );
  if (rows.length === 0 && dates.size > 0 && shown.held) {
    return (
      <>
        {openTask}
        <NothingHeld heldBy={shown.held} />
      </>
    );
  }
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
      {openLink && (
        <LinkDialog
          key={openLink.id}
          link={openLink}
          first={findTask(openLink.predecessor)}
          second={findTask(openLink.successor)}
          change={(fields) =>
            attempt(track(updateDependency(project.id, openLink.id, fields), (entry) => putBack(findTask(openLink.successor), entry)))
          }
          remove={() => attempt(track(removeDependency(project.id, openLink.id), (entry) => putBack(findTask(openLink.successor), entry)))}
          onClose={() => setOpenLinkId(null)}
        />
      )}
      <Tools shown={shown} onChange={show} onUndo={undo}>
        {baselines.length > 0 ? (
          <>
            <Picker
              label="Baseline"
              value={baseline?.id ?? ""}
              onChange={({ target }) => show({ baseline: target.value || undefined })}
            >
              <option value="">None</option>
              {baselines.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Picker>
            {drift !== null && <span role="status">The project now finishes {describeShift(drift)}</span>}
          </>
        ) : (
          may(viewer, "change the plan") && <Link href={`/projects/${project.id}/settings`}>Add a baseline</Link>
        )}
      </Tools>
      <Chart
        rows={rows.map(({ task, dates }) => {
          const late = findLate(flagsOf(task));
          return {
            task,
            dates,
            baseline: baseline?.tasks[task.id],
            assignees: findAssignees(task, members),
            address: writeGanttAddress(pathname, { ...shown, task: task.id }),
            description: describe(task, dates, path.slack.get(task.id), late),
            isCritical: shown.hasCriticalPath && path.slack.get(task.id) === 0,
            isLate: late !== undefined,
            canDrag: !isMilestone(task) && may(viewer, "change a task", task),
          };
        })}
        links={shown.hasAllLinks ? dependencies : dependencies.filter(({ id }) => criticalLinks.has(id))}
        criticalLinks={criticalLinks}
        zoom={shown.zoom}
        today={today}
        onDrop={drop}
        onDrawLink={canLink ? drawLink : undefined}
        onOpenLink={canLink ? ({ id }) => setOpenLinkId(id) : undefined}
      />
      <Legend hasCriticalPath={shown.hasCriticalPath} hasBaseline={baseline !== undefined} />
    </>
  );
}

const compare = (a: string, b: string) => (a < b ? -1 : Number(a > b));

/** Says why a task can't start earlier than the first day that it could. */
function explainFirstStart({ sprint }: Task, { day, link }: FirstStart, tasks: Task[], today: string): string {
  if (link) {
    const { title } = tasks.find(({ id }) => id === link.predecessor)!;
    return `It can’t start before ${formatDay(day)}, because it waits on “${title}”.`;
  }
  if (day === today) return "It hasn’t started yet, so it can’t start before today.";
  if (day === sprint?.start) return `It can’t start before ${formatDay(day)}, when its sprint “${sprint.name}” starts.`;
  return `It can’t start before ${formatDay(day)}, when the project starts.`;
}

/** What a bar or a diamond says when you point at it. */
function describe(task: Task, dates: TaskDates, slack: number | undefined, late: Flag | undefined): string {
  const { status, progress } = task;
  const milestoneStatus = status === "Completed" ? "milestone reached" : "milestone not reached yet";
  const facts = [describeDays(dates), isMilestone(task) ? milestoneStatus : status];
  if (status !== "Completed" && progress > 0) facts.push(`${progress}% done`);
  if (late) facts.push(late.label.toLowerCase());
  if (task.repeat) facts.push(`repeats ${describeRecurrence(task.repeat.recurrence)}`);
  if (slack === 0) facts.push("no slack, so a delay moves the end of the project");
  else if (slack !== undefined) facts.push(slack === 1 ? "1 day of slack" : `${slack} days of slack`);
  return facts.join(", ");
}

/** The days a task or a baseline takes. */
const describeDays = ({ start, finish }: TaskDates) => formatPeriod(start, finish);

const zoomNames: Record<Zoom, string> = { day: "Days", week: "Weeks", month: "Months" };

type ToolsProps = {
  shown: Shown;
  onChange: (change: Partial<Shown>) => void;
  /** Undoes the last change that was made on the Gantt, or null when there is none to undo. */
  onUndo: (() => void) | null;
  /** What chooses the baseline, in front of the rest. */
  children: ReactNode;
};

function Tools({ shown, onChange, onUndo, children }: ToolsProps) {
  return (
    <div className={styles.tools}>
      {children}
      <Switch label="Critical path" isOn={shown.hasCriticalPath} onChange={(hasCriticalPath) => onChange({ hasCriticalPath })} />
      <Switch label="All links" isOn={shown.hasAllLinks} onChange={(hasAllLinks) => onChange({ hasAllLinks })} />
      <div className={styles.end}>
        {onUndo && (
          <Button type="button" title="Undo the last change here (Ctrl+Z)" onClick={onUndo}>
            Undo
          </Button>
        )}
        <Choices
          label="Show the time line in"
          options={zooms.map((zoom) => ({ name: zoomNames[zoom], value: zoom }))}
          value={shown.zoom}
          onChange={(zoom) => onChange({ zoom })}
        />
      </div>
    </div>
  );
}

type Row = {
  task: Task;
  dates: TaskDates;
  /** Where the baseline that is shown had it. A task that was added later has none. */
  baseline: BaselineTask | undefined;
  assignees: Member[];
  /** The Gantt with this task open. */
  address: string;
  description: string;
  isCritical: boolean;
  isLate: boolean;
  /** Whether whoever is looking may change its dates. */
  canDrag: boolean;
};

type ChartProps = {
  rows: Row[];
  links: Dependency[];
  criticalLinks: Set<string>;
  zoom: Zoom;
  today: string;
  onDrop: (task: Task, grip: Grip, dragged: Dragged) => void;
  /** Links two tasks, and opens a link that is there. Whoever may not change the plan has neither. */
  onDrawLink?: (link: Pick<Dependency, "predecessor" | "successor" | "type">) => void;
  onOpenLink?: (link: Dependency) => void;
};

/** What the mouse can hold: a task's bar, or the start or the end of one to draw a link from there. */
type Holdable = { task: string; grip: Grip } | { task: string; link: DependencyType };

function Chart({ rows: savedRows, links, criticalLinks, zoom, today, onDrop, onDrawLink, onOpenLink }: ChartProps) {
  const chart = useRef<HTMLDivElement>(null);
  const lines = useRef<HTMLDivElement>(null);
  /** What a drag gives a row's task, or null when it isn't its bar that is dragged. */
  const dragRow = ({ task, dates }: Row, { item, from, to }: Held<Holdable>) =>
    item.task === task.id && "grip" in item ? dragBar(task, dates, item.grip, Math.round((to.x - from.x) / dayWidths[zoom]), today) : null;
  const { dragged, hold, onClickCapture } = useDrag<Holdable>(lines);
  // The bar that is dragged shows its new dates. What depends on it follows when it is dropped.
  const isDragged = ({ task }: Row) => dragged?.item.task === task.id && "grip" in dragged.item;
  const rows = savedRows.map((row) => ({ ...row, dates: (dragged && dragRow(row, dragged)?.dates) ?? row.dates }));
  const timeLine = layOutTimeLine(
    // Days are added at the end for a bar that is dragged there, but not at the start, which would move every bar.
    rows.flatMap((row, place) => {
      const { start } = savedRows[place]!.dates;
      const { finish } = row.dates;
      return [{ start, finish: finish > start ? finish : start }, ...(row.baseline ? [row.baseline] : [])];
    }),
    zoom,
    today,
  );
  const { columns, width, dayWidth, place, hasToday } = timeLine;
  const now = place(today) + dayWidth / 2;
  const bars = new Map(
    rows.map(({ task, dates }, row): [string, Bar] => [task.id, { ...placeBar({ ...dates, duration: task.duration }, timeLine), row }]),
  );

  const holdBar = (task: string, grip: Grip) =>
    hold({ task, grip }, (dropped) => {
      const row = savedRows.find((row) => row.task.id === task)!;
      const moved = dragRow(row, dropped)!;
      // An end that can't go any further back stays where it is.
      if (moved.dates.finish !== row.dates.finish) onDrop(row.task, grip, moved);
    });
  // A repeat can't be linked, so a link can't be dropped on one either.
  const linkable = new Map(rows.filter(({ task }) => isInPlan(task)).map(({ task }) => [task.id, bars.get(task.id)!]));
  const holdLink = (task: string, link: DependencyType) =>
    hold({ task, link }, ({ to }) => {
      const successor = findBarAt(linkable, to);
      if (successor && successor !== task) onDrawLink?.({ predecessor: task, successor, type: link });
    });
  const drawn = dragged && "link" in dragged.item ? dragged.item : null;
  const target = drawn && findBarAt(linkable, dragged!.to);
  /** Where a link that is being drawn starts. */
  const findOrigin = ({ task, link }: { task: string; link: DependencyType }) => {
    const { left, right, row } = bars.get(task)!;
    return { x: link === "Start to Start" ? left : right, y: middleOf(row) };
  };

  // It opens on what goes on now, and only another zoom brings it back there.
  const goToToday = useEffectEvent(() => {
    const { clientWidth } = chart.current!;
    chart.current!.scrollLeft = hasToday ? now - clientWidth / 4 : 0;
  });
  useLayoutEffect(() => goToToday(), [zoom]);

  return (
    <div ref={chart} className={styles.chart} onClickCapture={onClickCapture}>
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
        <div ref={lines} className={styles.lines}>
          {columns.map(({ day, left }) => (
            <span key={day} className={styles.line} style={{ left }} />
          ))}
          {hasToday && <span className={styles.today} role="img" aria-label={`Today, ${formatDay(today)}`} style={{ left: now }} />}
        </div>
        <ul>
          {rows.map((row) => {
            const { task, dates, baseline, assignees, address, description, isCritical, isLate, canDrag } = row;
            const { left, right } = bars.get(task.id)!;
            const [canMove, canResize] = (["bar", "end"] as const).map((grip) => canDrag && canHold(task, grip));
            return (
              <li key={task.id}>
                <Link
                  href={address}
                  prefetch={false}
                  className={styles.row}
                  style={{ height: rowHeight }}
                  onNavigate={openInPage(address)}
                  // The browser would drag the link itself, also where the bar can't be dragged.
                  draggable={false}
                >
                  <span className={styles.name} data-milestone={isMilestone(task)}>
                    <TaskIcon task={task} />
                    <span className={styles.title}>{task.title}</span>
                    {!isMilestone(task) && <People assignees={assignees} />}
                  </span>
                  <span className={styles.time} style={{ width }} data-target={target === task.id && drawn?.task !== task.id}>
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
                        <span className={styles.date} data-late={isLate} style={{ left: right + 20 }}>
                          {formatDay(dates.finish)}
                        </span>
                      </>
                    ) : (
                      <>
                        <span
                          className={styles.bar}
                          role="img"
                          aria-label={description}
                          title={description}
                          data-critical={isCritical}
                          data-completed={task.status === "Completed"}
                          data-movable={canMove}
                          style={{ left, width: right - left, top: (rowHeight - barHeight) / 2, height: barHeight }}
                          {...(canMove && holdBar(task.id, "bar"))}
                        >
                          <span style={{ width: `${task.progress}%` }} />
                        </span>
                        {canResize && (
                          <span
                            className={styles.barEnd}
                            title="Drag to change the duration"
                            style={{ left: right - Math.min(6, (right - left) / 3), right: width - right - 6, top: (rowHeight - barHeight) / 2, height: barHeight }}
                            {...holdBar(task.id, "end")}
                          />
                        )}
                        {isDragged(row) && (
                          <span className={styles.newDates} style={{ left: right + 12 }}>
                            {describeDays(dates)}
                          </span>
                        )}
                      </>
                    )}
                    {onDrawLink &&
                      isInPlan(task) &&
                      linkEnds.map(({ link, side, hint }) => (
                        <span
                          key={link}
                          className={styles.linkEnd}
                          title={hint}
                          data-held={drawn?.task === task.id && drawn.link === link}
                          style={{
                            left: side === "start" ? left - linkEndWidth : right + 6,
                            width: linkEndWidth,
                            // No higher than the bar, to leave room to click a link that goes past it.
                            top: (rowHeight - barHeight) / 2,
                            height: barHeight,
                          }}
                          {...holdLink(task.id, link)}
                        />
                      ))}
                    {baseline && <BaselineBar baseline={baseline} finish={dates.finish} timeLine={timeLine} />}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        <LinkLines
          links={links}
          critical={criticalLinks}
          bars={bars}
          width={width}
          height={rows.length * rowHeight}
          onOpen={onOpenLink}
          drawn={drawn && { from: findOrigin(drawn), to: dragged!.to }}
        />
      </div>
    </div>
  );
}

const linkEndWidth = 12;
/** What a link can be drawn from, on either side of a bar. */
const linkEnds = [
  { link: "Start to Start", side: "start", hint: "Drag to a task that can start once this one starts" },
  { link: "Finish to Start", side: "end", hint: "Drag to a task that waits until this one finishes" },
] as const;

/** Where a task goes on the time line. A milestone is around the middle of its day. */
function placeBar(planned: BaselineTask, { place, dayWidth }: TimeLine): Omit<Bar, "row"> {
  if (!isMilestone(planned)) return { left: place(planned.start), right: place(planned.finish) + dayWidth };
  const middle = place(planned.finish) + dayWidth / 2;
  return { left: middle - milestoneWidth / 2, right: middle + milestoneWidth / 2 };
}

type BaselineBarProps = {
  baseline: BaselineTask;
  /** When the task finishes now. */
  finish: string;
  timeLine: TimeLine;
};

/** The thin bar that shows where a baseline had a task. */
function BaselineBar({ baseline, finish, timeLine }: BaselineBarProps) {
  const { left, right } = placeBar(baseline, timeLine);
  const description = `Baseline: ${describeDays(baseline)}, now finishes ${describeShift(countDays(baseline.finish, finish))}`;
  return (
    <span
      className={styles.baseline}
      role="img"
      aria-label={description}
      title={description}
      style={{ left, width: right - left, top: (rowHeight + barHeight) / 2 + 2, height: baselineHeight }}
    />
  );
}

const Legend = ({ hasCriticalPath, hasBaseline }: { hasCriticalPath: boolean; hasBaseline: boolean }) => (
  <ul className={styles.legend}>
    <li data-means="done">Done so far</li>
    <li data-means="left">Still to do</li>
    <li data-means="completed">Completed</li>
    <li data-means="milestone">Milestone</li>
    {hasBaseline && <li data-means="baseline">Baseline</li>}
    {hasCriticalPath && <li data-means="critical">Critical path: a delay here moves the end of the project</li>}
  </ul>
);
