import type { ReactNode } from "react";
import type { Project } from "@/model";
import { Page } from "@/ui/page";
import { Tabs } from "@/ui/tabs";

/** One of a project's views, under the project's name and the tabs to the others. */
export function ProjectPage({ project, fill, children }: { project: Project; fill?: boolean; children: ReactNode }) {
  const tabs = [
    { name: "Board", path: `/projects/${project.id}/board` },
    { name: "Settings", path: `/projects/${project.id}/settings` },
  ];
  return (
    <Page title={project.name} tools={<Tabs label="Project views" tabs={tabs} />} fill={fill}>
      {children}
    </Page>
  );
}
