import type { Metadata } from "next";
import { today } from "@/server/config";
import { requirePerson } from "@/server/people";
import { Page } from "@/ui/page";
import { createProject } from "../actions";
import { ProjectForm } from "../project-form";

export const metadata: Metadata = { title: "New project" };

export default async function NewProject() {
  await requirePerson("/projects/new");
  return (
    <Page title="New project">
      <ProjectForm project={{ name: "", startDate: today() }} save={createProject} saveLabel="Create the project" />
    </Page>
  );
}
