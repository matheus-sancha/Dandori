/* How issues, pull requests and repos on GitHub are named, for the server and the screens. */

/** An issue or a pull request. They share their numbers within a repo, so that these two are enough to find either. */
export type GitHubAddress = {
  /** Written as owner/name. */
  repo: string;
  number: number;
};

const site = String.raw`(?:https?://)?(?:www\.)?github\.com/`;
// A name of only dots would lead somewhere else in an address.
const repo = String.raw`([a-z\d][\w-]{0,99}/(?!\.{1,2}(?![\w.-]))[\w.-]{1,100})`;
const number = String.raw`([1-9]\d{0,8})`;
const itemAddress = new RegExp(`^${site}${repo}/(issues|pull)/${number}(?:[/?#].*)?$`, "i");
const shortItem = new RegExp(`^${repo}#${number}$`, "i");
const repoAddress = new RegExp(`^(?:${site})?${repo}/?$`, "i");

/**
 * Reads the address of an issue or a pull request, or `owner/repo#12`. It is null for anything else. Only the address of a
 * pull request says which of the two it is: GitHub sends the address of an issue on to a pull request with that number.
 */
export function readGitHubAddress(text: string): (GitHubAddress & { isPullRequest: true | null }) | null {
  const [, itemRepo, kind, itemNumber] = itemAddress.exec(text) ?? [];
  if (itemRepo) return { repo: itemRepo, number: Number(itemNumber), isPullRequest: kind!.toLowerCase() === "pull" || null };
  const [, repo, number] = shortItem.exec(text) ?? [];
  return repo ? { repo, number: Number(number), isPullRequest: null } : null;
}

/** Reads the address of a repo, or `owner/repo`, and answers that. It is null for anything else. */
export function readRepo(text: string): string | null {
  const [, repo] = repoAddress.exec(text) ?? [];
  return repo?.replace(/\.git$/i, "") ?? null;
}

export const nameGitHubItem = ({ repo, number }: GitHubAddress) => `${repo}#${number}`;

/** GitHub sends this on to the pull request when it is one. */
export const writeGitHubAddress = ({ repo, number }: GitHubAddress) => `https://github.com/${repo}/issues/${number}`;

/** Whether two names lead to the same repo. */
export const isSameRepo = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
