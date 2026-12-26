import { cache } from "react";
import { isNeed, listBrief, listWaiting, type BriefItem, type BriefProject } from "@/brief";
import type { Person } from "@/model";
import { summarizeActivity } from "./activity";
import { today } from "./config";
import { groupMembers, listDependencies, listProjects, listTasks } from "./projects";

/** What someone's brief follows from: each of their projects with its tasks. A page and the frame around it share one read. */
export const loadBriefProjects = cache(async (person: Person): Promise<BriefProject[]> => {
  const [projects, tasks, dependencies, membersOf, activity] = await Promise.all([
    listProjects(person),
    listTasks(person, null),
    listDependencies(person, null),
    groupMembers(person),
    summarizeActivity(person, null),
  ]);
  const projectOf = new Map(tasks.map((task) => [task.id, task.projectId]));
  const tasksIn = Map.groupBy(tasks, ({ projectId }) => projectId);
  const dependenciesIn = Map.groupBy(dependencies, ({ successor }) => projectOf.get(successor));
  return projects.flatMap((project) => {
    const members = membersOf.get(project.id) ?? [];
    const viewer = members.find(({ id }) => id === person.id);
    // Someone can be taken out of a project between two of the reads.
    if (!viewer) return [];
    const tasks = tasksIn.get(project.id) ?? [];
    return {
      project,
      tasks,
      dependencies: dependenciesIn.get(project.id) ?? [],
      members,
      viewer,
      activity: Object.fromEntries(tasks.flatMap(({ id }) => (activity[id] ? [[id, activity[id]]] : []))),
    };
  });
});

/** What the daily email tells this person about, in all their projects, the most pressing first. */
export const waitsFor = async (person: Person) => listWaiting(await loadBriefProjects(person), today());

/** What waits for this person in all their projects, the most pressing first, each with the reason why. */
export const needsYou = async (person: Person): Promise<BriefItem[]> => listBrief(await loadBriefProjects(person), today()).filter(isNeed);
