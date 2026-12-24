import type { Metadata } from "next";
import Link from "next/link";
import type { ActivityEntry } from "@/model";
import { listActivity } from "@/server/activity";
import { today } from "@/server/config";
import { requirePerson } from "@/server/people";
import { listProjects } from "@/server/projects";
import { nameAuthor } from "@/ui/author-words";
import { Avatar } from "@/ui/avatar";
import { ButtonLink } from "@/ui/button";
import { groupByDay, nameDay } from "@/ui/day";
import { EmptyState } from "@/ui/empty-state";
import { FlagLabel } from "@/ui/flag-label";
import { ActivityIcon } from "@/ui/icons";
import { Page } from "@/ui/page";
import { writeBoardAddress } from "../projects/[projectId]/board/groupings";
import { ProjectFilter } from "./project-filter";
import styles from "./activity.module.css";

export const metadata: Metadata = { title: "Activity" };

/** What happened to the tasks of all your projects, or of one of them, newest first. */
export default async function Activity({ searchParams }: PageProps<"/activity">) {
  const query = await searchParams;
  const project = typeof query.project === "string" ? query.project : undefined;
  const before = typeof query.before === "string" ? query.before : undefined;
  const person = await requirePerson(writeAddress({ project, before }));
  const [projects, { entries, hasOlder }] = await Promise.all([
    listProjects(person),
    listActivity(person, { projectId: project, before }),
  ]);
  return (
    <Page title="Activity" tools={projects.length > 1 && <ProjectFilter key={project} projects={projects} open={project} />}>
      {entries.length === 0 ? (
        <EmptyState icon={<ActivityIcon />} title="No activity yet">
          What people and agents do in your projects will show up here.
        </EmptyState>
      ) : (
        groupByDay(entries).map(([day, entries]) => (
          <section key={day} className={styles.day}>
            <h2>{nameDay(day, today())}</h2>
            <ul>
              {entries.map((entry) => (
                <Entry key={entry.id} entry={entry} />
              ))}
            </ul>
          </section>
        ))
      )}
      {hasOlder && (
        <div className={styles.older}>
          <ButtonLink href={writeAddress({ project, before: entries.at(-1)!.id })}>Older activity</ButtonLink>
        </div>
      )}
    </Page>
  );
}

function writeAddress(filter: { project?: string; before?: string }) {
  const query = new URLSearchParams(Object.entries(filter).filter(([, value]) => value !== undefined) as [string, string][]);
  return query.size > 0 ? `/activity?${query}` : "/activity";
}

function Entry({ entry }: { entry: ActivityEntry }) {
  const { author, project, task, time } = entry;
  return (
    <li>
      <Link href={writeBoardAddress(`/projects/${project.id}/board`, { task: task.id, tab: "activity" })} prefetch={false}>
        <Avatar who={author} />
        <span className={styles.entry}>
          <span>
            <strong>{nameAuthor(entry)}</strong> {entry.kind === "note" ? "posted a note" : entry.text}
          </span>
          {entry.kind === "note" && (
            <span className={styles.note}>
              {entry.isBlocked && <FlagLabel flag={{ name: "Blocked", label: "Blocked" }} />}
              <span className={styles.text}>{entry.text}</span>
            </span>
          )}
          <span className={styles.place}>
            {task.title} · {project.name} · {time}
          </span>
        </span>
      </Link>
    </li>
  );
}
