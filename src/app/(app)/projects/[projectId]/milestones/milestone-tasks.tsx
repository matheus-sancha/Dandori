import Link from "next/link";
import { useRef, useState } from "react";
import { findLate } from "@/flags";
import { isMilestone, type Dependency, type Member, type Milestone, type Task } from "@/model";
import { Button } from "@/ui/button";
import { formatDay } from "@/ui/day";
import { Field } from "@/ui/field";
import { AddIcon } from "@/ui/icons";
import { TaskIcon } from "@/ui/status-icon";
import { addDependency, createMilestoneTask } from "../../actions";
import { attempt } from "../../attempt";
import { useSave } from "../../use-save";
import { findAssignable, findAssignees } from "../assignees";
import { clickTask } from "../complete";
import { parseNumber } from "../editable-field";
import { findFree } from "../linked-tasks";
import { People } from "../people";
import { StatusCircle } from "../status-circle";
import { openInPage } from "../task-address";
import type { ProjectTasks, ProjectView } from "../use-project-tasks";
import styles from "./milestones.module.css";

type MilestoneTasksProps = {
  view: ProjectView;
  projectTasks: ProjectTasks;
  milestone: Milestone;
  canChange: boolean;
  /** This screen with a task open. */
  addressOf: (task: string) => string;
};

/** What a milestone waits on, under it. It is reached when all of that is done. */
export function MilestoneTasks({ view, projectTasks, milestone, canChange, addressOf }: MilestoneTasksProps) {
  const { project, dependencies, members } = view;
  const { tasks, dates, flagsOf, move } = projectTasks;
  const [isAdding, setIsAdding] = useState(false);
  const before = findBefore(milestone, tasks, dependencies);
  // The Cancelled ones, which have no date, come last.
  const dayOf = ({ id }: Task) => dates.get(id)?.finish ?? "~";
  before.sort((a, b) => (dayOf(a) < dayOf(b) ? -1 : Number(dayOf(a) > dayOf(b))));
  if (before.length === 0 && !canChange) return null;
  const counted = before.filter(({ status }) => status !== "Cancelled");
  const done = counted.filter(({ status }) => status === "Completed").length;
  return (
    <div className={styles.part}>
      <h4>
        Tasks {counted.length > 0 && (
          <span>
            {done} of {counted.length} done
          </span>
        )}
      </h4>
      {before.length > 0 && (
        <ul aria-label={`Tasks of ${milestone.title}`}>
          {before.map((task) => {
            const address = addressOf(task.id);
            const finish = dates.get(task.id)?.finish;
            const assignees = findAssignees(task, members);
            return (
              <li key={task.id} className={`${styles.row} ${styles.task}`}>
                {isMilestone(task) ? (
                  <TaskIcon task={task} />
                ) : (
                  <StatusCircle status={task.status} name={task.title} click={clickTask(task, view, move)} />
                )}
                <Link href={address} prefetch={false} onNavigate={openInPage(address)}>
                  {task.title}
                </Link>
                {/* The sign for nobody looks like a button, and only the title is a link here. */}
                {assignees.length > 0 && <People assignees={assignees} />}
                {finish && (
                  <span className={styles.due} data-late={findLate(flagsOf(task)) !== undefined} title="Planned finish">
                    {formatDay(finish)}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canChange &&
        (isAdding ? (
          <NewTask
            projectId={project.id}
            milestone={milestone}
            members={members}
            free={findFree(milestone, tasks, dependencies)}
            onClose={() => setIsAdding(false)}
          />
        ) : (
          <button type="button" className={styles.add} aria-label={`Add a task to ${milestone.title}`} onClick={() => setIsAdding(true)}>
            <AddIcon />
            Add a task
          </button>
        ))}
    </div>
  );
}

const findBefore = (milestone: Milestone, tasks: Task[], dependencies: Dependency[]) =>
  dependencies.filter(({ successor }) => successor === milestone.id).map(({ predecessor }) => tasks.find(({ id }) => id === predecessor)!);

type NewTaskProps = {
  projectId: string;
  milestone: Milestone;
  members: Member[];
  /** The tasks that aren't linked to it yet. */
  free: Task[];
  onClose: () => void;
};

/** Adds a task that leads to a milestone, or links one that exists. It stays open to add one after another. */
function NewTask({ projectId, milestone, members, free, onClose }: NewTaskProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  const titleField = useRef<HTMLInputElement>(null);
  return (
    <form
      className={styles.form}
      aria-label={`Add a task to ${milestone.title}`}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        const assignee = String(fields.get("assignee"));
        const task = {
          milestone: milestone.id,
          title: String(fields.get("title")),
          duration: parseNumber(String(fields.get("duration"))),
          assignees: assignee ? [assignee] : [],
        };
        save(
          () => attempt(createMilestoneTask(projectId, task)),
          () => {
            form.reset();
            titleField.current?.focus();
          },
        );
      }}
      onKeyDown={(event) => event.key === "Escape" && onClose()}
    >
      <Field label="Task" refusal={{ reason: refusal, onClose: clearRefusal }}>
        <input ref={titleField} name="title" placeholder="Name the task" autoComplete="off" autoFocus required />
      </Field>
      <div className={styles.days}>
        <Field label="Days">
          <input type="number" name="duration" min={1} defaultValue={1} />
        </Field>
      </div>
      <div className={styles.assignee}>
        <Field label="Assign to">
          <select name="assignee">
            <option value="">Nobody yet</option>
            {findAssignable(members).map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className={styles.buttons}>
        <Button primary disabled={isSaving}>
          Add task
        </Button>
        <Button type="button" onClick={onClose}>
          Close
        </Button>
      </div>
      {free.length > 0 && (
        <div className={styles.or}>
          <span>Or use one that exists:</span>
          <Field label="Link a task that exists" hideLabel>
            <select
              value=""
              disabled={isSaving}
              onChange={(event) => {
                const predecessor = event.target.value;
                save(() => attempt(addDependency(projectId, { predecessor, successor: milestone.id })));
              }}
            >
              <option value="" disabled>
                Choose a task…
              </option>
              {free.map(({ id, title }) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}
    </form>
  );
}
