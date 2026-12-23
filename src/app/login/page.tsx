import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getVisitor } from "@/server/people";
import { safeReturnPath } from "@/server/return-path";
import { Button } from "@/ui/button";
import { DialogPage } from "@/ui/dialog-page";
import { signInWithGithub } from "../actions";

export const metadata: Metadata = { title: "Sign in" };

export default async function Login({ searchParams }: PageProps<"/login">) {
  const { next, error } = await searchParams;
  const returnPath = safeReturnPath(next);
  const visitor = await getVisitor();
  if (visitor.status !== "signed-out") redirect(returnPath);

  return (
    <DialogPage title="Sign in to Dandori">
      {error !== undefined && <p role="alert">GitHub sign-in didn’t finish. Try again.</p>}
      <form action={signInWithGithub}>
        <input type="hidden" name="next" value={returnPath} />
        <Button primary>Sign in with GitHub</Button>
      </form>
    </DialogPage>
  );
}
