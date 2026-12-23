import { redirect } from "next/navigation";
import { getSession } from "@/server/session";
import { createCookieClient } from "@/server/supabase";
import { approve, deny } from "./actions";

/** Supabase sends people here when an app, such as Claude, asks to act for them. */
export default async function Consent({ searchParams }: PageProps<"/oauth/consent">) {
  const { authorization_id: id } = await searchParams;
  if (typeof id !== "string") return <Expired />;

  const session = await getSession();
  if (!session) {
    const returnPath = `/oauth/consent?authorization_id=${encodeURIComponent(id)}`;
    redirect(`/login?next=${encodeURIComponent(returnPath)}`);
  }

  const supabase = await createCookieClient();
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id);
  if (error) return <Expired />;
  // Supabase skips the question when this person already allowed this app.
  if (!("authorization_id" in data)) redirect(data.redirect_url);

  return (
    <>
      <h1>Let {data.client.name} use Dandori as you?</h1>
      <p>
        You’re signed in as <strong>{session.githubLogin}</strong>. {data.client.name} will be able to do in Dandori
        what you can do.
      </p>
      <p>
        You’ll be sent to <strong>{new URL(data.redirect_uri).host}</strong>. Only allow this if you started it
        yourself and know that address.
      </p>
      <form>
        <input type="hidden" name="authorization_id" value={data.authorization_id} />
        <button formAction={approve}>Allow</button>
        <button formAction={deny}>Don’t allow</button>
      </form>
    </>
  );
}

function Expired() {
  return (
    <>
      <h1>This request has expired</h1>
      <p>Go back to the app you came from and connect to Dandori again.</p>
    </>
  );
}
