import type { Metadata } from "next";
import { requirePerson } from "@/server/people";
import { ButtonLink } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";
import { ProjectsIcon } from "@/ui/icons";
import { Page } from "@/ui/page";

export const metadata: Metadata = { title: "New project" };

export default async function NewProject() {
  await requirePerson("/projects/new");
  return (
    <Page title="New project">
      <EmptyState
        icon={<ProjectsIcon />}
        title="Not yet"
        action={<ButtonLink href="/projects">Back to Projects</ButtonLink>}
      >
        Creating a project is the next thing being built.
      </EmptyState>
    </Page>
  );
}
