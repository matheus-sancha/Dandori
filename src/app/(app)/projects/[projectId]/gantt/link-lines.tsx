import type { Dependency } from "@/model";
import styles from "./gantt.module.css";

/** Where a task's bar is, in pixels from the corner of the time line. */
export type Bar = { left: number; right: number; row: number };

export const rowHeight = 40;
const barHeight = 18;
/** How far a line keeps from the ends of the bars it joins. */
const gap = 6;

type LinkLinesProps = {
  links: Dependency[];
  /** The ids of those on the critical path. */
  critical: Set<string>;
  /** By the task's id. A task that isn't drawn has none. */
  bars: Map<string, Bar>;
  width: number;
  height: number;
};

/** The links between tasks, as arrows over the bars. The task's details say them in words. */
export function LinkLines({ links, critical, bars, width, height }: LinkLinesProps) {
  // The critical ones come last, so that they are on top where two lines cross.
  const ordered = [...links].sort((a, b) => Number(critical.has(a.id)) - Number(critical.has(b.id)));
  return (
    <svg className={styles.links} width={width} height={height} aria-hidden="true">
      <defs>
        {["link", "critical"].map((name) => (
          <marker key={name} id={`arrow-${name}`} viewBox="0 0 6 6" refX="6" refY="3" markerWidth="6" markerHeight="6" orient="auto">
            <path className={styles.arrow} d="M0 0 6 3 0 6z" data-critical={name === "critical"} />
          </marker>
        ))}
      </defs>
      {ordered.map((link) => {
        const from = bars.get(link.predecessor);
        const to = bars.get(link.successor);
        if (!from || !to) return null;
        const isCritical = critical.has(link.id);
        return (
          <path
            key={link.id}
            d={drawLink(link, from, to)}
            className={styles.link}
            data-critical={isCritical}
            markerEnd={`url(#arrow-${isCritical ? "critical" : "link"})`}
          />
        );
      })}
    </svg>
  );
}

/** A Start to Start link leads from one bar's start to the other's, and a Finish to Start link from the end down or up into the bar. */
function drawLink({ type }: Dependency, from: Bar, to: Bar): string {
  const fromY = middleOf(from.row);
  const toY = middleOf(to.row);
  if (type === "Start to Start") return `M${from.left} ${fromY}H${Math.min(from.left, to.left) - gap}V${toY}H${to.left}`;
  const side = to.row > from.row ? 1 : -1;
  const x = to.left + Math.min(gap, (to.right - to.left) / 2);
  const edge = toY - (side * barHeight) / 2;
  if (x >= from.right) return `M${from.right} ${fromY}H${x}V${edge}`;
  // The task may start before the other one ends, so the line goes back between the rows.
  return `M${from.right} ${fromY}h${gap}v${(side * rowHeight) / 2}H${x}V${edge}`;
}

const middleOf = (row: number) => (row + 0.5) * rowHeight;
