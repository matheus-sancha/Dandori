const format = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Writes a day such as 2026-01-31 as "Jan 31, 2026". */
export function formatDay(day: string): string {
  return format.format(new Date(day));
}
