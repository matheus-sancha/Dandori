import Link from "next/link";
import type { ProjectSummary } from "@/project-status";
import { Avatar } from "@/ui/avatar";
import { formatDay } from "@/ui/day";
import { ProgressBar } from "@/ui/progress-bar";
import { ProjectStatusLabel } from "@/ui/project-status-label";
import styles from "./project-list.module.css";

type ListedProject = ProjectSummary & { id: string; name: string; lead: string };

const columns = ["Project", "Status", "Progress", "Next milestone", "Finish", "Lead"];

/** How each project is doing, in the order it gets them. On a phone each is its name, its progress and its status. */
export const ProjectList = ({ projects }: { projects: ListedProject[] }) => (
  <div role="table" aria-label="Projects" className={styles.list}>
    <div role="row" className={`${styles.row} ${styles.header}`}>
      {columns.map((column) => (
        <span key={column} role="columnheader">
          {column}
        </span>
      ))}
    </div>
    {projects.map(({ id, name, lead, status, progress, nextMilestone, finish }) => (
      <div key={id} role="row" className={styles.row}>
        <span role="cell">
          <Link href={`/projects/${id}`} className={styles.name}>
            {name}
          </Link>
        </span>
        <span role="cell" className={styles.status}>
          <ProjectStatusLabel status={status} />
        </span>
        <span role="cell" className={styles.progress}>
          {progress !== null && (
            <>
              <span className={styles.track}>
                <ProgressBar progress={progress} />
              </span>
              {progress}%
            </>
          )}
        </span>
        <span role="cell" className={styles.wide}>
          {nextMilestone && (
            <>
              {nextMilestone.title} <small data-late={nextMilestone.isLate}>{formatDay(nextMilestone.day)}</small>
            </>
          )}
        </span>
        <span role="cell" className={styles.wide}>
          {finish && formatDay(finish)}
        </span>
        <span role="cell" className={`${styles.wide} ${styles.lead}`}>
          <Avatar who={{ kind: "person", name: lead }} small />
          {lead}
        </span>
      </div>
    ))}
  </div>
);
