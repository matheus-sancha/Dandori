import type { ReactNode } from "react";
import type { Member, Project } from "@/model";
import { may } from "@/rights";
import { Page } from "@/ui/page";
import { ProjectTools } from "./project-tools";

type ProjectPageProps = {
  project: Project;
  /** Who is looking at it. */
  viewer: Member;
  fill?: boolean;
  children: ReactNode;
};

/** One of a project's views, under the project's name and the tabs to the others. */
export function ProjectPage({ project, viewer, fill, children }: ProjectPageProps) {
  return (
    <Page title={project.name} tools={<ProjectTools projectId={project.id} hasSettings={may(viewer, "manage the project")} />} fill={fill}>
      {children}
    </Page>
  );
}
