import type { Member, Task } from "@/model";
import { may, mayReview } from "@/rights";
import { countDays } from "@/schedule";
import { Button } from "@/ui/button";
import { StatusIcon } from "@/ui/status-icon";
import styles from "./review.module.css";

type ReviewProps = {
  task: Task;
  members: Member[];
  viewer: Member;
  /** The day it was moved to In Review, or null while that is still being saved. */
  since: string | null;
  today: string;
  onHandOver: () => void;
  onApprove: () => void;
  onSendBack: () => void;
};

/** How long a task has waited for its review, and what the viewer can do about it. */
export function Review({ task, members, viewer, since, today, onHandOver, onApprove, onSendBack }: ReviewProps) {
  const reviewer = members.find(({ id }) => id === task.reviewer);
  if (task.status === "In Review") {
    const isTheirs = mayReview(viewer, task);
    return (
      <div className={styles.review}>
        <p>
          <StatusIcon status="In Review" />
          {describeWait(since, today)}
          {reviewer && `, waiting for ${isTheirs ? "you" : reviewer.name}`}
        </p>
        {isTheirs && (
          <div>
            <Button type="button" primary onClick={onApprove}>
              Approve
            </Button>
            <Button type="button" onClick={onSendBack}>
              Send back
            </Button>
          </div>
        )}
      </div>
    );
  }
  const isBeingWorkedOn = task.status === "On Going" || task.status === "Paused";
  if (!reviewer || !isBeingWorkedOn || !may(viewer, "change a task", task)) return null;
  return (
    <div className={styles.review}>
      <p>{reviewer.name} reviews this task when it is done.</p>
      <div>
        <Button type="button" onClick={onHandOver}>
          Hand over for review
        </Button>
      </div>
    </div>
  );
}

export function describeWait(since: string | null, today: string): string {
  const days = since ? countDays(since, today) : 0;
  if (days === 0) return "In review since today";
  return days === 1 ? "In review for 1 day" : `In review for ${days} days`;
}
