"use server";

import { redirect } from "next/navigation";
import { saveApps } from "@/server/apps";
import { createCookieClient } from "@/server/supabase";

export async function approve(form: FormData) {
  await answer(form, "approveAuthorization");
}

export async function deny(form: FormData) {
  await answer(form, "denyAuthorization");
}

async function answer(form: FormData, decision: "approveAuthorization" | "denyAuthorization") {
  const id = String(form.get("authorization_id"));
  const supabase = await createCookieClient();
  const { data, error } = await supabase.auth.oauth[decision](id, { skipBrowserRedirect: true });
  if (!error && decision === "approveAuthorization") await saveApps(supabase);
  // The page explains what to do when the request is no longer valid.
  redirect(error ? "/oauth/consent" : data.redirect_url);
}
