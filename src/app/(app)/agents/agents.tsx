"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import type { AgentWork } from "@/model";
import { Avatar } from "@/ui/avatar";
import { EmptyState } from "@/ui/empty-state";
import { AgentsIcon } from "@/ui/icons";
import { Page } from "@/ui/page";
import { Tabs } from "@/ui/tabs";
import { useLatest } from "../use-latest";
import { AgentTasks } from "./agent-tasks";
import styles from "./agents.module.css";
import { LastContact, listInTouch } from "./contacts";
import inTouchStyles from "./in-touch.module.css";
import { OrgChart } from "./org-chart";
import { readView, viewCookie, type AgentsView } from "./view";
import { isWorking, Workbench } from "./workbench";

type AgentsProps = {
  fromServer: AgentWork[];
  /** The id of the person who is looking. */
  viewer: string;
  /** What shows when the address doesn't say. */
  lastView: AgentsView;
  /** In how many repos the viewer's own team builds. */
  teamRepoCount: number;
};

/** How often the open screen looks for what changed. */
const pause = 20_000;

const addressOf = (view: AgentsView) => `/agents?view=${view}`;
const tabs = [
  { name: "Cards", path: addressOf("cards") },
  { name: "Org chart", path: addressOf("chart") },
];

/** Every agent with what it is working on, as cards or as an org chart. It stays up to date while the screen is open. */
export function Agents({ fromServer, viewer, lastView, teamRepoCount }: AgentsProps) {
  const { latest: agents, isBehind } = useLatest("/agents/work", fromServer, pause);
  const view = readView(useSearchParams().get("view")) ?? lastView;
  useEffect(() => {
    document.cookie = `${viewCookie}=${view}; path=/agents; max-age=${365 * 24 * 60 * 60}; samesite=lax`;
  }, [view]);

  const isEmpty = agents.length === 0 && (view === "cards" || teamRepoCount === 0);
  const isChart = view === "chart" && !isEmpty;
  const behind = (
    <p role="status" className={styles.behind}>
      {isBehind && "Dandori can’t be reached, so this may be out of date."}
    </p>
  );
  return (
    <Page
      title="Agents"
      fill={isChart}
      tools={
        <Tabs
          label="Ways to see the agents"
          tabs={tabs}
          openPath={addressOf(view)}
          onOpen={(address) => window.history.replaceState(null, "", address)}
        />
      }
    >
      {isChart ? (
        <OrgChart agents={agents} viewer={viewer} teamRepoCount={teamRepoCount}>
          {behind}
        </OrgChart>
      ) : (
        <>
          {behind}
          {isEmpty ? (
            <EmptyState icon={<AgentsIcon />} title="No agents yet">
              Create an agent in Settings and add it to a project under Members. What it is working on will show up here.
            </EmptyState>
          ) : (
            <Cards agents={agents} viewer={viewer} />
          )}
        </>
      )}
    </Page>
  );
}

function Cards({ agents, viewer }: { agents: AgentWork[]; viewer: string }) {
  const inTouch = listInTouch(agents);
  return (
    <ul className={styles.agents}>
      {agents.map((work) => {
        const { agent, tasks, lastReport } = work;
        const isBlocked = tasks.some(({ isBlocked }) => isBlocked);
        const look = inTouch.has(agent.id) && !isBlocked ? `${styles.agent} ${inTouchStyles.edge}` : styles.agent;
        return (
          <li key={agent.id} className={look} data-blocked={isBlocked || undefined}>
            <header>
              <Avatar who={agent} />
              <h2>{agent.name}</h2>
              {agent.owner.id !== viewer && <small>Agent of {agent.owner.name}</small>}
              <LastContact work={work} agents={agents} />
            </header>
            {isWorking(work) && (
              <div className={styles.bench}>
                <Workbench icon={agent.icon} />
              </div>
            )}
            <AgentTasks tasks={tasks} lastReport={lastReport} />
          </li>
        );
      })}
    </ul>
  );
}
