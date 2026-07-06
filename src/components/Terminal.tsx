import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { Channel, invoke } from "@tauri-apps/api/core";
import "@xterm/xterm/css/xterm.css";
import { recordOutput } from "../lib/terminalBridge";
import type { PaneSettings } from "../lib/settings";

export function TerminalView({ id, settings }: { id: number; settings: PaneSettings }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);

  useEffect(() => {
    const term = new Terminal({
      fontFamily: settings.fontFamily,
      fontSize: settings.fontSize,
      cursorBlink: true,
      // The pane behind supplies the (glass) background; xterm stays clear.
      allowTransparency: true,
      theme: {
        background: "#00000000",
        foreground: settings.fontColor,
        cursor: "#f5e0dc",
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(containerRef.current!);
    fit.fit();
    termRef.current = term;
    fitRef.current = fit;

    const output = new Channel<ArrayBuffer>();
    output.onmessage = (chunk) => {
      const bytes = new Uint8Array(chunk);
      term.write(bytes);
      recordOutput(id, bytes); // keep a plain-text copy the AI can read
    };

    invoke("pty_spawn", {
      id,
      cols: term.cols,
      rows: term.rows,
      onOutput: output,
    }).catch((e) =>
      term.write(`\r\n\x1b[31mfailed to start shell: ${e}\x1b[0m\r\n`),
    );

    const dataSub = term.onData((data) => void invoke("pty_write", { id, data }));

    const observer = new ResizeObserver(() => {
      fit.fit();
      void invoke("pty_resize", { id, cols: term.cols, rows: term.rows });
    });
    observer.observe(containerRef.current!);

    return () => {
      observer.disconnect();
      dataSub.dispose();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
    // The terminal is created once; settings changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    term.options.fontFamily = settings.fontFamily;
    term.options.fontSize = settings.fontSize;
    term.options.theme = {
      background: "#00000000",
      foreground: settings.fontColor,
      cursor: "#f5e0dc",
    };
    fitRef.current?.fit();
    void invoke("pty_resize", { id, cols: term.cols, rows: term.rows });
  }, [id, settings]);

  return <div ref={containerRef} className="terminal" />;
}
