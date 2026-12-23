import type { Metadata } from "next";
import { requirePerson } from "@/server/people";
import { EmptyState } from "@/ui/empty-state";
import { ActivityIcon } from "@/ui/icons";
import { Page } from "@/ui/page";

export const metadata: Metadata = { title: "Activity" };

export default async function Activity() {
  await requirePerson("/activity");
  return (
    <Page title="Activity">
      <EmptyState icon={<ActivityIcon />} title="No activity yet">
        What people and agents do in your projects will show up here.
      </EmptyState>
    </Page>
  );
}
