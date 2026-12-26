"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { Project } from "@/model";
import type { PlannedMilestone, ProjectSummary } from "@/project-status";
import type { TaskDates } from "@/schedule";
import { formatDay, formatPeriod, groupByDay } from "@/ui/day";
import { barHeight, milestoneWidth } from "../[projectId]/gantt/link-path";
import { layOutTimeLine, type TimeLine } from "../[projectId]/gantt/time-line";
import { TimeLineChart, ZoomChoices } from "../[projectId]/gantt/time-line-chart";
import chartStyles from "../[projectId]/gantt/gantt.module.css";
import { readZoom, writeRoadmapAddress, zooms } from "./roadmap-address";
import styles from "./roadmap.module.css";

type RoadmapProject = Pick<Project, "id" | "name" | "startDate"> & Pick<ProjectSummary, "status" | "progress" | "finish"> & { milestones: PlannedMilestone[] };

/** Room for a project's name with its status under it. */
const rowHeight = 56;

/** Every project as a bar from its start to its finish, with its milestones on it, in the order they start. */
export function Roadmap({ projects, today }: { projects: RoadmapProject[]; today: string }) {
  const zoom = readZoom(useSearchParams().get("zoom"));
  const rows = projects
    .map((project) => ({ ...project, period: findPeriod(project) }))
    .sort((a, b) => compare(a.period.start, b.period.start) || compare(a.period.finish, b.period.finish));
  const milestoneDays = projects.flatMap(({ milestones }) => milestones.map(({ day }) => ({ start: day, finish: day })));
  // Today is always on it, however far away the projects are.
  const timeLine = layOutTimeLine([{ start: today, finish: today }, ...rows.map(({ period }) => period), ...milestoneDays], zoom, today);
  return (
    <>
      <div className={chartStyles.tools}>
        <div className={chartStyles.end}>
          <ZoomChoices zooms={zooms} zoom={zoom} onChange={(zoom) => window.history.replaceState(null, "", writeRoadmapAddress(zoom))} />
        </div>
      </div>
      <TimeLineChart timeLine={timeLine} zoom={zoom} today={today}>
        {rows.map(({ id, name, status, ...project }) => (
          <li key={id}>
            <Link href={`/projects/${id}`} className={chartStyles.row} style={{ height: rowHeight }}>
              <span className={chartStyles.name}>
                <span className={styles.project}>
                  <strong>{name}</strong>
                  <small data-status={status.name}>{status.name}</small>
                </span>
              </span>
              <span className={chartStyles.time} style={{ width: timeLine.width }}>
                {project.finish ? (
                  <Bar {...project} status={status} timeLine={timeLine} />
                ) : (
                  <span className={styles.nothing} style={{ left: timeLine.place(project.startDate) }}>
                    {status.reason}
                  </span>
                )}
                {groupByDay(project.milestones).map(([day, milestones]) => (
                  <Diamond key={day} day={day} milestones={milestones} timeLine={timeLine} />
                ))}
              </span>
            </Link>
          </li>
        ))}
      </TimeLineChart>
      <ul className={chartStyles.legend}>
        <li data-means="done">Done so far</li>
        <li data-means="left">Still to do</li>
        <li data-means="completed">Completed</li>
        <li data-means="milestone">Milestone</li>
        <li data-means="late">Milestone that misses its deadline</li>
      </ul>
    </>
  );
}

const compare = (a: string, b: string) => (a < b ? -1 : Number(a > b));

/** From a project's start to its finish. It can have finished before that start, when the start was moved later since. */
function findPeriod({ startDate, finish }: RoadmapProject): TaskDates {
  if (!finish) return { start: startDate, finish: startDate };
  return finish < startDate ? { start: finish, finish: startDate } : { start: startDate, finish };
}

type BarProps = Pick<RoadmapProject, "status" | "progress"> & { period: TaskDates; timeLine: TimeLine };

function Bar({ period: { start, finish }, status, progress, timeLine: { place, dayWidth } }: BarProps) {
  const isCompleted = status.name === "Completed";
  const facts = [formatPeriod(start, finish), ...(progress !== null && !isCompleted ? [`${progress}% done`] : []), status.reason];
  const description = facts.join(", ");
  return (
    <span
      className={chartStyles.bar}
      role="img"
      aria-label={description}
      title={description}
      data-completed={isCompleted}
      style={{ left: place(start), width: place(finish) + dayWidth - place(start), top: (rowHeight - barHeight) / 2, height: barHeight }}
    >
      <span style={{ width: `${progress ?? 0}%` }} />
    </span>
  );
}

/** The milestones of one day, which would hide each other. */
function Diamond({ day, milestones, timeLine: { place, dayWidth } }: { day: string; milestones: PlannedMilestone[]; timeLine: TimeLine }) {
  const description = milestones.map(describe).join("\n");
  return (
    <span
      className={`${chartStyles.diamond} ${styles.milestone}`}
      role="img"
      aria-label={description}
      title={description}
      data-late={milestones.some(({ isLate }) => isLate)}
      style={{
        left: place(day) + (dayWidth - milestoneWidth) / 2,
        width: milestoneWidth,
        top: (rowHeight - milestoneWidth) / 2,
        height: milestoneWidth,
      }}
    />
  );
}

/** What a milestone says when you point at it. */
function describe({ title, day, deadline, isReached, isLate }: PlannedMilestone): string {
  if (isReached) return `${title}, reached on ${formatDay(day)}`;
  return `${title}, planned for ${formatDay(day)}${isLate ? `, misses its deadline, ${formatDay(deadline!)}` : ""}`;
}
