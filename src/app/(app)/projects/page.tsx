import type { Metadata } from "next";
import { compareProjects, summarizeProject } from "@/project-status";
import { today } from "@/server/config";
import { requirePerson } from "@/server/people";
import { listPlans } from "@/server/projects";
import { ButtonLink } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";
import { ProjectsIcon } from "@/ui/icons";
import { Page } from "@/ui/page";
import { ProjectList } from "./project-list";
import styles from "./projects.module.css";

export const metadata: Metadata = { title: "Projects" };

export default async function Projects() {
  const plans = await listPlans(await requirePerson("/projects"));
  const day = today();
  const projects = plans.map(({ lead, ...plan }) => ({ ...summarizeProject(plan, day), ...plan.project, lead })).sort(compareProjects);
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
      <ProjectList projects={projects} />
    </Page>
  );
}
