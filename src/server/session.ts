import { createClient, type AuthError, type SupabaseClient, type User } from "@supabase/supabase-js";
import { supabasePublishableKey, supabaseUrl } from "./config";
import { createCookieClient } from "./supabase";

/** What Supabase Auth says about who is signed in. Whether they may use Dandori is in `people.ts`. */
export type GithubAccount = {
  login: string;
  name: string;
  email: string | null;
};

/** Sign-in couldn't be checked, which says nothing about whether it is valid. */
export class SignInUnavailableError extends Error {}

/** The user id of whoever is signed in in this browser, or null. An app could send its own token as if it were a browser's. */
export async function getUserId(): Promise<string | null> {
  const claims = await readClaims(await createCookieClient());
  return claims && !claims.client_id ? claims.sub : null;
}

/** The user id an access token was issued to and the id of the app that holds it, or null when no app does or the token isn't valid. */
export async function readAppToken(token: string): Promise<{ userId: string; appId: string } | null> {
  const supabase = createClient(supabaseUrl(), supabasePublishableKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const claims = await readClaims(supabase, token);
  return claims?.client_id ? { userId: claims.sub, appId: claims.client_id } : null;
}

async function readClaims(supabase: SupabaseClient, token?: string) {
  const { data, error } = await supabase.auth.getClaims(token);
  throwIfUnavailable(error);
  return data?.claims;
}

/** The GitHub account of whoever is signed in in this browser, or null when there is none. */
export async function getGithubAccount(): Promise<GithubAccount | null> {
  const supabase = await createCookieClient();
  const { data, error } = await supabase.auth.getUser();
  throwIfUnavailable(error);
  return data.user && readGithubAccount(data.user);
}

export function readGithubAccount(user: User): GithubAccount | null {
  // `user_metadata` also holds the login, but people can edit it themselves.
  const github = user.identities?.find((identity) => identity.provider === "github")?.identity_data;
  if (!github?.user_name) return null;
  return { login: github.user_name, name: github.full_name || github.user_name, email: github.email || null };
}

function throwIfUnavailable(error: AuthError | null) {
  if (!error) return;
  const { status } = error;
  // Supabase's client reports a failed connection as status 0, and an answer it can't read without a status.
  if (status === undefined || status === 0 || status === 429 || status >= 500) {
    throw new SignInUnavailableError(error.message, { cause: error });
  }
}
