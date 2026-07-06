import OpenAI from "openai";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { getRecentOutput, runCommand } from "./terminalBridge";

// Any model id from https://opencode.ai/zen/v1/models. The -free models work
// without billing; claude/gpt/gemini models need a payment method on the
// OpenCode workspace.
const MODEL = import.meta.env.VITE_OPENCODE_MODEL || "deepseek-v4-flash-free";

// OpenCode Zen, OpenAI-compatible endpoint. The request goes through Tauri's
// Rust HTTP client (tauriFetch) because the endpoint does not send CORS
// headers, so the webview's own fetch would be blocked.
const client = new OpenAI({
  apiKey: import.meta.env.VITE_OPENCODE_API_KEY ?? "",
  baseURL: "https://opencode.ai/zen/v1",
  dangerouslyAllowBrowser: true,
  fetch: tauriFetch as unknown as typeof globalThis.fetch,
});

const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "run_command",
      description:
        "Run a shell command in one of the user's terminals and return what it printed.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "The shell command to run" },
          terminal: {
            type: "integer",
            description: "Which terminal to use: 1, 2 or 3. Defaults to 1.",
          },
        },
        required: ["command"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_terminal",
      description:
        "Read the most recent output currently shown in one of the terminals.",
      parameters: {
        type: "object",
        properties: {
          terminal: {
            type: "integer",
            description: "Which terminal to read: 1, 2 or 3. Defaults to 1.",
          },
        },
      },
    },
  },
];

const SYSTEM = `You are an AI assistant living inside a terminal app with three terminals (1, 2 and 3). You can run shell commands in any of them and read their output to help the user. Keep answers short. Prefer safe, non-destructive commands, and never run anything irreversible without being asked. After acting, briefly explain what you did.`;

function termId(args: Record<string, unknown>): number {
  const t = Number(args.terminal);
  return t === 2 || t === 3 ? t : 1;
}

async function execTool(name: string, args: Record<string, unknown>): Promise<string> {
  if (name === "run_command") return runCommand(termId(args), String(args.command ?? ""));
  if (name === "read_terminal") {
    return getRecentOutput(termId(args)) || "(terminal is empty)";
  }
  return `unknown tool: ${name}`;
}

export type AgentEvent =
  | { type: "tool"; name: string; args: Record<string, unknown> }
  | { type: "final"; text: string };

const history: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
  { role: "system", content: SYSTEM },
];

export async function ask(
  prompt: string,
  onEvent: (e: AgentEvent) => void,
): Promise<void> {
  history.push({ role: "user", content: prompt });

  for (let step = 0; step < 8; step++) {
    const res = await client.chat.completions.create({
      model: MODEL,
      max_tokens: 4096,
      tools,
      messages: history,
    });

    const msg = res.choices[0]?.message;
    if (!msg) {
      onEvent({ type: "final", text: "(empty response)" });
      return;
    }
    history.push(msg as OpenAI.Chat.Completions.ChatCompletionMessageParam);

    const calls = msg.tool_calls ?? [];
    if (calls.length === 0) {
      onEvent({ type: "final", text: msg.content ?? "" });
      return;
    }

    for (const call of calls) {
      if (call.type !== "function") continue;
      const args = JSON.parse(call.function.arguments || "{}") as Record<string, unknown>;
      onEvent({ type: "tool", name: call.function.name, args });
      const output = await execTool(call.function.name, args);
      history.push({ role: "tool", tool_call_id: call.id, content: output });
    }
  }

  onEvent({ type: "final", text: "(stopped after too many steps)" });
}
