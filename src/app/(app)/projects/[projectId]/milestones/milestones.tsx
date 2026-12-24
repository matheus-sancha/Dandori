"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Flag } from "@/flags";
import { isMilestone, type Milestone } from "@/model";
import { may } from "@/rights";
import type { TaskDates } from "@/schedule";
import { Button } from "@/ui/button";
import { formatDay } from "@/ui/day";
import { EmptyState } from "@/ui/empty-state";
import { Field } from "@/ui/field";
import { FlagLabel } from "@/ui/flag-label";
import { MilestoneIcon } from "@/ui/icons";
import { TaskIcon } from "@/ui/status-icon";
import { createMilestone } from "../../actions";
import { attempt } from "../../attempt";
import { useSave } from "../../use-save";
import { OpenTask } from "../open-task";
import { openInPage, writeViewAddress } from "../task-address";
import { useProjectTasks, type ProjectView } from "../use-project-tasks";
import { Goals } from "./goals";
import styles from "./milestones.module.css";

/** A milestone with what is worked out about it. */
export type PlannedMilestone = {
  milestone: Milestone;
  /** When it falls, in words. */
  day: string;
  flags: Flag[];
  /** This screen with the milestone open. */
  address: string;
};

/** What a project works toward: its goals, and the milestones that reach them. Its Lead can change that here. */
export function Milestones(view: ProjectView) {
  const { project, goals, viewer } = view;
  const projectTasks = useProjectTasks(view);
  const { tasks, dates, flagsOf } = projectTasks;
  const pathname = usePathname();
  const canChange = may(viewer, "change the plan");
  // The Cancelled ones, which have no date, come last.
  const dayOf = ({ id }: Milestone) => dates.get(id)?.finish ?? "~";
  const planned = tasks
    .filter(isMilestone)
    .sort((a, b) => (dayOf(a) < dayOf(b) ? -1 : Number(dayOf(a) > dayOf(b))))
    .map((milestone): PlannedMilestone => ({
      milestone,
      day: describeDay(milestone, dates.get(milestone.id)),
      flags: flagsOf(milestone),
      address: writeViewAddress(pathname, { task: milestone.id }),
    }));

  return (
    <div className={styles.screen}>
      <OpenTask view={view} tasks={projectTasks} writeAddress={(open) => writeViewAddress(pathname, open)} />
      {planned.length === 0 ? (
        <EmptyState icon={<MilestoneIcon />} title="Nothing to work toward yet">
          {canChange
            ? "Add a milestone below. It is a moment that matters, such as an opening day, and completes by itself once the tasks before it are done."
            : "The project’s Lead adds the milestones and goals."}
        </EmptyState>
      ) : (
        <>
          <Goals projectId={project.id} goals={goals} planned={planned} canChange={canChange} />
          <section className={styles.card} aria-label="Milestones">
            <h2>Milestones</h2>
            <ul>
              {planned.map(({ milestone, day, flags, address }) => (
                <li key={milestone.id}>
                  <TaskIcon task={milestone} />
                  <div className={styles.words}>
                    <Link href={address} prefetch={false} onNavigate={openInPage(address)}>
                      {milestone.title}
                    </Link>
                    {flags.map((flag) => (
                      <FlagLabel key={flag.name} flag={flag} />
                    ))}
                  </div>
                  <span className={styles.day}>{day}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      {canChange && <NewMilestone projectId={project.id} />}
    </div>
  );
}

function describeDay({ status }: Milestone, dates: TaskDates | undefined): string {
  if (!dates) return "Cancelled";
  return status === "Completed" ? `Reached ${formatDay(dates.finish)}` : formatDay(dates.finish);
}

function NewMilestone({ projectId }: { projectId: string }) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  return (
    <section className={styles.card} aria-label="Add a milestone">
      <h2>Add a milestone</h2>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const fields = new FormData(form);
          const deadline = String(fields.get("deadline")) || undefined;
          save(() => attempt(createMilestone(projectId, { title: String(fields.get("title")), deadline })), () => form.reset());
        }}
      >
        <Field label="Title" refusal={{ reason: refusal, onClose: clearRefusal }}>
          <input name="title" autoComplete="off" required />
        </Field>
        <Field label="Deadline, if it has one">
          <input type="date" name="deadline" />
        </Field>
        <Button primary disabled={isSaving}>
          Add milestone
        </Button>
      </form>
      <p>Then open it, to choose what it waits on. It falls on the day the last of those finishes.</p>
    </section>
  );
}
