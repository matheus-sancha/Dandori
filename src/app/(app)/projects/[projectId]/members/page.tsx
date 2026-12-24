import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePerson } from "@/server/people";
import { listPeopleToAdd, openProject } from "@/server/projects";
import { ProjectPage } from "../project-page";
import { Members } from "./members";

export const metadata: Metadata = { title: "Members" };

export default async function ProjectMembers({ params }: PageProps<"/projects/[projectId]/members">) {
  const { projectId } = await params;
  const person = await requirePerson(`/projects/${projectId}/members`);
  const opened = await openProject(person, projectId);
  if (!opened) notFound();
  const { project, members, viewer } = opened;
  return (
    <ProjectPage project={project} viewer={viewer}>
      <Members projectId={project.id} members={members} viewer={viewer} peopleToAdd={await listPeopleToAdd(person, project.id)} />
    </ProjectPage>
  );
}
