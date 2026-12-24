/** Writes a day such as 2026-01-31 as "31/01/26". */
export function formatDay(day: string): string {
  return `${day.slice(8)}/${day.slice(5, 7)}/${day.slice(2, 4)}`;
}

/** Names a day as people do when it is close to today: "Today", "Yesterday", or "31/01/26". */
export function nameDay(day: string, today: string): string {
  if (day === today) return "Today";
  const yesterday = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10);
  return day === yesterday ? "Yesterday" : formatDay(day);
}

/** Splits a list into days, both in the order they come in. */
export const groupByDay = <T extends { day: string }>(items: T[]): [day: string, items: T[]][] => [...Map.groupBy(items, ({ day }) => day)];
