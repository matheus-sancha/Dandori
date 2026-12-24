import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePerson } from "@/server/people";
import { getProject, listMembers, listPeopleToAdd } from "@/server/projects";
import { ProjectPage } from "../project-page";
import { Members } from "./members";

export const metadata: Metadata = { title: "Members" };

export default async function ProjectMembers({ params }: PageProps<"/projects/[projectId]/members">) {
  const { projectId } = await params;
  const person = await requirePerson(`/projects/${projectId}/members`);
  const project = await getProject(person, projectId);
  if (!project) notFound();
  const [members, peopleToAdd] = await Promise.all([listMembers(person, project.id), listPeopleToAdd(person, project.id)]);
  const viewer = members.find(({ id }) => id === person.id);
  if (!viewer) notFound();
  return (
    <ProjectPage project={project} viewer={viewer}>
      <Members projectId={project.id} members={members} viewer={viewer} peopleToAdd={peopleToAdd} />
    </ProjectPage>
  );
}
