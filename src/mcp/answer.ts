import type { McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import type { Outcome } from "@/model";

/** What was read, or the reason why it wasn't, in the words that the screens use. */
export const answer = (result: object | string) =>
  typeof result === "string"
    ? { isError: true, content: [{ type: "text" as const, text: result }] }
    : { content: [{ type: "text" as const, text: JSON.stringify(result) }] };

/** Answers what registers a tool that makes a change. Such a tool answers what `read` finds afterwards, or why it was refused. */
export function changeTool<Value>(server: McpServer, read: (changed: Value) => Promise<object | string>) {
  return <Input extends z.ZodObject>(
    name: string,
    { title, description, input }: { title: string; description: string; input: Input },
    command: (input: z.output<Input>) => Promise<Outcome<Value>>,
  ) => {
    server.registerTool(
      name,
      // A field that doesn't exist is refused, so that nobody thinks that it was saved.
      { title, description, inputSchema: input.strict(), annotations: { readOnlyHint: false, openWorldHint: false } },
      async (given) => {
        const outcome = await command(given as z.output<Input>);
        return answer(outcome.ok ? await read(outcome.value) : outcome.reason);
      },
    );
  };
}
