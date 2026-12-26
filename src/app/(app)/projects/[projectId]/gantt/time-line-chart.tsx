import { useEffectEvent, useLayoutEffect, useRef, type MouseEventHandler, type ReactNode, type Ref } from "react";
import { Choices } from "@/ui/choices";
import { formatDay } from "@/ui/day";
import type { TimeLine, Zoom } from "./time-line";
import styles from "./gantt.module.css";

type TimeLineChartProps = {
  timeLine: TimeLine;
  zoom: Zoom;
  today: string;
  /** The rows, each a list item with its name and what it has on the time line. */
  children: ReactNode;
  /** What is drawn over all the rows. */
  over?: ReactNode;
  /** The lines between the columns, which fill the time line. */
  lines?: Ref<HTMLDivElement>;
  onClickCapture?: MouseEventHandler;
};

/** The time line that the Gantt and the roadmap draw on: its columns, a line for today, and rows with their names at the left. */
export function TimeLineChart({ timeLine, zoom, today, children, over, lines, onClickCapture }: TimeLineChartProps) {
  const chart = useRef<HTMLDivElement>(null);
  const { columns, width, dayWidth, place, hasToday } = timeLine;
  const now = place(today) + dayWidth / 2;

  // It opens on what goes on now, and only another zoom brings it back there.
  const goToToday = useEffectEvent(() => {
    const { clientWidth } = chart.current!;
    chart.current!.scrollLeft = hasToday ? now - clientWidth / 4 : 0;
  });
  useLayoutEffect(() => goToToday(), [zoom]);

  return (
    <div ref={chart} className={styles.chart} onClickCapture={onClickCapture}>
      <div className={styles.header} aria-hidden="true">
        <span className={styles.name} />
        <span className={styles.time} style={{ width }}>
          {columns.map(({ day, label, left, isCurrent }) => (
            <span key={day} className={styles.column} data-current={isCurrent} style={{ left }}>
              {label}
            </span>
          ))}
        </span>
      </div>
      <div className={styles.body}>
        <div ref={lines} className={styles.lines}>
          {columns.map(({ day, left }) => (
            <span key={day} className={styles.line} style={{ left }} />
          ))}
          {hasToday && <span className={styles.today} role="img" aria-label={`Today, ${formatDay(today)}`} style={{ left: now }} />}
        </div>
        <ul>{children}</ul>
        {over}
      </div>
    </div>
  );
}

const zoomNames: Record<Zoom, string> = { day: "Days", week: "Weeks", month: "Months", quarter: "Quarters" };

type ZoomChoicesProps<Z extends Zoom> = { zooms: readonly Z[]; zoom: Z; onChange: (zoom: Z) => void };

/** How much time a column of the time line stands for. */
export const ZoomChoices = <Z extends Zoom>({ zooms, zoom, onChange }: ZoomChoicesProps<Z>) => (
  <Choices label="Show the time line in" options={zooms.map((zoom) => ({ name: zoomNames[zoom], value: zoom }))} value={zoom} onChange={onChange} />
);
