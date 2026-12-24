import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { today } from "@/server/config";
import { requirePerson } from "@/server/people";
import { getProject, listMembers, listTasks } from "@/server/projects";
import { ProjectPage } from "../project-page";
import { Board } from "./board";

export const metadata: Metadata = { title: "Board" };

export default async function ProjectBoard({ params, searchParams }: PageProps<"/projects/[projectId]/board">) {
  const { projectId } = await params;
  const { task } = await searchParams;
  const path = `/projects/${projectId}/board`;
  const person = await requirePerson(typeof task === "string" ? `${path}?task=${encodeURIComponent(task)}` : path);
  const project = await getProject(person, projectId);
  if (!project) notFound();
  const [tasks, members] = await Promise.all([listTasks(person, project.id), listMembers(person, project.id)]);
  const viewer = members.find(({ id }) => id === person.id);
  if (!viewer) notFound();
  return (
    <ProjectPage project={project} viewer={viewer} fill>
      <Board project={project} tasks={tasks} members={members} viewer={viewer} today={today()} />
    </ProjectPage>
  );
}
