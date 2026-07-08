import { invoke } from "@tauri-apps/api/core";

const MAX_CHARS = 16000;

type TermState = {
  buffer: string;
  decoder: TextDecoder;
  capture: string | null;
  lastOutputAt: number;
};

const terms = new Map<number, TermState>();

function state(id: number): TermState {
  let s = terms.get(id);
  if (!s) {
    s = { buffer: "", decoder: new TextDecoder(), capture: null, lastOutputAt: 0 };
    terms.set(id, s);
  }
  return s;
}

// Control characters are the point here — matching raw ANSI escape sequences.
/* eslint-disable no-control-regex */
function stripAnsi(s: string): string {
  return s
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "") // CSI (colors, cursor moves)
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "") // OSC (titles, links)
    .replace(/\x1b[@-Z\\-_]/g, "") // other single-char escapes
    .replace(/\r/g, "");
}
/* eslint-enable no-control-regex */

export function recordOutput(id: number, chunk: Uint8Array): void {
  const s = state(id);
  const text = stripAnsi(s.decoder.decode(chunk, { stream: true }));
  s.buffer += text;
  if (s.buffer.length > MAX_CHARS) s.buffer = s.buffer.slice(-MAX_CHARS);

  if (s.capture !== null) {
    s.capture += text;
    s.lastOutputAt = Date.now();
  }
}

export function getRecentOutput(id: number, lines = 40): string {
  return state(id).buffer.split("\n").slice(-lines).join("\n").trim();
}

export function runCommand(id: number, command: string): Promise<string> {
  const s = state(id);
  s.capture = "";
  s.lastOutputAt = Date.now();
  void invoke("pty_write", { id, data: `${command}\n` });

  return new Promise((resolve) => {
    const QUIET_MS = 250; // output considered finished after this much silence
    const MAX_MS = 15000; // safety cap for long-running commands

    const startedAt = Date.now();
    const tick = () => {
      const idle = Date.now() - s.lastOutputAt;
      if (idle >= QUIET_MS || Date.now() - startedAt >= MAX_MS) {
        const out = s.capture ?? "";
        s.capture = null;
        resolve(out.trim() || "(no output)");
      } else {
        setTimeout(tick, 60);
      }
    };
    setTimeout(tick, QUIET_MS);
  });
}
