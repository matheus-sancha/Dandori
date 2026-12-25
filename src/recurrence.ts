import { weekdays, type Recurrence } from "@/model";
import { addDays, countDays } from "@/schedule";

/* The fixed dates on which a task comes back. They follow from the calendar alone, whatever happens to its repeats. */

/** The first fixed date after a day, or null when none is left. */
export function findNextDate(recurrence: Recurrence, after: string): string | null {
  // Its own start can be the first one.
  const day = after < recurrence.start ? addDays(recurrence.start, -1) : after;
  const next = { day: findNextDay, week: findNextWeekday, month: findNextDayOfMonth }[recurrence.unit](recurrence, day);
  return recurrence.end !== null && next > recurrence.end ? null : next;
}

/** The first of its fixed dates, or null when it ends before that. */
export const findFirstDate = (recurrence: Recurrence): string | null => findNextDate(recurrence, addDays(recurrence.start, -1));

/** The fixed dates from one day to another, both included. */
export function listDates(recurrence: Recurrence, from: string, to: string): string[] {
  const dates: string[] = [];
  let next = findNextDate(recurrence, addDays(from, -1));
  while (next !== null && next <= to) {
    dates.push(next);
    next = findNextDate(recurrence, next);
  }
  return dates;
}

/* Each of these gets a day that is no earlier than the one before the start. */

function findNextDay({ start, every }: Recurrence, after: string): string {
  return addDays(start, (Math.floor(countDays(start, after) / every) + 1) * every);
}

/** Weeks start on Monday, and are counted from the one that the start is in. */
function findNextWeekday({ start, every, weekdays: chosen }: Recurrence, after: string): string {
  const firstMonday = findMonday(start);
  for (let day = addDays(after, 1); ; day = addDays(day, 1)) {
    const monday = findMonday(day);
    const isWeekInTurn = (countDays(firstMonday, monday) / 7) % every === 0;
    if (isWeekInTurn && chosen.includes(weekdays[countDays(monday, day)]!)) return day;
  }
}

/** JavaScript counts the days of a week from Sunday. */
const findMonday = (day: string) => addDays(day, -((new Date(day).getUTCDay() + 6) % 7));

/** On the start's day of the month, or on the last day of a month that is shorter. */
function findNextDayOfMonth({ start, every }: Recurrence, after: string): string {
  const [year, month, dayOfMonth] = start.split("-").map(Number) as [number, number, number];
  const [afterYear, afterMonth] = after.split("-").map(Number) as [number, number];
  const findDate = (count: number) => {
    // Day 0 of a month is the last day of the one before.
    const lastDay = new Date(Date.UTC(year, month + count * every, 0));
    lastDay.setUTCDate(Math.min(dayOfMonth, lastDay.getUTCDate()));
    return lastDay.toISOString().slice(0, 10);
  };
  const count = Math.max(0, Math.floor(((afterYear - year) * 12 + afterMonth - month) / every));
  return findDate(count) > after ? findDate(count) : findDate(count + 1);
}
