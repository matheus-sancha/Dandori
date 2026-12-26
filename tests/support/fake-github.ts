import { generateKeyPairSync, randomUUID, verify } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

/** The GitHub App that Dandori is in the tests. */
const clientId = "Iv23liTestTestTest01";
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
export const githubAppSettings = {
  GITHUB_APP_CLIENT_ID: clientId,
  // The kind of key file that GitHub gives.
  GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: "pkcs1", format: "pem" }) as string,
};

type Item = { title: string; state: "open" | "closed"; pull?: { draft?: boolean; mergedAt?: string } };
type Repo = { isPrivate?: boolean; hasApp?: boolean; items: Record<number, Item> };

const time = "2026-01-05T10:00:00Z";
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
function describeItem(repo: string, number: number, { title, state, pull }: Item) {
  const url = `${api}/repos/${repo}/issues/${number}`;
  const page = `${web}/${repo}/${pull ? "pull" : "issues"}/${number}`;
  const user = describeUser(repo.split("/")[0]!);
  const closedAt = state === "closed" ? (pull?.mergedAt ?? time) : null;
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
    labels: [],
    state,
    locked: false,
    assignees: [],
    milestone: null,
    comments: 0,
    created_at: time,
    updated_at: time,
    closed_at: closedAt,
    assignee: null,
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
    body: null,
    closed_by: closedAt ? user : null,
    reactions: { url: `${url}/reactions`, total_count: 0, "+1": 0, "-1": 0, laugh: 0, hooray: 0, confused: 0, heart: 0, rocket: 0, eyes: 0 },
    timeline_url: `${url}/timeline`,
    performed_via_github_app: null,
    state_reason: state === "closed" && !pull ? "completed" : null,
  };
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

/** Stands in for the part of GitHub's API that reads issues and pull requests, also as a GitHub App. */
export async function startFakeGithub(repos: Record<string, Repo>) {
  const tokens = new Set<string>();
  /** What was asked, such as `GET /repos/ada-l/fair/issues/1`, and who asked. */
  const asked: { question: string; as: "the app" | "an installation" | "nobody" }[] = [];
  const github = { url: "", asked, isDown: false, stop: () => server.close() };

  function answer(request: IncomingMessage): Answer {
    const { pathname } = new URL(request.url!, api);
    const token = request.headers.authorization?.replace("Bearer ", "");
    const as = !token ? "nobody" : tokens.has(token) ? "an installation" : isApp(token) ? "the app" : null;
    if (!as) return refuse(401, "Bad credentials");
    asked.push({ question: `${request.method} ${pathname}`, as });
    if (github.isDown) return refuse(503, "Service Unavailable");
    if (!request.headers["user-agent"]) return refuse(403, "Request forbidden by administrative rules.");

    const [, repoName = "", place] = pathname.match(/^\/repos\/([^/]+\/[^/]+)\/(.+)$/) ?? [];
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
    const [, number] = place?.match(/^issues\/(\d+)$/) ?? [];
    const item = repo?.items[Number(number)];
    const isVisible = repo && (!repo.isPrivate || (repo.hasApp && as === "an installation"));
    return item && isVisible ? { status: 200, body: describeItem(name!, Number(number), item) } : notFound;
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
