import { NextResponse, type NextRequest } from "next/server";
import { appUrl } from "@/server/config";
import { updatePerson } from "@/server/people";
import { safeReturnPath } from "@/server/return-path";
import { readGithubAccount } from "@/server/session";
import { createCookieClient } from "@/server/supabase";

/** Where GitHub sign-in comes back to, with a code that is good for one session. */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const next = safeReturnPath(request.nextUrl.searchParams.get("next"));

  if (code) {
    const supabase = await createCookieClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const account = readGithubAccount(data.user);
      if (account) await updatePerson(data.user.id, account);
      return NextResponse.redirect(new URL(next, appUrl()));
    }
    console.error("Sign-in failed:", error);
  }

  const login = new URL("/login", appUrl());
  login.searchParams.set("error", "sign-in");
  login.searchParams.set("next", next);
  return NextResponse.redirect(login);
}
