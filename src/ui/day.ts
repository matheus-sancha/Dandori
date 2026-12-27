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

const countInWords = (count: number, unit = "day") => (Math.abs(count) === 1 ? `1 ${unit}` : `${Math.abs(count)} ${unit}s`);

/** Says how long ago something was: "Just now", "5 minutes ago", "1 hour ago" or "3 days ago". */
export function describeAge(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${countInWords(minutes, "minute")} ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${countInWords(hours, "hour")} ago` : `${countInWords(Math.floor(hours / 24))} ago`;
}

/** Names a day as people do when it is close to today: "Today", "Yesterday", or "31/01/26". */
export function nameDay(day: string, today: string): string {
  if (day === today) return "Today";
  const yesterday = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10);
  return day === yesterday ? "Yesterday" : formatDay(day);
}

/** Splits a list into days, both in the order they come in. */
export const groupByDay = <T extends { day: string }>(items: T[]): [day: string, items: T[]][] => [...Map.groupBy(items, ({ day }) => day)];
