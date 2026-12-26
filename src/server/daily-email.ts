import type { Person } from "@/model";
import { waitsFor } from "./brief";
import { today } from "./config";
import { database } from "./database";
import { sendEmail } from "./email";
import { listPeopleToEmail } from "./people";
import { writeDailyEmail } from "./write-daily-email";

/** Emails everyone for whom something waits, each at most once a day. One that fails doesn't stop the others. */
export async function sendDailyEmails(): Promise<{ sent: number; failed: number }> {
  const day = today();
  const count = { sent: 0, failed: 0 };
  for (const { person, email } of await listPeopleToEmail()) {
    try {
      if (await sendDailyEmail(person, email, day)) count.sent++;
    } catch (error) {
      count.failed++;
      console.error(`The daily email to ${person.githubLogin} failed:`, error);
    }
  }
  return count;
}

/** Answers whether it sent one. */
async function sendDailyEmail(person: Person, to: string, day: string): Promise<boolean> {
  const items = await waitsFor(person);
  if (items.length === 0 || !(await claimDay(person, day))) return false;
  try {
    await sendEmail({ to, ...writeDailyEmail(person, items) }, `daily-email/${person.id}/${day}`);
  } catch (error) {
    // The next run may try again. If this one did arrive after all, its key stops a second one.
    await database().query("update dandori.people set emailed_on = null where id = $1", [person.id]);
    throw error;
  }
  return true;
}

/** Whether this is the first to email someone on this day, also when two runs ask at once. */
async function claimDay({ id }: Person, day: string): Promise<boolean> {
  const { rowCount } = await database().query("update dandori.people set emailed_on = $2 where id = $1 and emailed_on is distinct from $2::date", [
    id,
    day,
  ]);
  return rowCount === 1;
}
