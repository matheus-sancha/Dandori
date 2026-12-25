"use client";

import { useState } from "react";
import { recurrenceUnits, weekdays, type Member, type Recurrence, type Repeat, type Task } from "@/model";
import { findNextDate, listDates } from "@/recurrence";
import { may, mayChangeRecurrence } from "@/rights";
import { addDays, type TaskDates } from "@/schedule";
import { Button } from "@/ui/button";
import { ConfirmButton } from "@/ui/confirm-button";
import { formatDay } from "@/ui/day";
import { Field } from "@/ui/field";
import { describeRecurrence, nameDates } from "@/ui/recurrence-words";
import { Refusal } from "@/ui/refusal";
import { useSave } from "../use-save";
import { parseNumber } from "./editable-field";
import { TaskSection } from "./task-section";
import sectionStyles from "./task-section.module.css";
import styles from "./repeats.module.css";

type RepeatsProps = {
  task: Task;
  /** Its planned dates, of which the start is offered as the first one to repeat on. */
  dates?: TaskDates;
  /** Whether links tie it to other tasks, which keeps it from repeating. */
  isLinked: boolean;
  viewer: Member;
  today: string;
  /** Each answers why it was refused, or null when it was saved. */
  make: (recurrence: Recurrence) => Promise<string | null>;
  change: (recurrence: Recurrence) => Promise<string | null>;
  stop: () => Promise<string | null>;
};

/** How often a task comes back, or the offer to let it. */
export function Repeats({ task, dates, isLinked, viewer, today, make, change, stop }: RepeatsProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  const [isOpen, setIsOpen] = useState(false);
  const { repeat } = task;
  const isClosed = task.status === "Completed" || task.status === "Cancelled";
  if (!repeat && (isLinked || isClosed || !may(viewer, "add tasks"))) return null;

  const start = dates?.start ?? today;
  const canChange = repeat ? mayChangeRecurrence(viewer, repeat) : true;
  return (
    <TaskSection title="Repeats" refusal={refusal} onCloseRefusal={clearRefusal}>
      {repeat && <Description repeat={repeat} isOpen={!isClosed} today={today} />}
      {canChange && isOpen && (
        <RecurrenceForm
          recurrence={repeat?.recurrence ?? { every: 1, unit: "week", weekdays: [nameWeekday(start)], start, end: null }}
          // A change counts from tomorrow on.
          after={repeat ? today : null}
          save={repeat ? change : make}
          onDone={() => setIsOpen(false)}
        />
      )}
      {canChange && !isOpen && (
        <div className={sectionStyles.change}>
          <Button type="button" onClick={() => setIsOpen(true)}>
            {repeat ? (repeat.next ? "Change" : "Repeat it again") : "Make it repeat"}
          </Button>
          {repeat?.next && (
            <ConfirmButton
              action="Stop"
              fullAction={`Stop “${task.title}” from repeating`}
              consequence="No more repeats come. Those that are there stay."
              disabled={isSaving}
              onConfirm={() => save(stop)}
            />
          )}
        </div>
      )}
    </TaskSection>
  );
}

const nameWeekday = (day: string) => weekdays[(new Date(day).getUTCDay() + 6) % 7]!;

const Description = ({ repeat: { date, recurrence, next }, isOpen, today }: { repeat: Repeat; isOpen: boolean; today: string }) => {
  // One that is closed before its own date isn't followed by another on that date.
  const upcoming = next && next <= today ? findNextDate(recurrence, today) : next;
  const skipped = isOpen && next ? listDates(recurrence, next, today) : [];
  const how = describeRecurrence(recurrence);
  return (
    <div className={styles.description}>
      <p>
        {next ? how[0]!.toUpperCase() + how.slice(1) : `Repeated ${how}`}. This one is for {formatDay(date)}.
      </p>
      <p>
        {upcoming ? `The next one comes on ${formatDay(upcoming)}${isOpen ? ", once this one is completed or cancelled" : ""}.` : "No more repeats come."}
        {skipped.length > 0 && ` Skipped while this one is open: ${nameDates(skipped)}.`}
      </p>
    </div>
  );
};

type RecurrenceFormProps = {
  /** What it starts with. */
  recurrence: Recurrence;
  /** The day after which the new dates count, or null when all of them do. */
  after: string | null;
  save: (recurrence: Recurrence) => Promise<string | null>;
  onDone: () => void;
};

const unitNames: Record<Recurrence["unit"], string> = { day: "days", week: "weeks", month: "months" };

function RecurrenceForm({ recurrence, after, save: saveRecurrence, onDone }: RecurrenceFormProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  const [every, setEvery] = useState(String(recurrence.every));
  const [rest, setRest] = useState(recurrence);
  const set = (fields: Partial<Recurrence>) => setRest({ ...rest, ...fields });
  const { unit, start, end } = rest;
  // Those of another unit are kept, in case someone goes back to weeks.
  const chosen = rest.weekdays.length > 0 || unit === recurrence.unit ? rest.weekdays : [nameWeekday(start || recurrence.start)];
  const edited = { every: parseNumber(every), unit, weekdays: chosen, start, end };
  return (
    <form
      className={styles.form}
      aria-label="How often it repeats"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save(() => saveRecurrence(edited), onDone);
      }}
    >
      <div className={styles.fields}>
        <Field label="Every">
          <input type="number" min={1} value={every} autoFocus onChange={(event) => setEvery(event.target.value)} />
        </Field>
        <Field label="Unit">
          <select value={unit} onChange={(event) => set({ unit: event.target.value as Recurrence["unit"] })}>
            {recurrenceUnits.map((unit) => (
              <option key={unit} value={unit}>
                {unitNames[unit]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="From">
          <input type="date" value={start} onChange={(event) => set({ start: event.target.value })} />
        </Field>
        <Field label="Until (optional)">
          <input type="date" value={end ?? ""} onChange={(event) => set({ end: event.target.value || null })} />
        </Field>
      </div>
      {unit === "week" && (
        <div className={styles.weekdays} role="group" aria-label="Weekdays">
          {weekdays.map((day) => (
            <button
              key={day}
              type="button"
              aria-label={day}
              aria-pressed={chosen.includes(day)}
              onClick={() => set({ weekdays: chosen.includes(day) ? chosen.filter((other) => other !== day) : [...chosen, day] })}
            >
              {day.slice(0, 3)}
            </button>
          ))}
        </div>
      )}
      <p>{previewDates(edited, after)}</p>
      <Refusal reason={refusal} onClose={clearRefusal} />
      <div className={sectionStyles.change}>
        <Button primary disabled={isSaving}>
          Save
        </Button>
        <Button type="button" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** Says what the first dates are, or nothing while the form isn't filled in. */
function previewDates(recurrence: Recurrence, after: string | null): string | null {
  const { every, unit, weekdays, start } = recurrence;
  if (!Number.isInteger(every) || every < 1 || !start || (unit === "week" && weekdays.length === 0)) return null;
  const dates: string[] = [];
  for (let day = after ?? addDays(start, -1); dates.length < 3; ) {
    const next = findNextDate(recurrence, day);
    if (!next) break;
    dates.push(next);
    day = next;
  }
  if (dates.length === 0) return "No dates are left before that last day.";
  return `Comes on ${dates.map(formatDay).join(", ")}${dates.length === 3 ? " and so on" : ""}.`;
}
