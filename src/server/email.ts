import { emailApiUrl, emailSettings } from "./config";

/** Long enough for a slow day, and short enough not to hold up the emails of others. */
const patience = 10_000;

export type Email = { to: string; subject: string; text: string; html: string };

/** Hands an email to Resend, which sends only the first one with the same key within a day. It throws when Resend doesn't take it. */
export async function sendEmail(email: Email, key: string): Promise<void> {
  const { apiKey, from } = emailSettings();
  const response = await fetch(`${emailApiUrl()}/emails`, {
    method: "POST",
    signal: AbortSignal.timeout(patience),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
      "User-Agent": "dandori",
    },
    body: JSON.stringify({ from, ...email }),
  });
  if (!response.ok) throw new Error(`Resend answered ${response.status}: ${await response.text()}`);
}
