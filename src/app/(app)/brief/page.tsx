import type { Metadata } from "next";
import { loadBriefProjects } from "@/server/brief";
import { today } from "@/server/config";
import { requirePerson } from "@/server/people";
import { groupBuckets, groupSprints, listGoals } from "@/server/projects";
import { listTags } from "@/server/tags";
import { listTeamRepos } from "@/server/team-work";
import { readOpenTask, writeViewAddress } from "../projects/[projectId]/task-address";
import { Brief } from "./brief";

export const metadata: Metadata = { title: "My brief" };

/** What someone has to do in all their projects, and the task they chose from it. */
export default async function MyBrief({ searchParams }: PageProps<"/brief">) {
  const query = await searchParams;
  const project = typeof query.project === "string" ? query.project : undefined;
  const person = await requirePerson(writeViewAddress("/brief", { project, ...readOpenTask(query) }));
  const [projects, goals, bucketsOf, sprintsOf, allTags, teamRepos] = await Promise.all([
    loadBriefProjects(person),
    listGoals(person, null),
    groupBuckets(person),
    groupSprints(person),
    listTags(),
    listTeamRepos(person),
  ]);
  const day = today();
  const views = projects.map((project) => {
    const milestones = new Set(project.tasks.map(({ id }) => id));
    return {
      ...project,
      goals: goals.filter(({ milestone }) => milestones.has(milestone)),
      buckets: bucketsOf.get(project.project.id) ?? [],
      sprints: sprintsOf.get(project.project.id) ?? [],
      allTags,
      teamRepos,
      today: day,
    };
  });
  return <Brief views={views} today={day} />;
}
