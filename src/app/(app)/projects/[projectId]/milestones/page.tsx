import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePerson } from "@/server/people";
import { ProjectPage } from "../project-page";
import { loadProjectView } from "../project-view";
import { readOpenTask, writeViewAddress } from "../task-address";
import { Milestones } from "./milestones";

export const metadata: Metadata = { title: "Milestones" };

export default async function ProjectMilestones({ params, searchParams }: PageProps<"/projects/[projectId]/milestones">) {
  const { projectId } = await params;
  const address = writeViewAddress(`/projects/${projectId}/milestones`, readOpenTask(await searchParams));
  const view = await loadProjectView(await requirePerson(address), projectId);
  if (!view) notFound();
  return (
    <ProjectPage project={view.project} viewer={view.viewer}>
      <Milestones {...view} />
    </ProjectPage>
  );
}
