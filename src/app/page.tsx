import { redirect } from "next/navigation";
import { mcpUrl } from "@/server/config";
import { getSession } from "@/server/session";
import { signOut } from "./actions";

export default async function Home() {
  const session = await getSession();
  if (!session) redirect("/login");

  return (
    <>
      <h1>You’re signed in as {session.githubLogin}</h1>
      <p>To use Dandori from the Claude app, add a custom connector with this address:</p>
      <p>
        <code>{mcpUrl()}</code>
      </p>
      <form action={signOut}>
        <button>Sign out</button>
      </form>
    </>
  );
}
