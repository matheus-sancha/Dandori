import type { Metadata } from "next";
import { listMilestones, summarizeProject } from "@/project-status";
import { today } from "@/server/config";
import { requirePerson } from "@/server/people";
import { listPlans } from "@/server/projects";
import { ProjectsPage } from "../projects-page";
import { Roadmap } from "./roadmap";
import { readZoom, writeRoadmapAddress } from "./roadmap-address";

export const metadata: Metadata = { title: "Roadmap" };

export default async function ProjectsRoadmap({ searchParams }: PageProps<"/projects/roadmap">) {
  const { zoom } = await searchParams;
  const plans = await listPlans(await requirePerson(writeRoadmapAddress(readZoom(zoom))));
  const day = today();
  return (
    <ProjectsPage hasProjects={plans.length > 0} fill>
      <Roadmap
        projects={plans.map((plan) => ({ ...plan.project, ...summarizeProject(plan, day), milestones: listMilestones(plan, day) }))}
        today={day}
      />
    </ProjectsPage>
  );
}
