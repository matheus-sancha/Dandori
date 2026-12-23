import type { Metadata } from "next";
import { requirePerson } from "@/server/people";
import { ButtonLink } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";
import { ProjectsIcon } from "@/ui/icons";
import { Page } from "@/ui/page";

export const metadata: Metadata = { title: "Projects" };

export default async function Projects() {
  await requirePerson("/projects");
  return (
    <Page title="Projects">
      <EmptyState
        icon={<ProjectsIcon />}
        title="No projects yet"
        action={
          <ButtonLink primary href="/projects/new">
            Create a project
          </ButtonLink>
        }
      >
        A project holds the plan for one goal, and the people and agents working on it.
      </EmptyState>
    </Page>
  );
}
