import { nameGitHubItem } from "@/github-address";
import type { CheckedGitHubLink, GitHubLink, Participant } from "@/model";
import { timeZone } from "./config";
import { database } from "./database";
import { readGitHubItem } from "./github";
import { githubLinkObject } from "./projects";

/**
 * Asks GitHub how the links of a task are now, keeps that, and answers them. It isn't a change of the task, so its
 * activity doesn't get an entry. There are none for someone who isn't a member of its project.
 */
export async function refreshGitHubLinks(person: Participant, taskId: string): Promise<CheckedGitHubLink[]> {
  const { rows } = await database().query<{ link: GitHubLink }>(
    `select ${githubLinkObject} as link from dandori.github_links
     join dandori.tasks on tasks.id = github_links.task_id
     join dandori.memberships on memberships.project_id = tasks.project_id
     where tasks.id = $1 and memberships.person_id = $2 order by github_links.added_at`,
    [taskId, person.id],
  );
  return Promise.all(rows.map(({ link }) => refresh(taskId, link)));
}

async function refresh(taskId: string, link: GitHubLink): Promise<CheckedGitHubLink> {
  let item;
  try {
    item = await readGitHubItem(link);
  } catch (error) {
    console.error(`Couldn't read ${nameGitHubItem(link)} from GitHub:`, error);
    return { ...link, lastKnown: link.checkedAt === null ? null : writeTime(link.checkedAt) };
  }
  // The task is locked as in a command, which would otherwise take the new state for a change of its own.
  const { rows } = await database().query<{ link: GitHubLink }>(
    `with task as (select id from dandori.tasks where id = $1 for update)
     update dandori.github_links set title = $3, state = $4, checked_at = now() from task
     where task_id = task.id and github_links.id = $2 returning ${githubLinkObject} as link`,
    [taskId, link.id, item?.title, item?.state],
  );
  // It has no row any more when someone removed the link a moment ago.
  return { ...(rows[0]?.link ?? link), lastKnown: null };
}

function writeTime(moment: string): { day: string; time: string } {
  // Swedish writes 2026-01-31 14:05.
  const [day, time] = new Date(moment).toLocaleString("sv-SE", { timeZone: timeZone(), dateStyle: "short", timeStyle: "short" }).split(" ");
  return { day: day!, time: time! };
}
