import { isFromGitHub, readGitHubMessage } from "@/server/github";
import { updateGitHubLinks } from "@/server/github-links";

/** Where GitHub sends a message when an issue or a pull request changes in a repo that has the Dandori GitHub App. */
export async function POST(request: Request): Promise<Response> {
  const message = await request.text();
  if (!isFromGitHub(message, request.headers.get("x-hub-signature-256"))) return new Response("The signature is wrong.", { status: 401 });
  const news = readGitHubMessage(request.headers.get("x-github-event"), message);
  if (news) await updateGitHubLinks(news, news.item);
  return new Response(null, { status: 204 });
}
