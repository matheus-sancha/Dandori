import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { saveApps } from "@/server/apps";
import { requirePerson } from "@/server/people";
import { createCookieClient } from "@/server/supabase";
import { Button } from "@/ui/button";
import { DialogPage } from "@/ui/dialog-page";
import { approve, deny } from "./actions";

export const metadata: Metadata = { title: "Connect an app" };

/** Supabase sends people here when an app, such as Claude, asks to act for them. */
export default async function Consent({ searchParams }: PageProps<"/oauth/consent">) {
  const { authorization_id: id } = await searchParams;
  const query = typeof id === "string" ? `?authorization_id=${encodeURIComponent(id)}` : "";
  const person = await requirePerson(`/oauth/consent${query}`);
  if (typeof id !== "string") return <Expired />;

  const supabase = await createCookieClient();
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id);
  if (error) return <Expired />;
  // Supabase skips the question when this person already allowed this app.
  if (!("authorization_id" in data)) {
    await saveApps(supabase);
    redirect(data.redirect_url);
  }

  return (
    <DialogPage title={`Let ${data.client.name} use Dandori as you?`}>
      <p>
        You’re signed in as <strong>{person.githubLogin}</strong>. {data.client.name} will be able to do in Dandori what
        you can do.
      </p>
      <p>
        You’ll be sent to <strong>{new URL(data.redirect_uri).host}</strong>. Only allow this if you started it
        yourself and know that address.
      </p>
      <form>
        <input type="hidden" name="authorization_id" value={data.authorization_id} />
        <Button primary formAction={approve}>
          Allow
        </Button>
        <Button formAction={deny}>Don’t allow</Button>
      </form>
    </DialogPage>
  );
}

function Expired() {
  return (
    <DialogPage title="This request has expired">
      <p>Go back to the app you came from and connect to Dandori again.</p>
    </DialogPage>
  );
}
