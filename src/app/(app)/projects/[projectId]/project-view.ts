import type { Person } from "@/model";
import { summarizeActivity } from "@/server/activity";
import { today } from "@/server/config";
import { listBuckets, listDependencies, listGoals, listSprints, listTasks, openProject } from "@/server/projects";
import { listTags } from "@/server/tags";
import { listTeamRepos } from "@/server/team-work";
import type { ProjectView } from "./use-project-tasks";

/** Reads what the views of a project's tasks show, or null when the project isn't there for this person. */
export async function loadProjectView(person: Person, projectId: string): Promise<ProjectView | null> {
  const opened = await openProject(person, projectId);
  if (!opened) return null;
  const { project, members, viewer } = opened;
  const [tasks, dependencies, goals, activity, buckets, sprints, allTags, teamRepos] = await Promise.all([
    listTasks(person, project.id),
    listDependencies(person, project.id),
    listGoals(person, project.id),
    summarizeActivity(person, project.id),
    listBuckets(person, project.id),
    listSprints(person, project.id),
    listTags(),
    listTeamRepos(person),
  ]);
  return { project, tasks, dependencies, goals, activity, buckets, sprints, allTags, members, viewer, teamRepos, today: today() };
}
