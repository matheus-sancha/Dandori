import type { ReactNode } from "react";
import type { AgentIcon, AgentWork } from "@/model";
import styles from "./workbench.module.css";

/**
 * Whether an agent is at work now. A task can stay On Going for days while nobody works on it, so the agent also has to have
 * reported in the last hour. One that is blocked waits for an answer.
 */
export const isWorking = ({ tasks, lastReport }: AgentWork) =>
  tasks.length > 0 && !tasks.some(({ isBlocked }) => isBlocked) && lastReport !== null && lastReport < 60 * 60;

/** A strip in which an agent's kind of work is being done. It says nothing that isn't in words nearby. */
export const Workbench = ({ icon }: { icon: AgentIcon }) => (
  <svg className={styles.bench} viewBox="0 0 184 44" preserveAspectRatio="xMinYMid" aria-hidden="true">
    <g className={styles.scene}>{scenes[icon]}</g>
  </svg>
);

const { grow, draw, pen, soft } = styles;
/** When in the round something appears. */
const [first, second, third, fourth] = [styles.first, styles.second, styles.third, styles.fourth];

const Bar = ({ x, y, width, height = 4, look = "" }: { x: number; y: number; width: number; height?: number; look?: string }) => (
  <rect x={x} y={y} width={width} height={height} rx={2} className={look} />
);

const scenes: Record<AgentIcon, ReactNode> = {
  // Lines of code are typed.
  Engineer: (
    <>
      <Bar x={12} y={8} width={34} look={`${grow} ${first}`} />
      <Bar x={22} y={16} width={62} look={`${grow} ${second}`} />
      <Bar x={22} y={24} width={86} look={`${grow} ${third} ${soft}`} />
      <Bar x={12} y={32} width={80} look={`${grow} ${fourth}`} />
      <Bar x={93} y={30.5} width={2} height={7} look={styles.cursor} />
    </>
  ),
  // A magnifier goes over a text and finds something.
  Researcher: (
    <>
      <Bar x={12} y={11} width={38} look={soft} />
      <Bar x={54} y={11} width={34} look={styles.found} />
      <Bar x={92} y={11} width={60} look={soft} />
      <Bar x={12} y={20} width={62} look={soft} />
      <Bar x={78} y={20} width={82} look={soft} />
      <Bar x={12} y={29} width={46} look={soft} />
      <Bar x={62} y={29} width={40} look={`${styles.found} ${styles.later}`} />
      <Bar x={106} y={29} width={44} look={soft} />
      <g className={styles.magnifier}>
        <circle cx={22} cy={15} r={8} className={`${pen} ${styles.lens}`} />
        <path d="m28 21 6 6" className={pen} />
      </g>
    </>
  ),
  // A list is ticked off.
  Reviewer: [first, second, third].map((moment, index) => {
    const y = 6 + index * 12;
    return (
      <g key={moment}>
        <rect x={14} y={y} width={8} height={8} rx={2} className={`${pen} ${styles.box}`} />
        <path d={`m16 ${y + 4} 2.2 2.4 5-6`} pathLength={1} className={`${pen} ${draw} ${moment}`} />
        <Bar x={32} y={y + 2} width={[92, 64, 110][index]!} look={soft} />
      </g>
    );
  }),
  // A plan is laid out.
  Planner: (
    <>
      <path d="M48 4v36M92 4v36M136 4v36" className={`${pen} ${soft}`} />
      <Bar x={12} y={7} width={52} height={6} look={`${grow} ${first}`} />
      <Bar x={58} y={16} width={44} height={6} look={`${grow} ${second}`} />
      <Bar x={58} y={25} width={70} height={6} look={`${grow} ${third}`} />
      <Bar x={124} y={34} width={46} height={6} look={`${grow} ${fourth}`} />
    </>
  ),
  // A letter is written by hand.
  Writer: (
    <>
      <path d="M12 12q4-8 8 0t8 0 8 0 8 0h6q4-8 8 0t8 0 8 0h6q4-8 8 0t8 0 8 0 8 0 8 0" pathLength={1} className={`${pen} ${draw} ${first}`} />
      <path d="M12 25q4-8 8 0t8 0 8 0h6q4-8 8 0t8 0 8 0 8 0 8 0h6q4-8 8 0t8 0" pathLength={1} className={`${pen} ${draw} ${second}`} />
      <path d="M12 38q4-8 8 0t8 0 8 0 8 0 8 0h6q4-8 8 0t8 0" pathLength={1} className={`${pen} ${draw} ${third}`} />
    </>
  ),
  // Shapes are drawn on a board.
  Teacher: (
    <>
      <path d="m28 8 16 28H12z" pathLength={1} className={`${pen} ${draw} ${first}`} />
      <path d="M76 8a14 14 0 1 1 0 28 14 14 0 0 1 0-28" pathLength={1} className={`${pen} ${draw} ${second}`} />
      <path d="M108 9h27v27h-27z" pathLength={1} className={`${pen} ${draw} ${third}`} />
    </>
  ),
  // Figures rise, and a line shows where they go.
  Analyst: (
    <>
      {[10, 15, 12, 21, 26].map((height, index) => (
        <Bar key={height} x={14 + index * 24} y={38 - height} width={14} height={height} look={`${styles.rise} ${soft} ${[first, first, second, second, third][index]}`} />
      ))}
      <path d="m21 24 24-5 24 3 24-9 24-6" pathLength={1} className={`${pen} ${draw} ${fourth}`} />
    </>
  ),
  // An answer is on its way.
  Assistant: (
    <>
      <rect x={12} y={6} width={62} height={13} rx={6.5} className={soft} />
      <rect x={102} y={15} width={70} height={13} rx={6.5} className={soft} />
      {[18, 28, 38].map((x) => (
        <circle key={x} cx={x} cy={33} r={3} className={styles.dot} />
      ))}
    </>
  ),
};
