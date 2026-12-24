import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";
import type { Outcome } from "@/model";

/** Said when a change never arrived, so that making it again can help. */
export const notSent = "That wasn’t saved. Check your connection and try again.";

/** Waits for a change that is being made, and answers why it wasn't, or null when it was. */
export async function attempt(change: Promise<Outcome<unknown>>): Promise<string | null> {
  try {
    const outcome = await change;
    return outcome.ok ? null : outcome.reason;
  } catch (error) {
    // Being sent to sign in arrives as an error too.
    unstable_rethrow(error);
    if (unstable_isUnrecognizedActionError(error)) return "Dandori was updated since you opened this page. Reload it and try again.";
    return notSent;
  }
}
