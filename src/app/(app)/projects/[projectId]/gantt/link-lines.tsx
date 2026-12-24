import type { Dependency } from "@/model";
import { drawLink, type Bar } from "./link-path";
import styles from "./gantt.module.css";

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
