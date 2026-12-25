"use client";

import { useRouter } from "next/navigation";
import type { Project } from "@/model";
import styles from "./project-filter.module.css";

type ProjectFilterProps = {
  /** The screen that it filters. */
  path: "/activity" | "/brief";
  projects: Pick<Project, "id" | "name">[];
  open?: string;
};

/** Chooses between what a screen shows of all projects and of one. */
export function ProjectFilter({ path, projects, open }: ProjectFilterProps) {
  const router = useRouter();
  return (
    <label className={styles.filter}>
      Project
      <select defaultValue={open} onChange={({ target }) => router.push(target.value ? `${path}?project=${target.value}` : path)}>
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
