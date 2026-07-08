import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockCreate } = vi.hoisted(() => ({ mockCreate: vi.fn() }));

vi.mock("openai", () => ({
  default: class {
    chat = { completions: { create: mockCreate } };
  },
}));

vi.mock("@tauri-apps/plugin-http", () => ({ fetch: vi.fn() }));

vi.mock("./terminalBridge", () => ({
  runCommand: vi.fn().mockResolvedValue("mock command output"),
  getRecentOutput: vi.fn().mockReturnValue("mock recent output"),
}));

import { getRecentOutput, runCommand } from "./terminalBridge";

function toolCallResponse(name: string, args: Record<string, unknown>) {
  return {
    choices: [
      {
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            { id: "call_1", type: "function", function: { name, arguments: JSON.stringify(args) } },
          ],
        },
      },
    ],
  };
}

function finalResponse(text: string) {
  return { choices: [{ message: { role: "assistant", content: text } }] };
}

// This is the boundary between the LLM and the real terminals: the AI never
// touches a pty directly, it can only reach run_command/read_terminal, and
// only with a terminal id clamped to 1/2/3. That boundary is what these tests pin.
describe("agent tool-calling loop", () => {
  beforeEach(() => {
    vi.resetModules();
    mockCreate.mockReset();
    vi.mocked(runCommand).mockClear();
    vi.mocked(getRecentOutput).mockClear();
  });

  it("returns a final answer directly when the model calls no tools", async () => {
    mockCreate.mockResolvedValueOnce(finalResponse("hi there"));
    const { ask } = await import("./agent");

    const events: unknown[] = [];
    await ask("hello", (e) => events.push(e));

    expect(events).toEqual([{ type: "final", text: "hi there" }]);
    expect(runCommand).not.toHaveBeenCalled();
  });

  it("runs run_command on the requested terminal and feeds the result back to the model", async () => {
    mockCreate
      .mockResolvedValueOnce(toolCallResponse("run_command", { command: "ls", terminal: 3 }))
      .mockResolvedValueOnce(finalResponse("done"));
    const { ask } = await import("./agent");

    const events: unknown[] = [];
    await ask("list files in terminal 3", (e) => events.push(e));

    expect(runCommand).toHaveBeenCalledWith(3, "ls");
    expect(events).toEqual([
      { type: "tool", name: "run_command", args: { command: "ls", terminal: 3 } },
      { type: "final", text: "done" },
    ]);
  });

  it("defaults an omitted/invalid terminal id to terminal 1", async () => {
    mockCreate
      .mockResolvedValueOnce(toolCallResponse("read_terminal", { terminal: 99 }))
      .mockResolvedValueOnce(finalResponse("done"));
    const { ask } = await import("./agent");

    await ask("what's on screen?", () => {});

    expect(getRecentOutput).toHaveBeenCalledWith(1);
  });

  it("stops after 8 steps instead of looping forever", async () => {
    mockCreate.mockResolvedValue(toolCallResponse("run_command", { command: "echo x" }));
    const { ask } = await import("./agent");

    const events: unknown[] = [];
    await ask("loop forever", (e) => events.push(e));

    expect(mockCreate).toHaveBeenCalledTimes(8);
    expect(events[events.length - 1]).toEqual({
      type: "final",
      text: "(stopped after too many steps)",
    });
  });
});
