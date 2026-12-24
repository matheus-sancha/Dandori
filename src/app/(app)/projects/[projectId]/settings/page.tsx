import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePerson } from "@/server/people";
import { getProject } from "@/server/projects";
import { updateProject } from "../../actions";
import { ProjectForm } from "../../project-form";
import { ProjectPage } from "../project-page";

export const metadata: Metadata = { title: "Project settings" };

export default async function ProjectSettings({ params }: PageProps<"/projects/[projectId]/settings">) {
  const { projectId } = await params;
  const person = await requirePerson(`/projects/${projectId}/settings`);
  const project = await getProject(person, projectId);
  if (!project) notFound();
  return (
    <ProjectPage project={project}>
      <ProjectForm project={project} save={updateProject.bind(null, projectId)} saveLabel="Save" />
    </ProjectPage>
  );
}
