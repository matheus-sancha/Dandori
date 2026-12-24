"use client";

import { useRouter } from "next/navigation";
import type { Project } from "@/model";
import styles from "./activity.module.css";

/** Chooses between the activity of all projects and that of one. */
export function ProjectFilter({ projects, open }: { projects: Project[]; open?: string }) {
  const router = useRouter();
  return (
    <label className={styles.filter}>
      Project
      <select defaultValue={open} onChange={({ target }) => router.push(target.value ? `/activity?project=${target.value}` : "/activity")}>
        <option value="">All projects</option>
        {projects.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
