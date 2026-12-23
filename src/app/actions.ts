"use server";

import { redirect } from "next/navigation";
import { appUrl } from "@/server/config";
import { safeReturnPath } from "@/server/return-path";
import { createCookieClient } from "@/server/supabase";

export async function signInWithGithub(form: FormData) {
  const callback = new URL("/auth/callback", appUrl());
  callback.searchParams.set("next", safeReturnPath(form.get("next")));

  const supabase = await createCookieClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "github",
    options: { redirectTo: callback.href },
  });
  if (error) throw error;
  redirect(data.url);
}

export async function signOut() {
  const supabase = await createCookieClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
