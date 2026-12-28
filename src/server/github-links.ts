import { nameGitHubItem, type GitHubAddress } from "@/github-address";
import type { CheckedGitHubLink, GitHubLink, Participant } from "@/model";
import { timeZone } from "./config";
import { database } from "./database";
import { readGitHubItem, type GitHubItem } from "./github";
import { githubLinkObject } from "./projects";

/** The links of a task as GitHub last told. There are none for someone who isn't a member of its project. */
export async function readGitHubLinks(person: Participant, taskId: string): Promise<GitHubLink[]> {
  const { rows } = await database().query<{ link: GitHubLink }>(
    `select ${githubLinkObject} as link from dandori.github_links
     join dandori.tasks on tasks.id = github_links.task_id
     join dandori.memberships on memberships.project_id = tasks.project_id
     where tasks.id = $1 and memberships.person_id = $2 order by github_links.added_at`,
    [taskId, person.id],
  );
  return rows.map(({ link }) => link);
}

/**
 * Asks GitHub how the links of a task are now, keeps that, and answers them. It isn't a change of the task, so its
 * activity doesn't get an entry.
 */
export async function refreshGitHubLinks(person: Participant, taskId: string): Promise<CheckedGitHubLink[]> {
  return Promise.all((await readGitHubLinks(person, taskId)).map(refresh));
}

async function refresh(link: GitHubLink): Promise<CheckedGitHubLink> {
  let item;
  try {
    item = await readGitHubItem(link);
  } catch (error) {
    console.error(`Couldn't read ${nameGitHubItem(link)} from GitHub:`, error);
    return { ...link, lastKnown: link.checkedAt === null ? null : writeTime(link.checkedAt) };
  }
  const [kept] = await keep(item, "id = $5", [link.id]);
  // It isn't there any more when someone removed the link a moment ago.
  return { ...(kept ?? link), lastKnown: null };
}

/** Keeps what GitHub sent about an issue or a pull request, in every task that links to it. */
export async function updateGitHubLinks({ repo, number }: GitHubAddress, item: GitHubItem): Promise<void> {
  await keep(item, "lower(repo) = lower($5) and number = $6", [repo, number]);
}

/**
 * Keeps how an item is on GitHub in the links that a condition picks, unless they already know something newer. The tasks
 * are locked as in a command, which would otherwise take the new state for a change of its own.
 */
async function keep(item: GitHubItem | null, condition: string, values: unknown[]): Promise<GitHubLink[]> {
  const { rows } = await database().query<{ link: GitHubLink }>(
    `with locked as (
       select id from dandori.tasks where id in (select task_id from dandori.github_links where ${condition}) order by id for update
     )
     update dandori.github_links set
       title = case when changed_at > $3 then title else $1 end,
       state = case when changed_at > $3 then state else $2 end,
       changed_at = case when changed_at > $3 then changed_at else $3 end,
       is_pull_request = coalesce($4, is_pull_request),
       checked_at = now()
     where task_id in (select id from locked) and ${condition} returning ${githubLinkObject} as link`,
    [item?.title, item?.state, item?.changedAt, item?.isPullRequest, ...values],
  );
  return rows.map(({ link }) => link);
}

function writeTime(moment: string): { day: string; time: string } {
  // Swedish writes 2026-01-31 14:05.
  const [day, time] = new Date(moment).toLocaleString("sv-SE", { timeZone: timeZone(), dateStyle: "short", timeStyle: "short" }).split(" ");
  return { day: day!, time: time! };
}
