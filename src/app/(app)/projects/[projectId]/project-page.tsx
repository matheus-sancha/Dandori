import type { ReactNode } from "react";
import type { Member, Project } from "@/model";
import { may } from "@/rights";
import { Page } from "@/ui/page";
import { Tabs } from "@/ui/tabs";

type ProjectPageProps = {
  project: Project;
  /** Who is looking at it. */
  viewer: Member;
  fill?: boolean;
  children: ReactNode;
};

/** One of a project's views, under the project's name and the tabs to the others. */
export function ProjectPage({ project, viewer, fill, children }: ProjectPageProps) {
  const tabs = [
    { name: "Overview", path: `/projects/${project.id}` },
    { name: "Board", path: `/projects/${project.id}/board` },
    { name: "Grid", path: `/projects/${project.id}/grid` },
    { name: "Gantt", path: `/projects/${project.id}/gantt` },
    { name: "Milestones", path: `/projects/${project.id}/milestones` },
    { name: "Members", path: `/projects/${project.id}/members` },
    ...(may(viewer, "manage the project") ? [{ name: "Settings", path: `/projects/${project.id}/settings` }] : []),
  ];
  return (
    <Page title={project.name} tools={<Tabs label="Project views" tabs={tabs} />} fill={fill}>
      {children}
    </Page>
  );
}
