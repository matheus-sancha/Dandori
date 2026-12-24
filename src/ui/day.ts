/** Writes a day such as 2026-01-31 as "31/01/26". */
export function formatDay(day: string): string {
  return `${day.slice(8)}/${day.slice(5, 7)}/${day.slice(2, 4)}`;
}
