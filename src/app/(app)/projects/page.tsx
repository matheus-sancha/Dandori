import type { Metadata } from "next";
import Link from "next/link";
import { requirePerson } from "@/server/people";
import { listProjects } from "@/server/projects";
import { ButtonLink } from "@/ui/button";
import { formatDay } from "@/ui/day";
import { EmptyState } from "@/ui/empty-state";
import { ProjectsIcon } from "@/ui/icons";
import { Page } from "@/ui/page";
import styles from "./projects.module.css";

export const metadata: Metadata = { title: "Projects" };

export default async function Projects() {
  const projects = await listProjects(await requirePerson("/projects"));
  const create = (
    <ButtonLink primary href="/projects/new">
      Create a project
    </ButtonLink>
  );

  if (projects.length === 0) {
    return (
      <Page title="Projects">
        <EmptyState icon={<ProjectsIcon />} title="No projects yet" action={create}>
          A project holds the plan for one goal, and the people and agents working on it.
        </EmptyState>
      </Page>
    );
  }
  return (
    <Page title="Projects" tools={<div className={styles.create}>{create}</div>}>
      <ul className={styles.list}>
        {projects.map(({ id, name, startDate }) => (
          <li key={id}>
            <Link href={`/projects/${id}/board`}>
              <strong>{name}</strong>
              <span className={styles.start}>Starts {formatDay(startDate)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Page>
  );
}
