import {
  streamText,
  tool,
  stepCountIs,
  type ModelMessage,
  type TextStreamPart,
} from "ai";
import { z } from "zod";

console.log("agent started! ctrl-c to quit any time");
process.stdout.write("\n");

function printPrompt() {
  process.stdout.write("> ");
}

const DIM = "\x1b[2m";
const CYAN = "\x1b[36m";
const RESET = "\x1b[0m";

async function renderStream(
  fullStream: AsyncIterable<TextStreamPart<typeof tools>>,
) {
  for await (const part of fullStream) {
    switch (part.type) {
      case "reasoning-start":
        process.stdout.write(`${DIM}[thinking]\n`);
        break;
      case "reasoning-delta":
        process.stdout.write(part.text);
        break;
      case "reasoning-end":
        process.stdout.write(`${RESET}\n\n`);
        break;
      case "text-delta":
        process.stdout.write(part.text);
        break;
      case "tool-call":
        process.stdout.write(
          `${CYAN}[→ ${part.toolName}(${JSON.stringify(part.input)})]${RESET}\n\n`,
        );
        break;
      case "tool-result": {
        const preview = String(part.output).replace(/\s+/g, " ").slice(0, 80);
        process.stdout.write(
          `${CYAN}[← ${preview}${preview.length >= 80 ? "…" : ""}]${RESET}\n\n`,
        );
        break;
      }
      case "error":
        process.stdout.write(`\n[error] ${String(part.error)}\n\n`);
        break;
    }
  }
}

const tools = {
  readFile: tool({
    description: "Read a file from disk and return its contents as text.",
    inputSchema: z.object({
      path: z.string().describe("Absolute or relative path to the file."),
    }),
    execute: async ({ path }) => {
      return await Bun.file(path).text();
    },
  }),
  listDir: tool({
    description: "List the entries in a directory.",
    inputSchema: z.object({ path: z.string() }),
    execute: async ({ path }) => {
      const { stdout } = await Bun.$`ls -1 ${path}`.quiet();
      return stdout.toString();
    },
  }),
};

const messages: ModelMessage[] = [];

printPrompt();
for await (const line of console) {
  process.stdout.write("\n");

  messages.push({ role: "user", content: line });

  const result = streamText({
    model: "anthropic/claude-haiku-4.5",
    messages,
    tools,
    stopWhen: stepCountIs(10),
    providerOptions: {
      anthropic: {
        thinking: { type: "enabled", budgetTokens: 4000 },
      },
    },
  });

  await renderStream(result.fullStream);

  const finishReason = await result.finishReason;
  if (finishReason === "length") {
    process.stdout.write("\n[truncated: hit token limit]");
  } else if (finishReason === "tool-calls") {
    process.stdout.write("\n[stopped: hit step limit mid-tool-call]");
  }
  process.stdout.write("\n\n");

  messages.push(...(await result.response).messages);

  printPrompt();
}

export {};
