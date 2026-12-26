"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { findLate, type Flag } from "@/flags";
import { isMilestone, type Milestone } from "@/model";
import { may } from "@/rights";
import type { TaskDates } from "@/schedule";
import { Button } from "@/ui/button";
import { formatDay } from "@/ui/day";
import { EmptyState } from "@/ui/empty-state";
import { FlagLabel } from "@/ui/flag-label";
import { MilestoneIcon } from "@/ui/icons";
import { TaskIcon } from "@/ui/status-icon";
import { OpenTask } from "../open-task";
import { openInPage, writeViewAddress } from "../task-address";
import { useProjectTasks, type ProjectView } from "../use-project-tasks";
import { Goals } from "./goals";
import { MilestoneTasks } from "./milestone-tasks";
import { NewMilestone } from "./new-milestone";
import styles from "./milestones.module.css";

/** What a project works toward: its milestones, each with its goals and the tasks that lead to it. Its Lead can change that here. */
export function Milestones(view: ProjectView) {
  const { project, dependencies, goals, viewer } = view;
  const projectTasks = useProjectTasks(view);
  const { tasks, dates, flagsOf } = projectTasks;
  const pathname = usePathname();
  const [isAdding, setIsAdding] = useState(false);
  const canChange = may(viewer, "change the plan");
  const add = canChange && (
    <Button primary type="button" onClick={() => setIsAdding(true)}>
      Add a milestone
    </Button>
  );
  const isLedTo = ({ id }: Milestone) => dependencies.some(({ successor }) => successor === id);
  // Those without a date come last, such as the Cancelled ones.
  const dayOf = (milestone: Milestone) => {
    const isDated = milestone.status === "Completed" || milestone.deadline !== null || isLedTo(milestone);
    return (isDated && dates.get(milestone.id)?.finish) || "~";
  };
  const milestones = tasks.filter(isMilestone).sort((a, b) => (dayOf(a) < dayOf(b) ? -1 : Number(dayOf(a) > dayOf(b))));

  return (
    <div className={styles.screen}>
      <OpenTask view={view} tasks={projectTasks} writeAddress={(open) => writeViewAddress(pathname, open)} />
      {milestones.length === 0 ? (
        <EmptyState icon={<MilestoneIcon />} title="Nothing to work toward yet" action={add}>
          {canChange
            ? "A milestone is a moment that matters, such as an opening day, with the goals you reach on it. It completes by itself once the tasks before it are done."
            : "The project’s Lead adds the milestones and goals."}
        </EmptyState>
      ) : (
        <>
          <header className={styles.header}>
            <h2>Milestones and goals</h2>
            <p>A milestone is reached once its tasks are done. Its goals say what it is for.</p>
            {add}
          </header>
          {milestones.map((milestone) => {
            const address = writeViewAddress(pathname, { task: milestone.id });
            const flags = flagsOf(milestone);
            const { day, note } = describeDay(milestone, dates.get(milestone.id), isLedTo(milestone), flags);
            return (
              <section key={milestone.id} className={styles.card} aria-label={milestone.title}>
                <div className={styles.milestone}>
                  <TaskIcon task={milestone} />
                  <div className={styles.words}>
                    <h3>
                      <Link href={address} prefetch={false} onNavigate={openInPage(address)}>
                        {milestone.title}
                      </Link>
                    </h3>
                    {flags.map((flag) => (
                      <FlagLabel key={flag.name} flag={flag} />
                    ))}
                  </div>
                  <p className={styles.day}>
                    <strong>{day}</strong>
                    {note && <span>{note}</span>}
                  </p>
                </div>
                <Goals
                  projectId={project.id}
                  milestone={milestone}
                  goals={goals.filter((goal) => goal.milestone === milestone.id)}
                  milestones={milestones}
                  canChange={canChange}
                />
                <MilestoneTasks
                  view={view}
                  projectTasks={projectTasks}
                  milestone={milestone}
                  canChange={canChange}
                  addressOf={(task) => writeViewAddress(pathname, { task })}
                />
              </section>
            );
          })}
        </>
      )}
      {isAdding && <NewMilestone projectId={project.id} onClose={() => setIsAdding(false)} />}
    </div>
  );
}

/** When a milestone falls, and what else there is to know about that. */
function describeDay({ status, deadline }: Milestone, dates: TaskDates | undefined, isLedTo: boolean, flags: Flag[]): { day: string; note?: string } {
  if (!dates) return { day: "Cancelled" };
  if (status === "Completed") return { day: `Reached ${formatDay(dates.finish)}` };
  // Without anything before it, no day is planned.
  if (!isLedTo) return { day: deadline ? `Deadline ${formatDay(deadline)}` : "No date yet", note: "No task leads to it yet" };
  // The flag of a late one says its deadline.
  return { day: `Planned for ${formatDay(dates.finish)}`, note: deadline && !findLate(flags) ? `Deadline ${formatDay(deadline)}` : undefined };
}
