import { createHash, timingSafeEqual } from "node:crypto";
import { cronSecret } from "@/server/config";
import { sendDailyEmails } from "@/server/daily-email";

/** What Vercel calls once a day, at the hour in `vercel.json`. */
export async function GET(request: Request): Promise<Response> {
  if (!isFromVercel(request.headers.get("authorization"))) return new Response("The secret is missing or wrong.", { status: 401 });
  return Response.json(await sendDailyEmails());
}

function isFromVercel(authorization: string | null): boolean {
  const secret = cronSecret();
  if (!secret || !authorization) return false;
  // Only texts of the same length can be compared without telling how much of them is right.
  const hash = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(hash(authorization), hash(`Bearer ${secret}`));
}
