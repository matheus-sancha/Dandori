import { createHmac, generateKeyPairSync, randomUUID, verify } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

/** The GitHub App that Dandori is in the tests. */
const clientId = "Iv23liTestTestTest01";
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const webhookSecret = "a secret of the tests";
export const githubAppSettings = {
  GITHUB_WEBHOOK_SECRET: webhookSecret,
  GITHUB_APP_CLIENT_ID: clientId,
  // The kind of key file that GitHub gives.
  GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: "pkcs1", format: "pem" }) as string,
};

type Item = {
  title: string;
  state: "open" | "closed";
  /** `commits` holds when each was made. */
  pull?: { draft?: boolean; mergedAt?: string; body?: string; by?: string; commits?: string[] };
  createdAt?: string;
  updatedAt?: string;
  closedAt?: string;
  assignees?: string[];
  labels?: string[];
  comments?: Said[];
  reviews?: Said[];
  /** When a pull request became ready for review or a draft again. */
  events?: { event: "ready_for_review" | "convert_to_draft"; at: string }[];
};
type Said = { by: string; body: string; at: string };
type Repo = { isPrivate?: boolean; hasApp?: boolean; items: Record<number, Item> };

const time = "2026-01-05T10:00:00Z";
/** When something last happened to an item, which GitHub keeps itself. */
const findLastChange = ({ updatedAt, createdAt = time, comments = [], pull }: Item) =>
  updatedAt ?? [createdAt, ...comments.map(({ at }) => at), ...(pull?.commits ?? [])].toSorted((a, b) => Date.parse(a) - Date.parse(b)).at(-1)!;
const web = "https://github.com";
const api = "https://api.github.com";

const describeUser = (login: string) => ({
  login,
  id: 1815,
  node_id: "MDQ6VXNlcjE4MTU=",
  avatar_url: "https://avatars.githubusercontent.com/u/1815?v=4",
  gravatar_id: "",
  url: `${api}/users/${login}`,
  html_url: `${web}/${login}`,
  followers_url: `${api}/users/${login}/followers`,
  following_url: `${api}/users/${login}/following{/other_user}`,
  gists_url: `${api}/users/${login}/gists{/gist_id}`,
  starred_url: `${api}/users/${login}/starred{/owner}{/repo}`,
  subscriptions_url: `${api}/users/${login}/subscriptions`,
  organizations_url: `${api}/users/${login}/orgs`,
  repos_url: `${api}/users/${login}/repos`,
  events_url: `${api}/users/${login}/events{/privacy}`,
  received_events_url: `${api}/users/${login}/received_events`,
  type: "User",
  user_view_type: "public",
  site_admin: false,
});

/** What GitHub answers about an issue, or about a pull request when it is asked for as an issue. */
function describeItem(repo: string, number: number, item: Item) {
  const { title, state, pull, createdAt = time, assignees = [], labels = [], comments = [] } = item;
  const url = `${api}/repos/${repo}/issues/${number}`;
  const page = `${web}/${repo}/${pull ? "pull" : "issues"}/${number}`;
  const user = describeUser(pull?.by ?? repo.split("/")[0]!);
  const closedAt = state === "closed" ? (pull?.mergedAt ?? item.closedAt ?? time) : null;
  return {
    url,
    repository_url: `${api}/repos/${repo}`,
    labels_url: `${url}/labels{/name}`,
    comments_url: `${url}/comments`,
    events_url: `${url}/events`,
    html_url: page,
    id: 7281150587,
    node_id: pull ? "PR_kwDOWaugh88AAAABaPloag" : "I_kwDOWaugh88AAAABaPlo0g",
    number,
    title,
    user,
    labels: labels.map((name) => ({ id: 208045946, node_id: "MDU6TGFiZWwyMDgwNDU5NDY=", url: `${url}/labels/${name}`, name, color: "ededed", default: false, description: null })),
    state,
    locked: false,
    assignees: assignees.map(describeUser),
    milestone: null,
    comments: comments.length,
    created_at: createdAt,
    updated_at: findLastChange(item),
    closed_at: closedAt,
    assignee: assignees[0] ? describeUser(assignees[0]) : null,
    author_association: "OWNER",
    issue_field_values: [],
    type: null,
    active_lock_reason: null,
    ...(pull
      ? {
          draft: pull.draft ?? false,
          pull_request: {
            url: `${api}/repos/${repo}/pulls/${number}`,
            html_url: page,
            diff_url: `${page}.diff`,
            patch_url: `${page}.patch`,
            merged_at: pull.mergedAt ?? null,
          },
        }
      : {
          sub_issues_summary: { total: 0, completed: 0, percent_completed: 0 },
          issue_dependencies_summary: { blocked_by: 0, total_blocked_by: 0, blocking: 0, total_blocking: 0 },
          parent_issue_url: null,
          pinned_comment: null,
          status: null,
        }),
    body: pull?.body ?? null,
    closed_by: closedAt ? user : null,
    reactions: { url: `${url}/reactions`, total_count: 0, "+1": 0, "-1": 0, laugh: 0, hooray: 0, confused: 0, heart: 0, rocket: 0, eyes: 0 },
    timeline_url: `${url}/timeline`,
    performed_via_github_app: null,
    state_reason: state === "closed" && !pull ? "completed" : null,
  };
}

const describeComment = (repo: string, number: number, { by, body, at }: Said) => ({
  url: `${api}/repos/${repo}/issues/comments/8126778294`,
  html_url: `${web}/${repo}/issues/${number}#issuecomment-8126778294`,
  issue_url: `${api}/repos/${repo}/issues/${number}`,
  id: 8126778294,
  node_id: "IC_kwDOWaugh88AAAAB5GPl9g",
  user: describeUser(by),
  created_at: at,
  updated_at: at,
  body,
  author_association: "OWNER",
  performed_via_github_app: null,
});

const describeCommit = (repo: string, date: string) => {
  const by = { name: repo.split("/")[0], email: "someone@example.com", date };
  const sha = "6dcb09b5b57875f334f61aebed695e2e4193db5e";
  return { sha, node_id: "C_kwDOWaugh88", commit: { author: by, committer: by, message: "A change", comment_count: 0 }, parents: [] };
};

const describeReview = (repo: string, number: number, { by, body, at }: Said) => ({
  id: 6536747151,
  node_id: "PRR_kwDOWaugh88AAAABhZ4Zzw",
  user: describeUser(by),
  body,
  commit_id: "6dcb09b5b57875f334f61aebed695e2e4193db5e",
  submitted_at: at,
  updated_at: at,
  state: "commented",
  html_url: `${web}/${repo}/pull/${number}#pullrequestreview-6536747151`,
  pull_request_url: `${api}/repos/${repo}/pulls/${number}`,
  author_association: "OWNER",
  _links: {},
});

const describeEvent = (repo: string, event: string, at: string) => ({
  id: 21906218230,
  node_id: "RFRE_lADOWaugh88AAAABaPloas8AAAAFGbVe9g",
  url: `${api}/repos/${repo}/issues/events/21906218230`,
  actor: describeUser(repo.split("/")[0]!),
  event,
  commit_id: null,
  commit_url: null,
  created_at: at,
  performed_via_github_app: null,
});

/** All that happened to an item, first one first. A pull request that names another item shows there as it is now. */
function describeTimeline(repo: string, number: number, repos: Record<string, Repo>) {
  const { pull, comments = [], reviews = [], events = [], assignees = [], createdAt = time } = repos[repo]!.items[number]!;
  const by = describeUser(repo.split("/")[0]!);
  // Another repo has to write the full name.
  const naming = Object.entries(repos).flatMap(([other, { items }]) => {
    const name = new RegExp(`${other === repo ? "" : repo}#${number}\\b`);
    return Object.entries(items).flatMap(([number, item]) => (name.test(item.pull?.body ?? "") ? [{ repo: other, number: Number(number), item }] : []));
  });
  const all: [at: string, line: object][] = [
    ...assignees.map((login): [string, object] => [createdAt, { ...describeEvent(repo, "assigned", createdAt), assignee: describeUser(login) }]),
    ...comments.map((said): [string, object] => [said.at, { ...describeComment(repo, number, said), event: "commented", actor: describeUser(said.by) }]),
    ...reviews.map((said): [string, object] => [said.at, { ...describeReview(repo, number, said), event: "reviewed" }]),
    ...events.map(({ event, at }): [string, object] => [at, describeEvent(repo, event, at)]),
    ...(pull?.commits ?? []).map((at): [string, object] => {
      const { commit, ...rest } = describeCommit(repo, at);
      return [at, { ...rest, ...commit, event: "committed" }];
    }),
    ...naming.map(({ repo, number, item }): [string, object] => {
      const at = item.createdAt ?? time;
      const issue = { ...describeItem(repo, number, item), repository: describeRepo(repo) };
      return [at, { actor: by, created_at: at, updated_at: at, source: { type: "issue", issue }, event: "cross-referenced" }];
    }),
  ];
  return all.sort(([a], [b]) => Date.parse(a) - Date.parse(b)).map(([, line]) => line);
}

const describeRepo = (repo: string) => ({
  id: 1503305863,
  node_id: "R_kgDOWaugh8",
  name: repo.split("/")[1],
  full_name: repo,
  private: true,
  owner: describeUser(repo.split("/")[0]!),
  html_url: `${web}/${repo}`,
  description: null,
  fork: false,
  url: `${api}/repos/${repo}`,
  created_at: time,
  updated_at: time,
  pushed_at: time,
  default_branch: "main",
});

/** A pull request in a message, which says more than when it is asked for as an issue. */
function describePull(repo: string, number: number, item: Item & { pull: object }) {
  const url = `${api}/repos/${repo}/pulls/${number}`;
  const { node_id, html_url, title, user, state, locked, body, created_at, updated_at, closed_at, labels, milestone, author_association } =
    describeItem(repo, number, item);
  const { mergedAt = null, draft = false } = item.pull as NonNullable<Item["pull"]>;
  const side = (ref: string) => ({ label: `${repo.split("/")[0]}:${ref}`, ref, sha: "6dcb09b5b57875f334f61aebed695e2e4193db5e", user, repo: describeRepo(repo) });
  return {
    url,
    id: 2281150587,
    node_id,
    html_url,
    diff_url: `${html_url}.diff`,
    patch_url: `${html_url}.patch`,
    issue_url: `${api}/repos/${repo}/issues/${number}`,
    number,
    state,
    locked,
    title,
    user,
    body,
    created_at,
    updated_at,
    closed_at,
    merged_at: mergedAt,
    merge_commit_sha: mergedAt && "e5bd3914e2e596debea16f433f57875b5b90bcd6",
    assignee: null,
    assignees: [],
    requested_reviewers: [],
    requested_teams: [],
    labels,
    milestone,
    draft,
    commits_url: `${url}/commits`,
    statuses_url: `${api}/repos/${repo}/statuses/6dcb09b5b57875f334f61aebed695e2e4193db5e`,
    head: side("change"),
    base: side("main"),
    author_association,
    auto_merge: null,
    active_lock_reason: null,
    merged: mergedAt !== null,
    mergeable: null,
    rebaseable: null,
    mergeable_state: "unknown",
    merged_by: mergedAt && user,
    comments: 0,
    review_comments: 0,
    maintainer_can_modify: false,
    commits: 1,
    additions: 3,
    deletions: 1,
    changed_files: 1,
  };
}

/** What GitHub sends when something happened to an issue or a pull request, with its signature. */
export function writeMessage(repo: string, number: number, action: string, item: Item, secret = webhookSecret) {
  const { pull } = item;
  const body = JSON.stringify({
    action,
    ...(pull ? { number, pull_request: describePull(repo, number, { ...item, pull }) } : { issue: describeItem(repo, number, item) }),
    repository: describeRepo(repo),
    sender: describeUser(repo.split("/")[0]!),
    installation: { id: installationId, node_id: "MDIzOkludGVncmF0aW9uSW5zdGFsbGF0aW9uNDI=" },
  });
  return signMessage(pull ? "pull_request" : "issues", body, secret);
}

/** A message as GitHub sends it. */
export function signMessage(event: string, body: string, secret = webhookSecret) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "GitHub-Hookshot/044aadd",
    "X-GitHub-Delivery": randomUUID(),
    "X-GitHub-Event": event,
    "X-Hub-Signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
  };
  return { method: "POST", headers, body };
}

/** GitHub installs an app per account, for all of its repos or some of them. */
const installationId = 42;
const permissions = { issues: "read", metadata: "read", pull_requests: "read" };
const describeInstallation = (login: string) => ({
  id: installationId,
  client_id: clientId,
  account: describeUser(login),
  repository_selection: "selected",
  access_tokens_url: `${api}/app/installations/${installationId}/access_tokens`,
  repositories_url: `${api}/installation/repositories`,
  html_url: `${web}/settings/installations/${installationId}`,
  app_id: 1236702,
  app_slug: "dandori-test",
  target_id: 1815,
  target_type: "User",
  permissions,
  events: [],
  created_at: time,
  updated_at: time,
  single_file_name: null,
  has_multiple_single_files: false,
  single_file_paths: [],
  suspended_by: null,
  suspended_at: null,
});

type Answer = { status: number; body: object };

const refuse = (status: number, message: string): Answer => ({
  status,
  body: { message, documentation_url: "https://docs.github.com/rest", status: String(status) },
});
const notFound = refuse(404, "Not Found");

/** Whether a token says, signed with the app's key, that its holder is the app, for no longer than GitHub allows. */
function isApp(token: string): boolean {
  const [head, claims, signature] = token.split(".");
  if (!signature) return false;
  const { iss, iat, exp } = JSON.parse(Buffer.from(claims!, "base64url").toString());
  const now = Date.now() / 1000;
  const isTimely = iat <= now && exp > now && exp <= now + 600;
  return iss === clientId && isTimely && verify("sha256", Buffer.from(`${head}.${claims}`), publicKey, Buffer.from(signature, "base64url"));
}

/** Stands in for the part of GitHub's API that reads issues and pull requests, one or a list, also as a GitHub App. */
export async function startFakeGithub(repos: Record<string, Repo>) {
  const tokens = new Set<string>();
  /** What was asked, such as `GET /repos/ada-l/fair/issues/1`, and who asked. */
  const asked: { question: string; as: "the app" | "an installation" | "nobody" }[] = [];
  const github = { url: "", asked, isDown: false, stop: () => server.close() };

  function answer(request: IncomingMessage): Answer {
    const { pathname, searchParams } = new URL(request.url!, api);
    const token = request.headers.authorization?.replace("Bearer ", "");
    const as = !token ? "nobody" : tokens.has(token) ? "an installation" : isApp(token) ? "the app" : null;
    if (!as) return refuse(401, "Bad credentials");
    asked.push({ question: `${request.method} ${pathname}`, as });
    if (github.isDown) return refuse(503, "Service Unavailable");
    if (!request.headers["user-agent"]) return refuse(403, "Request forbidden by administrative rules.");

    const [, repoName = "", place] = pathname.match(/^\/repos\/([^/]+\/[^/]+)(?:\/(.+))?$/) ?? [];
    const [name, repo] = Object.entries(repos).find(([name]) => name.toLowerCase() === repoName.toLowerCase()) ?? [];
    if (place === "installation" || pathname.startsWith("/app/")) {
      if (as !== "the app") return refuse(401, "A JSON web token could not be decoded");
      if (place) return repo?.hasApp ? { status: 200, body: describeInstallation(name!.split("/")[0]!) } : notFound;
      if (pathname === "/app/installations") {
        const installed = Object.entries(repos).find(([, { hasApp }]) => hasApp);
        return { status: 200, body: installed ? [describeInstallation(installed[0].split("/")[0]!)] : [] };
      }
      if (request.method !== "POST" || pathname !== `/app/installations/${installationId}/access_tokens`) return notFound;
      const created = `ghs_${randomUUID()}`;
      tokens.add(created);
      const expiresAt = new Date(Date.now() + 3_600_000).toISOString().replace(/\.\d+/, "");
      return { status: 201, body: { token: created, expires_at: expiresAt, permissions, repository_selection: "selected" } };
    }
    if (!repo || (repo.isPrivate && !(repo.hasApp && as === "an installation"))) return notFound;
    if (!place) return { status: 200, body: { ...describeRepo(name!), private: repo.isPrivate ?? false } };
    const [, list, number, part] = place.match(/^(issues|pulls)(?:\/(\d+)(?:\/(comments|commits|timeline))?)?$/) ?? [];
    const item = repo.items[Number(number)];
    if (item && list === "issues" && !part) return { status: 200, body: describeItem(name!, Number(number), item) };
    const found = findList();
    if (!found) return notFound;
    const [length, page] = [Number(searchParams.get("per_page") ?? 30), Number(searchParams.get("page") ?? 1)];
    return { status: 200, body: found.slice((page - 1) * length, page * length) };

    /** What a list has on all of its pages together. */
    function findList(): object[] | null {
      if (item) {
        if (list === "issues" && part === "timeline") return describeTimeline(name!, Number(number), repos);
        if (list === "issues" && part === "comments") return (item.comments ?? []).map((comment) => describeComment(name!, Number(number), comment));
        return list === "pulls" && part === "commits" ? (item.pull?.commits ?? []).map((date) => describeCommit(name!, date)) : null;
      }
      if (!list || number) return null;
      const assignee = searchParams.get("assignee")?.toLowerCase();
      const open = Object.entries(repo!.items).filter(([, { state }]) => searchParams.get("state") !== "open" || state === "open");
      if (list === "issues") {
        return open
          .filter(([, { assignees = [] }]) => !assignee || assignees.some((login) => login.toLowerCase() === assignee))
          .map(([number, item]) => describeItem(name!, Number(number), item));
      }
      return open.flatMap(([number, item]) => (item.pull ? [describePull(name!, Number(number), { ...item, pull: item.pull })] : []));
    }
  }

  const server = createServer((request, response) => {
    const { status, body } = answer(request);
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  github.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return github;
}
