import { countDays } from "@/schedule";

/** Something on the milestone strip that has its name and day beside it. */
export type Mark = {
  title: string;
  /** How far along the strip it is, from 0 to 1. */
  place: number;
};

/** Answers how far along the strip a day is, where the first and last of these days are its ends. */
export function measureStrip(days: string[]): (day: string) => number {
  const [first, ...others] = days.toSorted();
  const length = countDays(first!, others.at(-1) ?? first!);
  return (day) => (length > 0 ? countDays(first!, day) / length : 0.5);
}

/** Whether a label ends at its mark instead of starting there, so that it never runs off the strip. */
export const isBeforeMark = ({ place }: Mark) => place > 0.5;

/** The most pixels a label takes, which the style sheet cuts it off at, and about how many it needs. */
const longestLabel = 140;
const shortestLabel = 56;
const letterWidth = 6.5;
const gap = 12;

/**
 * Puts each label in a lane where it doesn't cover another one, for a strip of at least this many pixels. Lane 0 is right
 * under the line and lane 1 right above it, lane 2 is under lane 0, and so on. The marks come in the order of their days.
 */
export function placeLabels(marks: Mark[], width: number): number[] {
  const lanes: { from: number; to: number }[][] = [];
  return marks.map((mark) => {
    const size = Math.min(longestLabel, Math.max(shortestLabel, mark.title.length * letterWidth));
    const at = mark.place * width;
    const label = isBeforeMark(mark) ? { from: at - size, to: at } : { from: at, to: at + size };
    const free = lanes.findIndex((taken) => taken.every(({ from, to }) => label.from >= to + gap || label.to + gap <= from));
    const lane = free === -1 ? lanes.length : free;
    (lanes[lane] ??= []).push(label);
    return lane;
  });
}
