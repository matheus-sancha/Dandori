import type { Recurrence } from "@/model";
import { formatDay } from "./day";

/** Says when a task comes back: "every 2 weeks on Monday and Thursday until 31/12/26". */
export function describeRecurrence({ every, unit, weekdays, start, end }: Recurrence): string {
  const how = every === 1 ? `every ${unit}` : `every ${every} ${unit}s`;
  const days = { day: "", week: ` on ${words.format(weekdays)}`, month: ` on day ${Number(start.slice(8))}` }[unit];
  return `${how}${days}${end ? ` until ${formatDay(end)}` : ""}`;
}

/** How many dates are named one by one. */
const mostDates = 3;

/** Names some fixed dates: "08/06/26 and 15/06/26", or "20 dates from 08/06/26 to 27/06/26" when there are many. */
export const nameDates = (dates: string[]): string =>
  dates.length > mostDates
    ? `${dates.length} dates from ${formatDay(dates[0]!)} to ${formatDay(dates.at(-1)!)}`
    : words.format(dates.map(formatDay));

const words = new Intl.ListFormat("en-GB");
