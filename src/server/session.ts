import { createClient, type AuthError, type SupabaseClient, type User } from "@supabase/supabase-js";
import { supabasePublishableKey, supabaseUrl } from "./config";
import { createCookieClient } from "./supabase";

/** The signed-in person behind a request. */
export type Session = {
  userId: string;
  githubLogin: string;
};

/** Sign-in couldn't be checked, which says nothing about whether it is valid. */
export class SignInUnavailableError extends Error {}

/** The person signed in in this browser, or null. */
export async function getSession(): Promise<Session | null> {
  const supabase = await createCookieClient();
  return readSession(supabase);
}

/** The person an OAuth access token was issued to, or null when the token isn't valid. */
export async function getSessionFromAccessToken(token: string): Promise<Session | null> {
  const supabase = createClient(supabaseUrl(), supabasePublishableKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return readSession(supabase, token);
}

async function readSession(supabase: SupabaseClient, token?: string): Promise<Session | null> {
  // Supabase plans to stop answering this for tokens issued to apps such as Claude. Once people are
  // stored in Dandori's own database, look them up there by the token's user id instead.
  const { data, error } = await supabase.auth.getUser(token);
  if (error) {
    if (isOutage(error)) throw new SignInUnavailableError(error.message, { cause: error });
    return null;
  }
  const githubLogin = readGithubLogin(data.user);
  return githubLogin ? { userId: data.user.id, githubLogin } : null;
}

function isOutage({ status }: AuthError): boolean {
  // Supabase's client reports a failed connection as status 0.
  return status === undefined || status === 0 || status === 429 || status >= 500;
}

// `user_metadata` also holds the login, but people can edit it themselves.
function readGithubLogin(user: User): string | null {
  const github = user.identities?.find((identity) => identity.provider === "github");
  const login: unknown = github?.identity_data?.user_name;
  return typeof login === "string" && login !== "" ? login : null;
}
