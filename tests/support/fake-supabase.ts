import { createHash, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

export const validToken = "token-of-ada";
export const tokenWithoutGithub = "token-of-email-user";
export const tokenDuringOutage = "token-during-outage";

/** A connecting app's request that is waiting for the person's answer. */
export const openRequest = "open-request";

/** Where the connecting app hears that answer. */
export const clientCallback = "https://client.example/callback";

const ada = {
  id: "0b0e7a52-6a0f-4f0e-9a55-3f1f5e3c9a01",
  aud: "authenticated",
  role: "authenticated",
  email: "ada@example.com",
  email_confirmed_at: "2026-01-05T10:00:00Z",
  phone: "",
  confirmed_at: "2026-01-05T10:00:00Z",
  last_sign_in_at: "2026-01-05T10:00:00Z",
  app_metadata: { provider: "github", providers: ["github"] },
  // People can edit this, so it must not decide who they are.
  user_metadata: { user_name: "someone-else", preferred_username: "someone-else", email: "ada@example.com" },
  identities: [
    {
      identity_id: "5d2f7c55-7f43-4d3a-8f0b-6f8f0d0e4b02",
      id: "1815",
      user_id: "0b0e7a52-6a0f-4f0e-9a55-3f1f5e3c9a01",
      identity_data: {
        avatar_url: "https://avatars.githubusercontent.com/u/1815?v=4",
        email: "ada@example.com",
        email_verified: true,
        full_name: "Ada",
        iss: "https://api.github.com",
        name: "Ada",
        phone_verified: false,
        preferred_username: "ada-l",
        provider_id: "1815",
        sub: "1815",
        user_name: "ada-l",
      },
      provider: "github",
      last_sign_in_at: "2026-01-05T10:00:00Z",
      created_at: "2026-01-05T10:00:00Z",
      updated_at: "2026-01-05T10:00:00Z",
      email: "ada@example.com",
    },
  ],
  created_at: "2026-01-05T10:00:00Z",
  updated_at: "2026-01-05T10:00:00Z",
  is_anonymous: false,
};

type Answer = { status: number; body?: object; location?: string };

const failure = (status: number, code: string, msg: string): Answer => ({
  status,
  body: { code: status, error_code: code, msg },
});

const users = new Map<string, Answer>([
  [validToken, { status: 200, body: ada }],
  [
    tokenWithoutGithub,
    { status: 200, body: { ...ada, app_metadata: { provider: "email", providers: ["email"] }, identities: [] } },
  ],
  [tokenDuringOutage, failure(500, "unexpected_failure", "Unexpected failure, please check server logs")],
]);
const codeChallenges = new Map<string, string>();
const refreshTokens = new Set<string>();

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

function startSession(expiresIn: number): Answer {
  const expiresAt = Math.floor(Date.now() / 1000) + expiresIn;
  const claims = { sub: ada.id, aud: ada.aud, role: ada.role, exp: expiresAt, session_id: randomUUID() };
  const accessToken = `${base64url({ alg: "HS256", typ: "JWT" })}.${base64url(claims)}.c2lnbmF0dXJl`;
  const refreshToken = randomUUID();
  users.set(accessToken, { status: 200, body: ada });
  refreshTokens.add(refreshToken);
  return {
    status: 200,
    body: {
      access_token: accessToken,
      token_type: "bearer",
      expires_in: expiresIn,
      expires_at: expiresAt,
      refresh_token: refreshToken,
      user: ada,
    },
  };
}

function signInWithGithub(query: URLSearchParams): Answer {
  const code = randomUUID();
  codeChallenges.set(code, query.get("code_challenge")!);
  const callback = new URL(query.get("redirect_to")!);
  callback.searchParams.set("code", code);
  return { status: 302, location: callback.href };
}

function exchangeCode({ auth_code, code_verifier }: Record<string, string>): Answer {
  const challenge = createHash("sha256").update(code_verifier!).digest("base64url");
  if (codeChallenges.get(auth_code!) !== challenge) {
    return failure(404, "flow_state_not_found", "invalid flow state, no valid flow state found");
  }
  codeChallenges.delete(auth_code!);
  // Already over, so that the app has to renew it on the next page.
  return startSession(-60);
}

function renewSession({ refresh_token }: Record<string, string>): Answer {
  return refreshTokens.delete(refresh_token!)
    ? startSession(3600)
    : failure(400, "refresh_token_already_used", "Invalid Refresh Token: Already Used");
}

function describeRequest(id: string): Answer {
  return {
    status: 200,
    body: {
      authorization_id: id,
      redirect_uri: clientCallback,
      client: { id: "7a1c1d5e-58f5-4d35-9d0c-2f3a6b7c8d90", name: "Claude" },
      user: { id: ada.id, email: ada.email },
      scope: "email",
    },
  };
}

function answerRequest({ action }: Record<string, string>): Answer {
  const outcome = action === "approve" ? "code=client-code" : "error=access_denied";
  return { status: 200, body: { redirect_url: `${clientCallback}?${outcome}` } };
}

async function answer(request: IncomingMessage): Promise<Answer> {
  const url = new URL(request.url!, "http://localhost");
  const body = await readJson(request);
  const user = users.get(request.headers.authorization?.replace("Bearer ", "") ?? "");

  switch (`${request.method} ${url.pathname}${url.pathname.endsWith("/token") ? url.search : ""}`) {
    case "GET /auth/v1/authorize":
      return signInWithGithub(url.searchParams);
    case "POST /auth/v1/token?grant_type=pkce":
      return exchangeCode(body);
    case "POST /auth/v1/token?grant_type=refresh_token":
      return renewSession(body);
  }

  if (!user) return failure(403, "bad_jwt", "invalid JWT: unable to parse or verify signature");
  switch (`${request.method} ${url.pathname}`) {
    case "GET /auth/v1/user":
      return user;
    case "POST /auth/v1/logout":
      return { status: 204 };
    case `GET /auth/v1/oauth/authorizations/${openRequest}`:
      return describeRequest(openRequest);
    case `POST /auth/v1/oauth/authorizations/${openRequest}/consent`:
      return answerRequest(body);
  }
  return failure(404, "oauth_authorization_not_found", "authorization not found");
}

async function readJson(request: IncomingMessage): Promise<Record<string, string>> {
  let text = "";
  for await (const chunk of request) text += chunk;
  return text ? JSON.parse(text) : {};
}

/** Stands in for the parts of Supabase Auth that the app uses. GitHub says yes to everyone, and everyone is Ada. */
export async function startFakeSupabase() {
  const server = createServer(async (request, response) => {
    const { status, body, location } = await answer(request);
    response.writeHead(status, { "Content-Type": "application/json", ...(location && { Location: location }) });
    response.end(body && JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, stop: () => server.close() };
}
