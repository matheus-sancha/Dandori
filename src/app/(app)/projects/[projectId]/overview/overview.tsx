"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Entry } from "@/app/(app)/activity/entry";
import { isMilestone, type ActivityEntry, type Baseline, type Member, type Task } from "@/model";
import { countCompleted, describeFinish, measureMilestones, measureProgress } from "@/project-status";
import { listAttention } from "@/project-tasks";
import { may } from "@/rights";
import { addDays, countDays, findMissedDay } from "@/schedule";
import { nameAuthor } from "@/ui/author-words";
import { Button, ButtonLink } from "@/ui/button";
import { describeShift, formatDay, nameDay } from "@/ui/day";
import { EmptyState } from "@/ui/empty-state";
import { FlagLabel } from "@/ui/flag-label";
import { CalendarIcon } from "@/ui/icons";
import { Picker } from "@/ui/picker";
import { ProgressBar } from "@/ui/progress-bar";
import { TaskIcon } from "@/ui/status-icon";
import { findAssignees } from "../assignees";
import { listHeldBy, readHeldBy, type HeldBy } from "../held-by";
import { NothingHeld } from "../nothing-held";
import { OpenTask } from "../open-task";
import { People } from "../people";
import { openInPage, writeViewAddress, type OpenTaskAddress } from "../task-address";
import { useProjectTasks, type ProjectView } from "../use-project-tasks";
import { MilestoneStrip } from "./milestone-strip";
import styles from "./overview.module.css";

type OverviewProps = ProjectView & {
  baselines: Baseline[];
  /** The latest entries of the project's activity, newest first, and those about the tasks of either side. */
  latest: Record<"all" | HeldBy, ActivityEntry[]>;
};

/** Where a project stands, on one page: when it finishes, how far it is, what it is for and what needs attention. */
export function Overview({ baselines, latest, ...view }: OverviewProps) {
  const { project, dependencies, goals, members, viewer, today } = view;
  const projectTasks = useProjectTasks(view);
  const { tasks, dates, activityOf, flagsOf } = projectTasks;
  const pathname = usePathname();
  const query = useSearchParams();
  const chosenId = query.get("baseline");
  const held = readHeldBy(query.get("held"));
  const picked = baselines.find(({ isPicked }) => isPicked);
  // It may have been deleted since the address was written.
  const baseline = baselines.find(({ id }) => id === chosenId) ?? picked;
  const writeAddress = (open: OpenTaskAddress, shown = baseline) =>
    writeViewAddress(pathname, { baseline: shown === picked ? undefined : shown?.id, held, ...open });

  const openTask = <OpenTask view={view} tasks={projectTasks} writeAddress={writeAddress} />;
  if (tasks.length === 0) {
    const canAdd = may(viewer, "add tasks");
    return (
      <EmptyState
        icon={<CalendarIcon />}
        title="Nothing planned yet"
        action={canAdd && <ButtonLink href={`/projects/${project.id}/board`}>Go to the Board</ButtonLink>}
      >
        {canAdd ? "Start by adding tasks on the Board. " : "The project’s members add its tasks. "}
        Then this page shows when the project finishes, how far it is and what needs attention.
      </EmptyState>
    );
  }

  // When the project finishes, its goals and its milestones are about the whole plan. The rest is about these.
  const heldTasks = listHeldBy(held, tasks, members);
  const isEmpty = held !== undefined && heldTasks.length === 0;
  const progress = measureProgress(heldTasks);
  const { completed, all } = countCompleted(heldTasks);
  const attention = listAttention({ ...projectTasks, tasks: heldTasks }, today);
  const milestoneProgress = measureMilestones(tasks, dependencies, dates);
  const milestones = tasks
    .filter(isMilestone)
    .flatMap((milestone) => {
      const planned = dates.get(milestone.id);
      const before = baseline?.tasks[milestone.id];
      return planned
        ? [{ milestone, day: planned.finish, baselineDay: before?.finish ?? null, isLate: findMissedDay(planned, [milestone.deadline]) !== null }]
        : [];
    })
    .sort((a, b) => (a.day < b.day ? -1 : Number(a.day > b.day)));
  // What was finished without ever being planned matters less than what still can be.
  const unplaced = heldTasks.filter((task) => flagsOf(task).some(({ name }) => name === "Unplaced"));
  unplaced.sort((a, b) => Number(a.status === "Completed") - Number(b.status === "Completed"));
  const thisWeek = latest[held ?? "all"].filter(({ day }) => day > addDays(today, -7));

  return (
    <div className={styles.screen}>
      {openTask}
      <header className={styles.finding}>
        <h2>{describeFinish({ project, tasks, dependencies, baseline: baseline ?? null }, today)}</h2>
        {baseline ? (
          <Picker
            label="Compared with"
            value={baseline.id}
            onChange={({ target }) =>
              window.history.replaceState(null, "", writeAddress({}, baselines.find(({ id }) => id === target.value)))
            }
          >
            {baselines.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Picker>
        ) : (
          may(viewer, "change the plan") && <Link href={`/projects/${project.id}/settings`}>Add a baseline to compare it with</Link>
        )}
      </header>

      {!isEmpty && (
        <section className={`${styles.card} ${styles.figures}`} aria-label="Progress">
          <p>
            <strong>{progress === null ? "–" : `${progress}%`}</strong> done
            <ProgressBar progress={progress ?? 0} />
          </p>
          <p>
            <strong>{completed}</strong> of {all} {all === 1 ? "task" : "tasks"} completed
          </p>
          <p>
            <strong>{attention.length}</strong> {attention.length === 1 ? "needs" : "need"} attention
          </p>
        </section>
      )}

      <div className={styles.main}>
        <section className={styles.card} aria-label="Goals">
          <h2>Goals</h2>
          {milestones.length > 0 && (
            <MilestoneStrip
              milestones={milestones.map(({ milestone: { id, title, deadline }, day, baselineDay, isLate }) => ({
                id,
                title,
                day,
                baselineDay,
                isLate,
                address: writeAddress({ task: id }),
                description: [
                  `${title}, ${formatDay(day)}`,
                  ...(baselineDay ? [compareDays(baselineDay, day)] : []),
                  ...(isLate ? [`misses its deadline, ${formatDay(deadline!)}`] : []),
                ].join(", "),
              }))}
              startDate={project.startDate}
              today={today}
              baselineName={baseline?.name}
            />
          )}
          {goals.length > 0 ? (
            <ul>
              {goals.map(({ id, statement, milestone: milestoneId }) => {
                const milestone = tasks.find(({ id }) => id === milestoneId)!;
                const planned = milestones.find(({ milestone }) => milestone.id === milestoneId);
                const share = milestoneProgress.get(milestoneId) ?? null;
                const address = writeAddress({ task: milestoneId });
                return (
                  <li key={id}>
                    <Link href={address} className={styles.goal} prefetch={false} onNavigate={openInPage(address)}>
                      <TaskIcon task={milestone} />
                      <span className={styles.words}>
                        <strong>{statement}</strong>
                        <span>
                          {milestone.title}
                          {milestone.deadline && (
                            <span data-late={planned?.isLate}>
                              , {planned?.isLate ? "misses its deadline," : "deadline"} {formatDay(milestone.deadline)}
                            </span>
                          )}
                        </span>
                      </span>
                      <span className={styles.share}>
                        {share !== null && (
                          <>
                            <ProgressBar progress={share} /> {share}%
                          </>
                        )}
                      </span>
                      <span className={styles.day}>
                        <strong>{planned ? `${milestone.status === "Completed" ? "Reached " : ""}${formatDay(planned.day)}` : "Cancelled"}</strong>
                        {planned && baseline && (
                          <span>{planned.baselineDay ? compareDays(planned.baselineDay, planned.day) : `Not in ${baseline.name}`}</span>
                        )}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p>
              No goals yet.{" "}
              {may(viewer, "change the plan") ? (
                <>
                  Add them under <Link href={`/projects/${project.id}/milestones`}>Milestones</Link>.
                </>
              ) : (
                "The project’s Lead adds them."
              )}
            </p>
          )}
        </section>

        {isEmpty ? (
          <NothingHeld heldBy={held} />
        ) : (
          <section className={styles.card} aria-label="Needs attention">
            <h2>
              Needs attention <span>{attention.length}</span>
            </h2>
            {attention.length > 0 ? (
              <ul>
                {attention.map(({ task, reason }) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    members={members}
                    address={writeAddress({ task: task.id })}
                    finish={dates.get(task.id)?.finish}
                    isLate={flagsOf(task).some(({ name }) => name === "Late")}
                  >
                    <FlagLabel flag={reason} />
                    {reason.name === "Blocked" && <span className={styles.note}>{activityOf(task).blockedBy}</span>}
                    {reason.name === "In Review" && nameReviewer(task, members)}
                  </TaskRow>
                ))}
              </ul>
            ) : (
              <p>Nothing needs attention.</p>
            )}
          </section>
        )}

        {unplaced.length > 0 && (
          <section className={styles.card} aria-label="Unplaced">
            <h2>
              Unplaced <span>{unplaced.length}</span>
            </h2>
            <p>No link says yet what these tasks wait on or lead to.</p>
            <Folded>
              {unplaced.map((task) => {
                const { addedBy, addedOn } = activityOf(task);
                return (
                  <TaskRow key={task.id} task={task} members={members} address={writeAddress({ task: task.id })}>
                    Added{addedBy && ` by ${nameAuthor(addedBy)}`} on {formatDay(addedOn)}
                  </TaskRow>
                );
              })}
            </Folded>
          </section>
        )}
      </div>

      {!isEmpty && (
        <div className={styles.side}>
          <section className={styles.card} aria-label="People and agents">
            <h2>People and agents</h2>
            {held !== "agents" && <Side name="People" tasks={listHeldBy("people", tasks, members)} />}
            {held !== "people" && <Side name="Agents" tasks={listHeldBy("agents", tasks, members)} />}
          </section>

          <section className={styles.card} aria-label="This week">
            <h2>This week</h2>
            {thisWeek.length > 0 ? (
              <ul>
                {thisWeek.map((entry) => {
                  const address = writeAddress({ task: entry.task.id, tab: "activity" });
                  const place = `${entry.task.title} · ${nameDay(entry.day, today)}, ${entry.time}`;
                  return (
                    <li key={entry.id}>
                      <Entry entry={entry} address={address} place={place} onNavigate={openInPage(address)} />
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p>Nothing happened in the last 7 days.</p>
            )}
            <p>
              <Link href={`/activity?project=${project.id}`}>All activity</Link>
            </p>
          </section>
        </div>
      )}
    </div>
  );
}

/** How far a milestone moved since the baseline. */
const compareDays = (before: string, now: string) => (before === now ? "as planned" : describeShift(countDays(before, now)));

const nameReviewer = ({ reviewer }: Task, members: Member[]) => {
  const member = members.find(({ id }) => id === reviewer);
  return member ? `Waiting for ${member.name}` : "Nobody was picked to review it";
};

type TaskRowProps = {
  task: Task;
  members: Member[];
  /** This page with the task open. */
  address: string;
  finish?: string;
  isLate?: boolean;
  /** What there is to say about it. */
  children: React.ReactNode;
};

const TaskRow = ({ task, members, address, finish, isLate, children }: TaskRowProps) => (
  <li>
    <Link href={address} className={styles.task} prefetch={false} onNavigate={openInPage(address)}>
      <TaskIcon task={task} />
      <span className={styles.words}>
        <strong>{task.title}</strong>
        <span>{children}</span>
      </span>
      {finish && (
        <span className={styles.due} data-late={isLate} title="Planned finish">
          {formatDay(finish)}
        </span>
      )}
      {!isMilestone(task) && <People assignees={findAssignees(task, members)} />}
    </Link>
  </li>
);

/** How many rows a long list starts with. */
const shortList = 5;

/** A list that starts short, so that it doesn't push away what comes after it. */
function Folded({ children }: { children: React.ReactNode[] }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <ul>{isOpen ? children : children.slice(0, shortList)}</ul>
      {children.length > shortList && !isOpen && (
        <Button type="button" onClick={() => setIsOpen(true)}>
          Show all {children.length}
        </Button>
      )}
    </>
  );
}

/** How far one side of the team is with what it holds. */
function Side({ name, tasks }: { name: string; tasks: Task[] }) {
  const progress = measureProgress(tasks);
  const { completed, all } = countCompleted(tasks);
  return (
    <div className={styles.team} role="group" aria-label={name}>
      <strong>{name}</strong>
      {progress === null ? (
        <span>No tasks yet</span>
      ) : (
        <>
          <ProgressBar progress={progress} />
          <span>{progress}%</span>
          <span>
            {completed} of {all} completed
          </span>
        </>
      )}
    </div>
  );
}
