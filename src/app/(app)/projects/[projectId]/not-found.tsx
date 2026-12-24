import { ButtonLink } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";
import { ProjectsIcon } from "@/ui/icons";
import { Page } from "@/ui/page";

/** Says the same whether the project doesn't exist or belongs to others. */
export default function ProjectNotFound() {
  return (
    <Page title="Projects">
      <EmptyState
        icon={<ProjectsIcon />}
        title="There is no such project"
        action={<ButtonLink href="/projects">Back to Projects</ButtonLink>}
      >
        Or you aren’t a member of it.
      </EmptyState>
    </Page>
  );
}
