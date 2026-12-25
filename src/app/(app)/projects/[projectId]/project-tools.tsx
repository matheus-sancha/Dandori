"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Choices } from "@/ui/choices";
import { Tabs } from "@/ui/tabs";
import { readHeldBy, showHeldBy, type HeldBy } from "./held-by";
import styles from "./project-tools.module.css";
import { writeViewAddress } from "./task-address";

type ProjectToolsProps = {
  projectId: string;
  /** Whether the viewer may change the project's settings. */
  hasSettings: boolean;
};

const choices: { name: string; value: HeldBy | undefined }[] = [
  { name: "All", value: undefined },
  { name: "People", value: "people" },
  { name: "Agents", value: "agents" },
];

/** The tabs to a project's views, and whose tasks they show. That stays the same from one view of its tasks to another. */
export function ProjectTools({ projectId, hasSettings }: ProjectToolsProps) {
  const pathname = usePathname();
  const heldBy = readHeldBy(useSearchParams().get("held"));
  const path = `/projects/${projectId}`;
  const views = [
    { name: "Overview", path },
    { name: "Board", path: `${path}/board` },
    { name: "Grid", path: `${path}/grid` },
    { name: "Gantt", path: `${path}/gantt` },
  ].map((view) => ({ name: view.name, isOpen: view.path === pathname, path: writeViewAddress(view.path, { held: heldBy }) }));
  const openView = views.find(({ isOpen }) => isOpen);
  return (
    <>
      <Tabs
        label="Project views"
        tabs={[
          ...views,
          { name: "Milestones", path: `${path}/milestones` },
          { name: "Members", path: `${path}/members` },
          ...(hasSettings ? [{ name: "Settings", path: `${path}/settings` }] : []),
        ]}
        openPath={openView?.path}
      />
      {openView && (
        <div className={styles.heldBy}>
          <Choices label="Show tasks held by" options={choices} value={heldBy} onChange={showHeldBy} />
        </div>
      )}
    </>
  );
}
