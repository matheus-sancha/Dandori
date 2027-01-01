import Link from "next/link";
import type { ReactNode } from "react";
import type { AgentWork } from "@/model";
import { Avatar } from "@/ui/avatar";
import { BlockedIcon, HalfCircleIcon } from "@/ui/icons";
import { AgentTasks } from "./agent-tasks";
import { BenchPlace, ChartCard, Status } from "./chart-card";
import { LastContact, listInTouch } from "./contacts";
import styles from "./org-chart.module.css";
import { Signals } from "./signals";
import { TeamCard } from "./team-card";
import { isWorking, Workbench } from "./workbench";

type OrgChartProps = {
  agents: AgentWork[];
  /** The id of the person who is looking. */
  viewer: string;
  teamRepoCount: number;
  /** What is said above the chart. */
  children: ReactNode;
};

/**
 * The agents with a line from each to the one it reports to. They are in the order of their names, and not of what they do,
 * so that a card keeps its place when that changes.
 */
export function OrgChart({ agents, viewer, teamRepoCount, children }: OrgChartProps) {
  const reportsOf = (managerId: string | null) =>
    agents.filter(({ reportsTo }) => reportsTo === managerId).sort((a, b) => a.agent.name.localeCompare(b.agent.name, "en"));
  const top = reportsOf(null);
  const hasReports = ({ agent }: AgentWork) => agents.some(({ reportsTo }) => reportsTo === agent.id);
  const canChoose = agents.filter(({ agent }) => agent.owner.id === viewer).length > 1;

  const inTouch = listInTouch(agents);

  /** An agent's card, with everyone below it. The first reports of a top agent stand side by side, and those under them hang. */
  const drawBranch = (work: AgentWork, isTop = false) => {
    const reports = reportsOf(work.agent.id);
    return (
      <li key={work.agent.id} data-agent={work.agent.id} className={isTop ? styles.top : undefined}>
        <AgentCard work={work} agents={agents} isInTouch={inTouch.has(work.agent.id)} viewer={viewer} />
        {reports.length > 0 && (
          <ul className={isTop ? styles.spread : styles.hanging} aria-label={`Reports to ${work.agent.name}`}>
            {reports.map((report) => drawBranch(report))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <section className={styles.canvas} aria-label="Org chart" tabIndex={0}>
      <div className={styles.words}>
        {children}
        {canChoose && !agents.some(({ reportsTo }) => reportsTo) && (
          <p>
            Nobody reports to anyone yet. Choose who an agent reports to in <Link href="/settings">Settings</Link>.
          </p>
        )}
      </div>
      <div className={styles.sheet}>
        <Signals agents={agents} />
        <ul className={styles.chart}>
          {[...top.filter(hasReports), ...top.filter((work) => !hasReports(work))].map((work) => drawBranch(work, true))}
          {teamRepoCount > 0 && (
            <li className={styles.top}>
              <TeamCard repoCount={teamRepoCount} />
            </li>
          )}
        </ul>
      </div>
    </section>
  );
}

type AgentCardProps = { work: AgentWork; agents: AgentWork[]; isInTouch: boolean; viewer: string };

function AgentCard({ work, agents, isInTouch, viewer }: AgentCardProps) {
  const { agent, tasks, lastReport } = work;
  const isBlocked = tasks.some(({ isBlocked }) => isBlocked);
  return (
    <ChartCard
      look={isBlocked ? "blocked" : isInTouch ? "in touch" : undefined}
      picture={<Avatar who={agent} />}
      name={agent.name}
      from={agent.owner.id === viewer ? undefined : `Agent of ${agent.owner.name}`}
      status={
        isBlocked ? (
          <Status look="blocked" icon={<BlockedIcon />}>
            Blocked
          </Status>
        ) : tasks.length > 0 ? (
          <Status icon={<HalfCircleIcon />}>{tasks.length} On Going</Status>
        ) : (
          <Status look="idle">No task On Going</Status>
        )
      }
      more={
        <>
          <LastContact work={work} agents={agents} />
          {isWorking(work) && (
            <BenchPlace>
              <Workbench icon={agent.icon} />
            </BenchPlace>
          )}
        </>
      }
    >
      <AgentTasks tasks={tasks} lastReport={lastReport} />
    </ChartCard>
  );
}
