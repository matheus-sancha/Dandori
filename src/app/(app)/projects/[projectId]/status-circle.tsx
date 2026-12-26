import type { TaskStatus } from "@/model";
import { CheckmarkIcon } from "@/ui/icons";
import { StatusIcon } from "@/ui/status-icon";
import type { CircleClick } from "./complete";
import styles from "./status-circle.module.css";

type StatusCircleProps = {
  status: TaskStatus;
  /** What a click does, or null where it does nothing. */
  click: CircleClick | null;
  /** What it completes or reopens, in words. */
  name: string;
};

/** The circle before the title of a task or subtask, which completes it, as in Planner. */
export const StatusCircle = ({ status, click, name }: StatusCircleProps) =>
  click ? (
    <button type="button" className={styles.circle} aria-label={`${click.does} ${name}`} title={click.does} onClick={click.run}>
      <StatusIcon status={status} />
      {click.does === "Complete" && (
        <span className={styles.preview}>
          <CheckmarkIcon />
        </span>
      )}
    </button>
  ) : (
    <span className={styles.circle}>
      <StatusIcon status={status} />
    </span>
  );

/* A link can't hold a button. So where a whole card or row is a link, its circle lies over the link, at the spot that the
   link keeps for it. The two find each other by an id, inside the nearest element with the class `circleScope`. */

export const circleScope = styles.scope;
const anchorOf = (id: string) => `--circle-${id}`;

/** The spot in the link. Its icon shows where nothing can be clicked, and in a browser that can't put the circle over it. */
export const CircleSpot = ({ id, status, click }: { id: string; status: TaskStatus; click: CircleClick | null }) =>
  click ? (
    <span className={styles.spot} style={{ anchorName: anchorOf(id) }}>
      <StatusIcon status={status} />
    </span>
  ) : (
    <StatusIcon status={status} />
  );

/** The circle over that spot. It goes beside the link. */
export const CircleOverLink = ({ id, small, ...circle }: StatusCircleProps & { id: string; small?: boolean }) =>
  circle.click && (
    <span className={styles.over} data-small={small} style={{ positionAnchor: anchorOf(id) }}>
      <StatusCircle {...circle} />
    </span>
  );
