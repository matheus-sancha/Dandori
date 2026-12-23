import { redirect } from "next/navigation";
import { safeReturnPath } from "@/server/return-path";
import { getSession } from "@/server/session";
import { signInWithGithub } from "../actions";

export default async function Login({ searchParams }: PageProps<"/login">) {
  const { next, error } = await searchParams;
  const returnPath = safeReturnPath(next);
  if (await getSession()) redirect(returnPath);

  return (
    <>
      <h1>Sign in to Dandori</h1>
      {error !== undefined && <p role="alert">GitHub sign-in didn’t finish. Try again.</p>}
      <form action={signInWithGithub}>
        <input type="hidden" name="next" value={returnPath} />
        <button>Sign in with GitHub</button>
      </form>
    </>
  );
}
