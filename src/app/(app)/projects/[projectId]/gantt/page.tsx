import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePerson } from "@/server/people";
import { ProjectPage } from "../project-page";
import { loadProjectView } from "../project-view";
import { readOpenTask } from "../task-address";
import { Gantt } from "./gantt";
import { readShown, writeGanttAddress } from "./gantt-address";

export const metadata: Metadata = { title: "Gantt" };

export default async function ProjectGantt({ params, searchParams }: PageProps<"/projects/[projectId]/gantt">) {
  const { projectId } = await params;
  const query = await searchParams;
  const address = { ...readShown(query), ...readOpenTask(query) };
  const view = await loadProjectView(await requirePerson(writeGanttAddress(`/projects/${projectId}/gantt`, address)), projectId);
  if (!view) notFound();
  return (
    <ProjectPage project={view.project} viewer={view.viewer} fill>
      <Gantt {...view} />
    </ProjectPage>
  );
}
