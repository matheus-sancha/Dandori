import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { Person, Project } from "@/model";
import { may } from "@/rights";
import { copyPlan, countDrift, scheduleTasks } from "@/schedule";
import { today } from "@/server/config";
import { requirePerson } from "@/server/people";
import { listBaselines, listDependencies, listSprints, listTasks, openProject } from "@/server/projects";
import { updateProject } from "../../actions";
import { ProjectForm } from "../../project-form";
import { ProjectPage } from "../project-page";
import { Baselines } from "./baselines";
import { DeleteProject } from "./delete-project";
import { Repos } from "./repos";
import { Sprints } from "./sprints";

export const metadata: Metadata = { title: "Project settings" };

export default async function ProjectSettings({ params }: PageProps<"/projects/[projectId]/settings">) {
  const { projectId } = await params;
  const person = await requirePerson(`/projects/${projectId}/settings`);
  const opened = await openProject(person, projectId);
  if (!opened) notFound();
  const { project, members, viewer } = opened;
  return (
    <ProjectPage project={project} viewer={viewer}>
      {may(viewer, "manage the project") ? (
        <>
          <ProjectForm project={project} save={updateProject.bind(null, projectId)} saveLabel="Save" />
          <Sprints projectId={projectId} sprints={await listSprints(person, projectId)} />
          <Repos projectId={projectId} repos={project.repos} />
          <Baselines projectId={projectId} baselines={await measureBaselines(person, project)} />
          <DeleteProject project={project} tasks={(await listTasks(person, projectId)).length} members={members.length} />
        </>
      ) : (
        <p>Only the project’s Lead can change its settings.</p>
      )}
    </ProjectPage>
  );
}

/** The project's baselines, each with how far its finish has moved since. */
async function measureBaselines(person: Person, project: Project) {
  const [baselines, tasks, dependencies] = await Promise.all([
    listBaselines(person, project.id),
    listTasks(person, project.id),
    listDependencies(person, project.id),
  ]);
  const plan = copyPlan(tasks, scheduleTasks(project, tasks, dependencies, today()));
  return baselines.map(({ tasks, ...baseline }) => ({ ...baseline, drift: countDrift(tasks, plan) }));
}
