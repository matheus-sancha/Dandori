import type { ReactNode } from "react";
import { ButtonLink } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";
import { ProjectsIcon } from "@/ui/icons";
import { Page } from "@/ui/page";
import { Tabs } from "@/ui/tabs";
import styles from "./projects.module.css";

const views = [
  { name: "List", path: "/projects" },
  { name: "Roadmap", path: "/projects/roadmap" },
];

type ProjectsPageProps = {
  /** Whether there is anything to show. Without any projects the page offers to create one instead. */
  hasProjects: boolean;
  fill?: boolean;
  children: ReactNode;
};

/** One of the views of all someone's projects, under the tabs to the other. */
export function ProjectsPage({ hasProjects, fill, children }: ProjectsPageProps) {
  const create = (
    <ButtonLink primary href="/projects/new">
      Create a project
    </ButtonLink>
  );
  if (!hasProjects) {
    return (
      <Page title="Projects">
        <EmptyState icon={<ProjectsIcon />} title="No projects yet" action={create}>
          A project holds the plan for one goal, and the people and agents working on it.
        </EmptyState>
      </Page>
    );
  }
  const tools = (
    <>
      <Tabs label="Views of your projects" tabs={views} />
      <div className={styles.create}>{create}</div>
    </>
  );
  return (
    <Page title="Projects" tools={tools} fill={fill}>
      {children}
    </Page>
  );
}
