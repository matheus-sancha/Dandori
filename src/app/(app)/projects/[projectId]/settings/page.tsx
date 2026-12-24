import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { may } from "@/rights";
import { requirePerson } from "@/server/people";
import { openProject } from "@/server/projects";
import { updateProject } from "../../actions";
import { ProjectForm } from "../../project-form";
import { ProjectPage } from "../project-page";

export const metadata: Metadata = { title: "Project settings" };

export default async function ProjectSettings({ params }: PageProps<"/projects/[projectId]/settings">) {
  const { projectId } = await params;
  const person = await requirePerson(`/projects/${projectId}/settings`);
  const opened = await openProject(person, projectId);
  if (!opened) notFound();
  const { project, viewer } = opened;
  return (
    <ProjectPage project={project} viewer={viewer}>
      {may(viewer, "manage the project") ? (
        <ProjectForm project={project} save={updateProject.bind(null, projectId)} saveLabel="Save" />
      ) : (
        <p>Only the project’s Lead can change its settings.</p>
      )}
    </ProjectPage>
  );
}
