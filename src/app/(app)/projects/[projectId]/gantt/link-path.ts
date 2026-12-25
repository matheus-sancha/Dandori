import type { Dependency } from "@/model";

/** Where a task's bar or a milestone's diamond is, in pixels from the corner of the time line. */
export type Bar = { left: number; right: number; row: number };

export const rowHeight = 40;
export const barHeight = 18;
/** A diamond is a square on its corner, so it reaches a little further than this. */
export const milestoneWidth = 12;
/** The thin bar under a task's own, where a baseline had it. */
export const baselineHeight = 4;
/** How far a line keeps from the ends of the bars it joins. */
const gap = 6;

/** A Start to Start link leads from one bar's start to the other's, and a Finish to Start link from the end down or up into the bar. */
export function drawLink({ type }: Pick<Dependency, "type">, from: Bar, to: Bar): string {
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

/** How far beside a bar something still counts as on it, because a bar can be a few pixels wide. */
const reach = 12;

/** The id of the task whose bar is at a place on the time line, or null when there is none. */
export function findBarAt(bars: Map<string, Bar>, { x, y }: { x: number; y: number }): string | null {
  const isThere = ({ left, right, row }: Bar) => row === Math.floor(y / rowHeight) && x >= left - reach && x <= right + reach;
  return [...bars].find(([, bar]) => isThere(bar))?.[0] ?? null;
}

export const middleOf = (row: number) => (row + 0.5) * rowHeight;
