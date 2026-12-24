import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { today } from "@/server/config";
import { requirePerson } from "@/server/people";
import { getProject, listTasks } from "@/server/projects";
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
  return (
    <ProjectPage project={project} fill>
      <Board project={project} tasks={await listTasks(person, project.id)} today={today()} />
    </ProjectPage>
  );
}
