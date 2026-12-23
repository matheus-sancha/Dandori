import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getVisitor } from "@/server/people";
import { Button } from "@/ui/button";
import { DialogPage } from "@/ui/dialog-page";
import { signOut } from "../actions";

export const metadata: Metadata = { title: "Not allowed" };

export default async function NotAllowed() {
  const visitor = await getVisitor();
  if (visitor.status !== "not-allowed") redirect("/");

  return (
    <DialogPage title="This account isn’t allowed in">
      <p>
        You signed in to GitHub as <strong>{visitor.githubLogin}</strong>, and that worked. But only some accounts can
        use this Dandori, and yours isn’t one of them.
      </p>
      <p>Ask the person who runs it to add you, or sign out and use another GitHub account.</p>
      <form action={signOut}>
        <Button>Sign out</Button>
      </form>
    </DialogPage>
  );
}
