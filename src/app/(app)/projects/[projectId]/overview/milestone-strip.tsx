import Link from "next/link";
import type { CSSProperties } from "react";
import { formatDay } from "@/ui/day";
import { openInPage } from "../task-address";
import { isBeforeMark, measureStrip, placeLabels } from "./strip";
import styles from "./milestone-strip.module.css";

export type StripMilestone = {
  id: string;
  title: string;
  day: string;
  /** Where the baseline had it, or null when it didn't. */
  baselineDay: string | null;
  isLate: boolean;
  /** This page with the milestone open. */
  address: string;
  /** What it says when you point at it. */
  description: string;
};

type MilestoneStripProps = {
  milestones: StripMilestone[];
  startDate: string;
  today: string;
  baselineName?: string;
};

/** The narrowest that the strip is on a phone, and in a window where the style sheet takes the wide lanes. */
const widths = { narrow: 300, wide: 600 };

const labelHeight = 36;
/** From the line to the nearest label. */
const labelGap = 10;

/** A project's milestones along one line, with today and where the baseline had them. */
export function MilestoneStrip({ milestones, startDate, today, baselineName }: MilestoneStripProps) {
  const placeOf = measureStrip([startDate, today, ...milestones.flatMap(({ day, baselineDay }) => (baselineDay ? [day, baselineDay] : [day]))]);
  const marks = [...milestones.map((milestone) => ({ ...milestone, place: placeOf(milestone.day) })), { title: "Today", day: today, place: placeOf(today) }];
  marks.sort((a, b) => a.place - b.place);
  const narrow = placeLabels(marks, widths.narrow);
  const wide = placeLabels(marks, widths.wide);
  return (
    <div className={styles.strip}>
      <ul className={styles.marks} aria-label="Milestones over time" style={{ ...describeRoom("narrow", narrow), ...describeRoom("wide", wide) }}>
        <li className={styles.past} style={{ width: `${placeOf(today) * 100}%` }} aria-hidden="true" />
        {milestones.map(
          ({ id, title, baselineDay }) =>
            baselineDay && (
              <li key={id} className={styles.before} style={{ left: `${placeOf(baselineDay) * 100}%` }}>
                <span role="img" aria-label={`${title} in ${baselineName}: ${formatDay(baselineDay)}`} title={`${title} in ${baselineName}: ${formatDay(baselineDay)}`} />
              </li>
            ),
        )}
        {marks.map((mark, index) => {
          const label = (
            <span className={styles.label} data-before={isBeforeMark(mark)}>
              <span>{mark.title}</span> <small>{formatDay(mark.day)}</small>
            </span>
          );
          const style = { left: `${mark.place * 100}%`, "--narrow-top": findTop(narrow[index]!), "--wide-top": findTop(wide[index]!) } as CSSProperties;
          return "id" in mark ? (
            <li key={mark.id} className={styles.mark} style={style}>
              <Link
                href={mark.address}
                className={styles.point}
                title={mark.description}
                data-late={mark.isLate}
                prefetch={false}
                onNavigate={openInPage(mark.address)}
              >
                {label}
              </Link>
            </li>
          ) : (
            <li key="today" className={`${styles.mark} ${styles.today}`} style={style}>
              <span className={styles.point}>{label}</span>
            </li>
          );
        })}
      </ul>
      {baselineName && milestones.some(({ baselineDay }) => baselineDay) && (
        <p className={styles.legend}>
          <span /> In {baselineName}
        </p>
      )}
    </div>
  );
}

/** Where a lane's labels start, from the line. */
const findTop = (lane: number) => `${lane % 2 === 0 ? labelGap + (lane / 2) * labelHeight : -labelGap - ((lane + 1) / 2) * labelHeight}px`;

/** How much room the lanes take above and below the line. */
function describeRoom(size: keyof typeof widths, lanes: number[]): CSSProperties {
  const count = Math.max(...lanes) + 1;
  return {
    [`--${size}-above`]: `${labelGap + Math.floor(count / 2) * labelHeight}px`,
    [`--${size}-below`]: `${labelGap + Math.ceil(count / 2) * labelHeight}px`,
  };
}
