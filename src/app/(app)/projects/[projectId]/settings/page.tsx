import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { may } from "@/rights";
import { requirePerson } from "@/server/people";
import { getProject, listMembers } from "@/server/projects";
import { updateProject } from "../../actions";
import { ProjectForm } from "../../project-form";
import { ProjectPage } from "../project-page";

export const metadata: Metadata = { title: "Project settings" };

export default async function ProjectSettings({ params }: PageProps<"/projects/[projectId]/settings">) {
  const { projectId } = await params;
  const person = await requirePerson(`/projects/${projectId}/settings`);
  const project = await getProject(person, projectId);
  const viewer = (await listMembers(person, projectId)).find(({ id }) => id === person.id);
  if (!project || !viewer) notFound();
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
