import { NextResponse, type NextRequest } from "next/server";
import { appUrl } from "@/server/config";
import { safeReturnPath } from "@/server/return-path";
import { createCookieClient } from "@/server/supabase";

/** Where GitHub sign-in comes back to, with a code that is good for one session. */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const next = safeReturnPath(request.nextUrl.searchParams.get("next"));

  if (code) {
    const supabase = await createCookieClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, appUrl()));
    console.error("Sign-in failed:", error);
  }

  const login = new URL("/login", appUrl());
  login.searchParams.set("error", "sign-in");
  login.searchParams.set("next", next);
  return NextResponse.redirect(login);
}
