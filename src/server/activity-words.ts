import { nameGitHubItem } from "@/github-address";
import type { Attachment, Bucket, Dependency, GitHubLink, Repeat, Sprint, Tag } from "@/model";
import { formatDay } from "@/ui/day";
import { describeLink } from "@/ui/link-words";
import { describeRecurrence, nameDates } from "@/ui/recurrence-words";

/** A change as `commands.ts` wrote it down. */
export type SavedChange = {
  action: string;
  /** What each field was and became. */
  changes: Record<string, { from: unknown; to: unknown }>;
  /** What the subtask is called now, when the change is to one. */
  subtaskTitle: string | null;
};

/** What says enough without the fields that it changed. */
const wholeActions = new Set([
  "added the task",
  "took the task",
  "handed the task over for review",
  "approved the task",
  "sent the task back",
  "added the milestone",
  "reached the milestone",
  "reopened the milestone",
]);

/** Says what changed, in words that follow the author's name: `changed the status from Paused to On Going`. */
export function describeChange({ action, changes, subtaskTitle }: SavedChange, names: Map<string, string>): string {
  if (action === "added the subtask") return `${action} "${changes.title?.to}"`;
  if (wholeActions.has(action)) return action;
  const phrases = Object.entries(changes).flatMap(([field, { from, to }]) => {
    // Work that is completed is at 100%, and work that no longer is goes back to what it was. Both go without saying.
    if (field === "progress" && [changes.status?.from, changes.status?.to].includes("Completed")) return [];
    // The days that work started and finished follow from the status, unless someone corrects them.
    if (changes.status && (field === "actualStart" || field === "actualFinish")) return [];
    return wordings[field]?.(from, to, names) ?? [];
  });
  const text = phrases.length > 0 ? listInWords(phrases) : action;
  return subtaskTitle === null ? text : `${text} on the subtask "${subtaskTitle}"`;
}

/** The ids of the people that a change names. */
export const listPeopleIn = ({ assignees, reviewer }: SavedChange["changes"]): string[] =>
  [assignees?.from, assignees?.to, reviewer?.from, reviewer?.to].flatMap((people) => listOf<string>(people));

type Wording = (from: unknown, to: unknown, names: Map<string, string>) => string[];

const fromTo =
  (what: string, write: (value: unknown) => string = String): Wording =>
  (from, to) => [`changed the ${what} from ${write(from)} to ${write(to)}`];

const correct =
  (event: string): Wording =>
  (from, to) => [`corrected the day it ${event}${from ? ` from ${formatDay(from as string)}` : ""} to ${formatDay(to as string)}`];

/** A link, as it is written down on the task that waits. */
type WrittenLink = Pick<Dependency, "type" | "delay"> & { title: string };

/** How each field's change reads. A task's pauses follow from its status, so they aren't here. */
const wordings: Record<string, Wording> = {
  title: fromTo("title", (title) => `"${title}"`),
  notes: () => ["changed the notes"],
  duration: fromTo("duration", (days) => (days === 1 ? "1 day" : `${days} days`)),
  earliestStart: (_, to) => [to ? `set the earliest start to ${formatDay(to as string)}` : "removed the earliest start"],
  deadline: (_, to) => [to ? `set the deadline to ${formatDay(to as string)}` : "removed the deadline"],
  goal: (from, to) => {
    if (!to) return [`removed the goal "${from}"`];
    return [from ? `changed the goal from "${from}" to "${to}"` : `added the goal "${to}"`];
  },
  actualStart: correct("started"),
  actualFinish: correct("finished"),
  waitsOn: (from, to) => {
    const [before, after] = [from, to] as (WrittenLink | null)[];
    if (!after) return [`removed the link to "${before!.title}"`];
    if (!before) return [`linked it to "${after.title}" (${describeLink(after)})`];
    return [`changed the link to "${after.title}" from ${describeLink(before)} to ${describeLink(after)}`];
  },
  status: fromTo("status"),
  progress: fromTo("progress", (progress) => `${progress}%`),
  priority: fromTo("priority"),
  dueDate: (_, to) => [to ? `set the due date to ${formatDay(to as string)}` : "removed the due date"],
  bucket: (from, to) => [to ? `moved it to the bucket "${(to as Bucket).name}"` : `took it out of the bucket "${(from as Bucket).name}"`],
  sprint: (from, to) => [to ? `moved it to the sprint "${(to as Sprint).name}"` : `took it out of the sprint "${(from as Sprint).name}"`],
  repeat: (from, to) => {
    const [before, after] = [from, to] as [Repeat | null, Repeat];
    const how = describeRecurrence(after.recurrence);
    if (!before) return [`made it repeat ${how}`];
    if (!after.next && before.next && JSON.stringify(before.recurrence) === JSON.stringify(after.recurrence)) return ["stopped it from repeating"];
    if (after.next && !before.next) return [`made it repeat again, ${how}`];
    const was = describeRecurrence(before.recurrence);
    return [was === how ? "changed how it repeats" : `changed how it repeats from ${was} to ${how}`];
  },
  comesBackOn: (_, to) => [`made it come back on ${formatDay(to as string)}`],
  skippedDates: (_, to) => {
    const dates = listOf<string>(to);
    return [`skipped the ${dates.length > 1 ? "repeats" : "repeat"} of ${nameDates(dates)}`];
  },
  assignees: (from, to, names) => {
    const { added, removed } = compare(listOf<string>(from), listOf<string>(to), (id) => id);
    const nameAll = (ids: string[]) => listInWords(ids.map((id) => names.get(id) ?? "someone"));
    return [...(added.length > 0 ? [`assigned ${nameAll(added)}`] : []), ...(removed.length > 0 ? [`unassigned ${nameAll(removed)}`] : [])];
  },
  reviewer: (from, to, names) => {
    const [before, after] = [from, to].map((id) => id && (names.get(id as string) ?? "someone"));
    if (!after) return [`removed ${before} as the reviewer`];
    return [before ? `changed the reviewer from ${before} to ${after}` : `made ${after} the reviewer`];
  },
  tags: (from, to) => describeList("tag", listOf<Tag>(from), listOf<Tag>(to)),
  attachments: (from, to) => describeList("file link", listOf<Attachment>(from), listOf<Attachment>(to)),
  githubLinks: (from, to) => {
    const [before, after] = [from, to].map((links) => listOf<GitHubLink>(links).map((link) => ({ id: link.id, name: nameGitHubItem(link) })));
    return describeList("GitHub link", before!, after!);
  },
};

function describeList(what: string, from: { id: string; name: string }[], to: { id: string; name: string }[]): string[] {
  const { added, removed } = compare(from, to, ({ id }) => id);
  const write = (verb: string, items: { name: string }[]) =>
    items.length > 0 ? [`${verb} the ${what}${items.length > 1 ? "s" : ""} ${listInWords(items.map(({ name }) => `"${name}"`))}`] : [];
  return [...write("added", added), ...write("removed", removed)];
}

function compare<T>(from: T[], to: T[], identify: (item: T) => string) {
  const before = new Set(from.map(identify));
  const after = new Set(to.map(identify));
  return { added: to.filter((item) => !before.has(identify(item))), removed: from.filter((item) => !after.has(identify(item))) };
}

/** A list is empty when the change is to something new. */
const listOf = <T>(value: unknown) => (value ?? []) as T[];

const listInWords = (words: string[]) => new Intl.ListFormat("en").format(words);
