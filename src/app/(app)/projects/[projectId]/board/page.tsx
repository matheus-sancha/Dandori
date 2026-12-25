import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePerson } from "@/server/people";
import { readHeldBy } from "../held-by";
import { ProjectPage } from "../project-page";
import { loadProjectView } from "../project-view";
import { readOpenTask } from "../task-address";
import { Board } from "./board";
import { readGrouping, writeBoardAddress } from "./groupings";

export const metadata: Metadata = { title: "Board" };

export default async function ProjectBoard({ params, searchParams }: PageProps<"/projects/[projectId]/board">) {
  const { projectId } = await params;
  const query = await searchParams;
  const address = { group: readGrouping(query.group), held: readHeldBy(query.held), ...readOpenTask(query) };
  const view = await loadProjectView(await requirePerson(writeBoardAddress(`/projects/${projectId}/board`, address)), projectId);
  if (!view) notFound();
  return (
    <ProjectPage project={view.project} viewer={view.viewer} fill>
      <Board {...view} />
    </ProjectPage>
  );
}
