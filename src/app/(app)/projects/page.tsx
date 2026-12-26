import type { Metadata } from "next";
import { compareProjects, summarizeProject } from "@/project-status";
import { today } from "@/server/config";
import { requirePerson } from "@/server/people";
import { listPlans } from "@/server/projects";
import { ProjectList } from "./project-list";
import { ProjectsPage } from "./projects-page";

export const metadata: Metadata = { title: "Projects" };

export default async function Projects() {
  const plans = await listPlans(await requirePerson("/projects"));
  const day = today();
  const projects = plans.map(({ lead, ...plan }) => ({ ...summarizeProject(plan, day), ...plan.project, lead })).sort(compareProjects);
  return (
    <ProjectsPage hasProjects={projects.length > 0}>
      <ProjectList projects={projects} />
    </ProjectsPage>
  );
}
