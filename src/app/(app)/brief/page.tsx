import type { Metadata } from "next";
import { requirePerson } from "@/server/people";
import { EmptyState } from "@/ui/empty-state";
import { BriefIcon } from "@/ui/icons";
import { Page } from "@/ui/page";

export const metadata: Metadata = { title: "My brief" };

export default async function MyBrief() {
  await requirePerson("/brief");
  return (
    <Page title="My brief">
      <EmptyState icon={<BriefIcon />} title="Nothing needs you">
        Tasks that wait for you, that you’re working on and that come next will show up here.
      </EmptyState>
    </Page>
  );
}
