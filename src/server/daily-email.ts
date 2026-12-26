import type { BriefItem } from "@/brief";
import type { Person } from "@/model";
import { waitsFor } from "./brief";
import { appUrl, today } from "./config";
import { database } from "./database";
import { sendEmail, type Email } from "./email";
import { listPeopleToEmail } from "./people";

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
    await sendEmail({ to, ...writeDailyEmail(items) }, `daily-email/${person.id}/${day}`);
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

/** It has no colours or layout of its own, so that it can be read in any email app, light or dark. */
function writeDailyEmail(items: Pick<BriefItem, "task" | "project" | "why">[]): Omit<Email, "to"> {
  const lines = items.map(({ task, project, why }) => ({
    title: task.title,
    about: `${project.name}: ${shorten(why)}`,
    link: `${appUrl()}/projects/${project.id}/board?task=${task.id}`,
  }));
  const footer = "You get this email at most once a day, and only when something waits for you.";
  return {
    subject: items.length === 1 ? "1 task waits for you in Dandori" : `${items.length} tasks wait for you in Dandori`,
    text: [...lines.map(({ title, about, link }) => `${title}\n${about}\n${link}`), footer].join("\n\n"),
    html: `<ul>${lines
      .map(({ title, about, link }) => `<li><p><a href="${escape(link)}">${escape(title)}</a><br>${escape(about)}</p></li>`)
      .join("")}</ul><p>${footer}</p>`,
  };
}

/** A note that says why a task is blocked can be long, and the rest of it is in the task. */
function shorten(text: string): string {
  const line = text.replace(/\s+/g, " ");
  return line.length > 200 ? `${line.slice(0, 199).trimEnd()}…` : line;
}

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
