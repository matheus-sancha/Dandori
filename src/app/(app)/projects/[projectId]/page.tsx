import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { listActivity } from "@/server/activity";
import { requirePerson } from "@/server/people";
import { listBaselines } from "@/server/projects";
import { Overview } from "./overview/overview";
import { ProjectPage } from "./project-page";
import { loadProjectView } from "./project-view";
import { readOpenTask, writeViewAddress } from "./task-address";

export const metadata: Metadata = { title: "Overview" };

/** As many of the latest entries as are read at a glance. The Activity screen has them all. */
const latestEntries = 6;

export default async function ProjectOverview({ params, searchParams }: PageProps<"/projects/[projectId]">) {
  const { projectId } = await params;
  const query = await searchParams;
  const baseline = typeof query.baseline === "string" ? query.baseline : undefined;
  const person = await requirePerson(writeViewAddress(`/projects/${projectId}`, { baseline, ...readOpenTask(query) }));
  const view = await loadProjectView(person, projectId);
  if (!view) notFound();
  const [baselines, { entries }] = await Promise.all([
    listBaselines(person, projectId),
    listActivity(person, { projectId, limit: latestEntries }),
  ]);
  return (
    <ProjectPage project={view.project} viewer={view.viewer}>
      <Overview {...view} baselines={baselines} latest={entries} />
    </ProjectPage>
  );
}
