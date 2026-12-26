"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { briefGroups, isNeed, listBrief, type BriefItem } from "@/brief";
import { workOutTasks } from "@/project-tasks";
import { formatDay } from "@/ui/day";
import { EmptyState } from "@/ui/empty-state";
import { BriefIcon, ChevronRightIcon } from "@/ui/icons";
import { Page } from "@/ui/page";
import { useReportNeedsYou } from "../needs-you-count";
import { ProjectFilter } from "../project-filter";
import { clickTask, type CircleClick } from "../projects/[projectId]/complete";
import { OpenTask } from "../projects/[projectId]/open-task";
import { CircleOverLink, circleScope, CircleSpot } from "../projects/[projectId]/status-circle";
import { openInPage, writeViewAddress, type OpenTaskAddress } from "../projects/[projectId]/task-address";
import { useTaskMoves, type ProjectView } from "../projects/[projectId]/use-project-tasks";
import styles from "./brief.module.css";

/** What someone has to do in all their projects, or in the one that they filter by. */
export function Brief({ views: savedViews, today }: { views: ProjectView[]; today: string }) {
  const query = useSearchParams();
  const { tasks, ...moves } = useTaskMoves(savedViews.flatMap(({ tasks }) => tasks));
  const tasksIn = Map.groupBy(tasks, ({ projectId }) => projectId);
  const views = savedViews.map((view) => ({ ...view, tasks: tasksIn.get(view.project.id) ?? [] }));
  const items = listBrief(views, today);
  useReportNeedsYou(items.filter(isNeed).length);

  const projects = views.map(({ project }) => project);
  const filter = projects.find(({ id }) => id === query.get("project"))?.id;
  return (
    <Page title="My brief" fill tools={projects.length > 1 && <ProjectFilter key={filter} path="/brief" projects={projects} open={filter} />}>
      <ListAndTask
        // Another project starts with its own first task.
        key={filter}
        items={filter ? items.filter(({ project }) => project.id === filter) : items}
        views={views}
        moves={moves}
        filter={filter}
        namesProjects={!filter && projects.length > 1}
      />
    </Page>
  );
}

type ListAndTaskProps = {
  items: BriefItem[];
  views: ProjectView[];
  moves: Omit<ReturnType<typeof useTaskMoves>, "tasks">;
  /** The id of the only project whose tasks are listed. */
  filter: string | undefined;
  /** Whether each task says which project it is in. */
  namesProjects: boolean;
};

/** The list with the chosen task beside it, or in a window over it where there is no room. */
function ListAndTask({ items, views, moves, filter, namesProjects }: ListAndTaskProps) {
  const query = useSearchParams();
  const isWide = useIsWide();
  // It stays open after it was dealt with, so that no other task takes its place under the pointer.
  const [firstTask] = useState(() => items.find(({ group }) => group !== "Later")?.task.id);
  const open = query.get("task") ?? (isWide ? firstTask : undefined);
  const view = views.find(({ tasks }) => tasks.some(({ id }) => id === open));
  const writeAddress = (open: OpenTaskAddress) => writeViewAddress("/brief", { project: filter, ...open });

  // Without a task, any project will do to say why the last change to one was refused.
  const openView = view ?? views[0];
  const task = openView && (
    <OpenTask
      view={openView}
      tasks={{ ...moves, tasks: openView.tasks, ...workOutTasks(openView, openView.today) }}
      writeAddress={writeAddress}
      beside={isWide ? { firstTask } : undefined}
    />
  );
  const inGroup = Map.groupBy(items, ({ group }) => group);
  const list = (
    <div className={styles.list}>
      {items.length === 0 ? (
        <EmptyState icon={<BriefIcon />} title="Nothing needs you">
          Tasks that wait for you, that you’re working on and that come next will show up here.
        </EmptyState>
      ) : (
        briefGroups.map((group) => {
          const items = inGroup.get(group);
          if (!items) {
            return (
              group === "Needs you" && (
                <section key={group} aria-label={group}>
                  <h2>{group}</h2>
                  <p>Nothing needs you now.</p>
                </section>
              )
            );
          }
          const rows = (
            <ul>
              {items.map((item) => (
                <Row
                  key={item.task.id}
                  item={item}
                  click={clickTask(item.task, views.find(({ project }) => project.id === item.project.id)!, moves.move)}
                  address={writeAddress({ task: item.task.id })}
                  isOpen={item.task.id === open}
                  namesProject={namesProjects}
                />
              ))}
            </ul>
          );
          return (
            <section key={group} aria-label={group}>
              {group === "Later" ? (
                <details>
                  <summary>
                    <ChevronRightIcon />
                    <h2>{group}</h2> {items.length}
                  </summary>
                  {rows}
                </details>
              ) : (
                <>
                  <h2>{group}</h2>
                  {rows}
                </>
              )}
            </section>
          );
        })
      )}
    </div>
  );

  if (!isWide || (items.length === 0 && !view)) {
    return (
      <>
        {task}
        {list}
      </>
    );
  }
  return (
    <div className={styles.panes}>
      {list}
      <div className={styles.task}>
        {task}
        {!view && <p className={styles.hint}>Choose a task to see it here.</p>}
      </div>
    </div>
  );
}

type RowProps = { item: BriefItem; click: CircleClick | null; address: string; isOpen: boolean; namesProject: boolean };

function Row({ item: { task, project, why, finish }, click, address, isOpen, namesProject }: RowProps) {
  return (
    <li className={circleScope}>
      <Link href={address} className={styles.row} aria-current={isOpen || undefined} prefetch={false} onNavigate={openInPage(address)}>
        <CircleSpot id={task.id} status={task.status} click={click} />
        <strong>{task.title}</strong>
        <span className={styles.day}>{formatDay(finish)}</span>
        <span className={styles.why}>{why}</span>
        {namesProject && <span className={styles.project}>{project.name}</span>}
      </Link>
      <CircleOverLink id={task.id} status={task.status} name={task.title} click={click} />
    </li>
  );
}

/** From where there is room for a task beside the list. The style sheet has the same width. */
const wide = "(min-width: 1000px)";

function useIsWide() {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(wide);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia(wide).matches,
    // The server can't tell. The style sheet hides the task until the browser can, where there is no room for it.
    () => true,
  );
}
