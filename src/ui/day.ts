/** Writes a day such as 2026-01-31 as "31/01/26". */
export function formatDay(day: string): string {
  return `${day.slice(8)}/${day.slice(5, 7)}/${day.slice(2, 4)}`;
}

/** Writes the days that something takes, "01/06/26 to 03/06/26", or just the one. */
export const formatPeriod = (first: string, last: string): string =>
  first === last ? formatDay(first) : `${formatDay(first)} to ${formatDay(last)}`;

/** Says how far something moved: "2 days later", "1 day earlier" or "on the same day". */
export function describeShift(days: number): string {
  return days === 0 ? "on the same day" : `${countInWords(days)} ${days > 0 ? "later" : "earlier"}`;
}

/** Says how something compares with its plan: "2 days late", "1 day early" or "on plan". */
export function describeDelay(days: number): string {
  return days === 0 ? "on plan" : `${countInWords(days)} ${days > 0 ? "late" : "early"}`;
}

const countInWords = (days: number) => (Math.abs(days) === 1 ? "1 day" : `${Math.abs(days)} days`);

/** Names a day as people do when it is close to today: "Today", "Yesterday", or "31/01/26". */
export function nameDay(day: string, today: string): string {
  if (day === today) return "Today";
  const yesterday = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10);
  return day === yesterday ? "Yesterday" : formatDay(day);
}

/** Splits a list into days, both in the order they come in. */
export const groupByDay = <T extends { day: string }>(items: T[]): [day: string, items: T[]][] => [...Map.groupBy(items, ({ day }) => day)];
