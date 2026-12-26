import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

const apiKey = "re_test_only";

type Sent = { from: string; to: string; subject: string; text: string; html: string };

const refuse = (statusCode: number, name: string, message: string) => ({ status: statusCode, body: { statusCode, name, message } });

/** Stands in for the part of Resend that sends an email. */
export async function startFakeEmail() {
  const byKey = new Map<string, { id: string; content: string }>();
  const email = {
    settings: { RESEND_API_URL: "", RESEND_API_KEY: apiKey },
    sent: [] as Sent[],
    /** The addresses that it refuses to send to. */
    refused: new Set<string>(),
    /** Sends the next email, but answers as if it didn't. */
    losesNextAnswer: false,
    /** Starts again as if nothing was sent. */
    forget() {
      byKey.clear();
      email.sent.length = 0;
      email.refused.clear();
      email.losesNextAnswer = false;
    },
    stop: () => server.close(),
  };

  function answer(route: string, headers: Record<string, unknown>, content: string) {
    if (headers.authorization !== `Bearer ${apiKey}`) return refuse(401, "validation_error", "API key is invalid");
    if (route !== "POST /emails") return refuse(404, "not_found", "The requested endpoint does not exist");
    const message: Sent = JSON.parse(content);
    if (email.refused.has(message.to)) return refuse(403, "validation_error", "You can only send testing emails to your own email address.");
    const key = String(headers["idempotency-key"]);
    const known = byKey.get(key);
    if (known && known.content !== content) {
      return refuse(409, "invalid_idempotent_request", "This idempotency key has been used on a request with a different payload.");
    }
    if (known) return { status: 200, body: { id: known.id } };
    const id = randomUUID();
    byKey.set(key, { id, content });
    email.sent.push(message);
    if (!email.losesNextAnswer) return { status: 200, body: { id } };
    email.losesNextAnswer = false;
    return refuse(500, "internal_server_error", "An unexpected error occurred");
  }

  const server = createServer(async (request, response) => {
    let content = "";
    for await (const chunk of request) content += chunk;
    const { status, body } = answer(`${request.method} ${request.url}`, request.headers, content);
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  email.settings.RESEND_API_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return email;
}
