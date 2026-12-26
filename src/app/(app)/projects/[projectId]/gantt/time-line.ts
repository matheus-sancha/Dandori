import { addDays, countDays, type TaskDates } from "@/schedule";
import { formatDay } from "@/ui/day";

/** How much time one column of the time line stands for. */
export type Zoom = "day" | "week" | "month" | "quarter";

/** How wide a day is, in pixels. */
export const dayWidths: Record<Zoom, number> = { day: 40, week: 18, month: 6, quarter: 2 };
/** Wide enough to fill most screens, also when the project is short. */
const leastWidth = 1600;
/** Room before the first day, for a link that leads around the start of a bar there. */
const margin = 12;
/** Ten years of days. A date further on is most likely a typing mistake, and a column for each day until then would stop the page. */
const mostColumns = 3653;
/** How many days away today may be and still be on the time line of a project that is all before it or all after it. */
const nearby = 31;

type Column = { day: string; label: string; left: number; isCurrent: boolean };

export type TimeLine = {
  columns: Column[];
  width: number;
  dayWidth: number;
  /** How far a day's left edge is from the start. */
  place: (day: string) => number;
  hasToday: boolean;
};

/** Lays out whole days, weeks, months or quarters that hold the dates, of which there has to be at least one. */
export function layOutTimeLine(dates: TaskDates[], zoom: Zoom, today: string): TimeLine {
  const days = dates.flatMap(({ start, finish }) => [start, finish]).sort();
  const isNear = countDays(today, days[0]!) <= nearby && countDays(days.at(-1)!, today) <= nearby;
  const shown = isNear ? [...days, today].sort() : days;
  const dayWidth = dayWidths[zoom];
  const start = startColumn(shown[0]!, zoom);
  const place = (day: string) => margin + countDays(start, day) * dayWidth;

  const columns: Column[] = [];
  let day = start;
  while ((day <= shown.at(-1)! || place(day) < leastWidth) && columns.length < mostColumns) {
    const next = startNextColumn(day, zoom);
    columns.push({ day, label: labels[zoom](day), left: place(day), isCurrent: day <= today && today < next });
    day = next;
  }
  return { columns, width: place(day), dayWidth, place, hasToday: start <= today && today < day };
}

/** The first day of the column that a day is in. A week starts on Monday. */
function startColumn(day: string, zoom: Zoom): string {
  if (zoom === "quarter") {
    const month = startColumn(day, "month");
    return new Date(month).getUTCMonth() % 3 === 0 ? month : startColumn(addDays(month, -1), zoom);
  }
  if (zoom === "month") return `${day.slice(0, 8)}01`;
  return zoom === "week" ? addDays(day, -((new Date(day).getUTCDay() + 6) % 7)) : day;
}

function startNextColumn(day: string, zoom: Zoom): string {
  if (zoom === "month") return startColumn(addDays(day, 31), zoom);
  if (zoom === "quarter") return startColumn(addDays(day, 92), zoom);
  return addDays(day, zoom === "week" ? 7 : 1);
}

const monthName = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

const shortMonth = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });

/** Says "Jan to Mar 2026". */
function nameQuarter(day: string): string {
  const last = new Date(addDays(startNextColumn(day, "quarter"), -1));
  return `${shortMonth.format(new Date(day))} to ${shortMonth.format(last)} ${last.getUTCFullYear()}`;
}

const labels: Record<Zoom, (day: string) => string> = {
  day: (day) => formatDay(day).slice(0, 5),
  week: formatDay,
  month: (day) => monthName.format(new Date(day)),
  quarter: nameQuarter,
};
