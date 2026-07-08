import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
}));

import { invoke } from "@tauri-apps/api/core";
import { getRecentOutput, recordOutput, runCommand } from "./terminalBridge";

const enc = (s: string) => new TextEncoder().encode(s);

// This is the seam between the PTY output stream (Rust -> Channel -> recordOutput)
// and what the AI tool-calling loop is allowed to see/do (getRecentOutput, runCommand).
describe("terminalBridge", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(invoke).mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("strips ANSI escape sequences before exposing output to the AI", () => {
    const id = 100;
    recordOutput(id, enc("\x1b[31mhello\x1b[0m world\r\n"));
    expect(getRecentOutput(id)).toBe("hello world");
  });

  it("keeps per-terminal state isolated", () => {
    recordOutput(1, enc("one"));
    recordOutput(2, enc("two"));
    expect(getRecentOutput(1)).toBe("one");
    expect(getRecentOutput(2)).toBe("two");
  });

  it("caps the retained buffer so a runaway command can't grow it unbounded", () => {
    const id = 101;
    recordOutput(id, enc("a".repeat(20000)));
    recordOutput(id, enc("TAIL"));
    const out = getRecentOutput(id, 1);
    expect(out.length).toBeLessThanOrEqual(16000);
    expect(out.endsWith("TAIL")).toBe(true);
  });

  it("writes the command to the pty and resolves once output goes quiet", async () => {
    const id = 200;
    const promise = runCommand(id, "echo hi");
    expect(invoke).toHaveBeenCalledWith("pty_write", { id, data: "echo hi\n" });

    await vi.advanceTimersByTimeAsync(50);
    recordOutput(id, enc("hi\n"));
    await vi.advanceTimersByTimeAsync(300); // past the 250ms quiet window

    expect(await promise).toBe("hi");
  });

  it('resolves "(no output)" once the safety cap elapses without any output', async () => {
    const id = 201;
    const promise = runCommand(id, "sleep 100");
    await vi.advanceTimersByTimeAsync(15100); // past the 15s safety cap

    expect(await promise).toBe("(no output)");
  });
});
