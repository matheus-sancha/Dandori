import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

/** Who can sign in through the stand-in for GitHub. */
export const ada = createUser("0b0e7a52-6a0f-4f0e-9a55-3f1f5e3c9a01", 1815, "ada-l", "Ada Lovelace");
export const grace = createUser("7c1d2f43-2b9e-4c58-8d17-9e2a4b6c8d02", 1906, "grace-h", "Grace Hopper");
const users = [ada, grace];

/** Connecting apps' requests, named after what happens to them. */
export const openRequest = "open-request";
export const requestFromNamelessApp = "request-from-nameless-app";
export const requestFromAllowedApp = "request-from-allowed-app";
export const requestForgottenBeforeAnswer = "request-forgotten-before-answer";

/** The apps that connect. An app doesn't have to say what it is called. */
export const claude = { id: "7a1c1d5e-58f5-4d35-9d0c-2f3a6b7c8d90", name: "Claude", uri: "", logo_uri: "" };
export const namelessApp = { ...claude, id: "2e4b6d8f-1a3c-4e5f-8b7d-9c0e1f2a3b4c", name: "" };

/** Where the connecting app hears the person's answer. */
export const clientCallback = "https://client.example/callback";

function createUser(id: string, githubId: number, login: string, name: string) {
  const email = `${login}@example.com`;
  const time = "2026-01-05T10:00:00Z";
  return {
    id,
    aud: "authenticated",
    role: "authenticated",
    email,
    email_confirmed_at: time,
    phone: "",
    confirmed_at: time,
    last_sign_in_at: time,
    app_metadata: { provider: "github", providers: ["github"] },
    // People can edit this, so it must not decide who they are.
    user_metadata: { user_name: "ada-l", preferred_username: "ada-l", full_name: "Someone else", email },
    identities: [
      {
        identity_id: randomUUID(),
        id: String(githubId),
        user_id: id,
        identity_data: {
          avatar_url: `https://avatars.githubusercontent.com/u/${githubId}?v=4`,
          email,
          email_verified: true,
          full_name: name,
          iss: "https://api.github.com",
          name,
          phone_verified: false,
          preferred_username: login,
          provider_id: String(githubId),
          sub: String(githubId),
          user_name: login,
        },
        provider: "github",
        last_sign_in_at: time,
        created_at: time,
        updated_at: time,
        email,
      },
    ],
    created_at: time,
    updated_at: time,
    is_anonymous: false,
  };
}

type User = typeof ada;

const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const keyId = randomUUID();
const publicKeys = {
  keys: [{ ...publicKey.export({ format: "jwk" }), alg: "ES256", use: "sig", key_ops: ["verify"], ext: true, kid: keyId }],
};

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** An access token as Supabase signs them, for the time given in seconds. Only one that an app got names the app. */
export function createAccessToken(user: User, { app, expiresIn = 3600 }: { app?: typeof claude; expiresIn?: number } = {}): string {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    sub: user.id,
    aud: user.aud,
    role: user.role,
    email: user.email,
    app_metadata: user.app_metadata,
    user_metadata: user.user_metadata,
    iat: now,
    exp: now + expiresIn,
    session_id: randomUUID(),
    ...(app && { client_id: app.id }),
  };
  const content = `${base64url({ alg: "ES256", kid: keyId, typ: "JWT" })}.${base64url(claims)}`;
  const signature = sign("sha256", Buffer.from(content), { key: privateKey, dsaEncoding: "ieee-p1363" });
  return `${content}.${signature.toString("base64url")}`;
}

type Answer = { status: number; body?: object | string; location?: string };

const failure = (status: number, code: string, msg: string): Answer => ({
  status,
  body: { code: status, error_code: code, msg },
});

const usersByToken = new Map<string, User>();
const codes = new Map<string, { user: User; challenge: string }>();
const refreshTokens = new Map<string, User>();

function startSession(user: User, expiresIn: number): Answer {
  const accessToken = createAccessToken(user, { expiresIn });
  const refreshToken = randomUUID();
  usersByToken.set(accessToken, user);
  refreshTokens.set(refreshToken, user);
  return {
    status: 200,
    body: {
      access_token: accessToken,
      token_type: "bearer",
      expires_in: expiresIn,
      expires_at: Math.floor(Date.now() / 1000) + expiresIn,
      refresh_token: refreshToken,
      user,
    },
  };
}

function askGithubAccount(): Answer {
  const buttons = users.map(({ identities: [github] }) => {
    const login = github!.identity_data.user_name;
    return `<form method="post"><button name="login" value="${login}">Continue as ${login}</button></form>`;
  });
  return { status: 200, body: `<!doctype html><title>GitHub</title>${buttons.join("")}` };
}

function returnFromGithub(query: URLSearchParams, login: string): Answer {
  const user = users.find(({ identities: [github] }) => github!.identity_data.user_name === login)!;
  const code = randomUUID();
  codes.set(code, { user, challenge: query.get("code_challenge")! });
  const callback = new URL(query.get("redirect_to")!);
  callback.searchParams.set("code", code);
  return { status: 303, location: callback.href };
}

function exchangeCode({ auth_code, code_verifier }: Record<string, string>): Answer {
  const code = codes.get(auth_code!);
  if (code?.challenge !== createHash("sha256").update(code_verifier!).digest("base64url")) {
    return failure(404, "flow_state_not_found", "invalid flow state, no valid flow state found");
  }
  codes.delete(auth_code!);
  // Already over, so that the app has to renew it on the next page.
  return startSession(code.user, -60);
}

function renewSession({ refresh_token }: Record<string, string>): Answer {
  const user = refreshTokens.get(refresh_token!);
  if (!user) return failure(400, "refresh_token_already_used", "Invalid Refresh Token: Already Used");
  refreshTokens.delete(refresh_token!);
  return startSession(user, 3600);
}

const requestNotFound = failure(404, "oauth_authorization_not_found", "authorization not found");

function describeRequest(id: string, user: User): Answer {
  if (id === requestFromAllowedApp) return answerRequest(openRequest, "approve", user);
  if (![openRequest, requestFromNamelessApp, requestForgottenBeforeAnswer].includes(id)) return requestNotFound;
  return {
    status: 200,
    body: {
      authorization_id: id,
      redirect_uri: clientCallback,
      client: id === requestFromNamelessApp ? namelessApp : claude,
      user: { id: user.id, email: user.email },
      scope: "email",
    },
  };
}

/** The apps that each person allowed, by the person's id. */
const allowed = new Map<string, Set<typeof claude>>();

function answerRequest(id: string, action: string, user: User): Answer {
  if (id !== openRequest && id !== requestFromNamelessApp) return requestNotFound;
  const app = id === openRequest ? claude : namelessApp;
  if (action === "approve") allowed.set(user.id, new Set([...(allowed.get(user.id) ?? []), app]));
  const outcome = action === "approve" ? "code=client-code" : "error=access_denied";
  return { status: 200, body: { redirect_url: `${clientCallback}?${outcome}` } };
}

async function answer(request: IncomingMessage): Promise<Answer> {
  const { pathname, searchParams } = new URL(request.url!, "http://localhost");
  const route = `${request.method} ${pathname.replace("/auth/v1", "")}`;
  const body = await readBody(request);

  switch (route) {
    case "GET /.well-known/jwks.json":
      return { status: 200, body: publicKeys };
    case "GET /authorize":
      return askGithubAccount();
    case "POST /authorize":
      return returnFromGithub(searchParams, body.login!);
    case "POST /token":
      return searchParams.get("grant_type") === "pkce" ? exchangeCode(body) : renewSession(body);
  }

  const user = usersByToken.get(request.headers.authorization?.replace("Bearer ", "") ?? "");
  if (!user) return failure(403, "bad_jwt", "invalid JWT: unable to parse or verify signature");
  if (route === "GET /user") return { status: 200, body: user };
  if (route === "POST /logout") return { status: 204 };
  // Supabase answers this only to the person's own session, and not to an app's token.
  if (route === "GET /user/oauth/grants") {
    const grants = [...(allowed.get(user.id) ?? [])].map((client) => ({ client, scopes: ["email"], granted_at: user.created_at }));
    return { status: 200, body: grants };
  }

  const [, id, consent] = pathname.match(/\/oauth\/authorizations\/([^/]+)(\/consent)?$/) ?? [];
  if (!id) return failure(404, "not_found", "404 page not found");
  return consent ? answerRequest(id, body.action!, user) : describeRequest(id, user);
}

async function readBody(request: IncomingMessage): Promise<Record<string, string>> {
  let text = "";
  for await (const chunk of request) text += chunk;
  const type = request.headers["content-type"] ?? "";
  if (type.includes("json")) return text ? JSON.parse(text) : {};
  const form = await new Response(text, { headers: { "Content-Type": type } }).formData().catch(() => new FormData());
  return Object.fromEntries([...form].map(([name, value]) => [name, String(value)]));
}

/** Stands in for the parts of Supabase Auth that the app uses, and for GitHub behind it. */
export async function startFakeSupabase() {
  const server = createServer(async (request, response) => {
    const { status, body, location } = await answer(request);
    const isPage = typeof body === "string";
    response.writeHead(status, {
      "Content-Type": isPage ? "text/html" : "application/json",
      ...(location && { Location: location }),
    });
    response.end(isPage ? body : body && JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, stop: () => server.close() };
}
