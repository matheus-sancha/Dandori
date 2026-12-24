import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { today } from "@/server/config";
import { requirePerson } from "@/server/people";
import { listBuckets, listTasks, openProject } from "@/server/projects";
import { listTags } from "@/server/tags";
import { ProjectPage } from "../project-page";
import { Board } from "./board";
import { readGrouping, writeBoardAddress } from "./groupings";

export const metadata: Metadata = { title: "Board" };

export default async function ProjectBoard({ params, searchParams }: PageProps<"/projects/[projectId]/board">) {
  const { projectId } = await params;
  const { group, task } = await searchParams;
  const address = { group: readGrouping(group), task: typeof task === "string" ? task : undefined };
  const person = await requirePerson(writeBoardAddress(`/projects/${projectId}/board`, address));
  const opened = await openProject(person, projectId);
  if (!opened) notFound();
  const { project, members, viewer } = opened;
  const [tasks, buckets, tags] = await Promise.all([listTasks(person, project.id), listBuckets(person, project.id), listTags()]);
  return (
    <ProjectPage project={project} viewer={viewer} fill>
      <Board project={project} tasks={tasks} buckets={buckets} allTags={tags} members={members} viewer={viewer} today={today()} />
    </ProjectPage>
  );
}
