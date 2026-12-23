import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export const validToken = "token-of-ada";
export const tokenWithoutGithub = "token-of-email-user";
export const tokenDuringOutage = "token-during-outage";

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

const answers: Record<string, { status: number; body: object }> = {
  [validToken]: { status: 200, body: ada },
  [tokenWithoutGithub]: {
    status: 200,
    body: { ...ada, app_metadata: { provider: "email", providers: ["email"] }, identities: [] },
  },
  [tokenDuringOutage]: {
    status: 500,
    body: { code: 500, error_code: "unexpected_failure", msg: "Unexpected failure, please check server logs" },
  },
};

const badToken = {
  status: 403,
  body: { code: 403, error_code: "bad_jwt", msg: "invalid JWT: unable to parse or verify signature" },
};

/** Stands in for Supabase Auth's `GET /user`, the only call the MCP endpoint makes to it. */
export async function startFakeSupabase() {
  const server = createServer((request, response) => {
    const token = request.headers.authorization?.replace("Bearer ", "") ?? "";
    const known = request.url === "/auth/v1/user";
    const { status, body } = known ? (answers[token] ?? badToken) : { status: 404, body: {} };
    response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, stop: () => server.close() };
}
