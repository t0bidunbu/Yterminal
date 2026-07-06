# Yakreiter AI Terminal (yterminal)

A glassmorphism macOS terminal with four tiled panes — three real shells and an AI assistant that can run commands in any of them. Built with Rust, Tauri v2 and React.

Based on the excellent minimal AI terminal by [Crynta](https://github.com/crynta/yt-video-terminal) (MIT).

## Features

- **2×2 tiled layout**: Terminal 1–3 plus an AI assistant pane.
- **Real shells** in pseudo-terminals (`portable-pty`), spawned as login shells with a sane UTF-8 locale — Homebrew/MacPorts PATH and prompt themes just work.
- **AI assistant** powered by [OpenCode Zen](https://opencode.ai/zen): it can run commands in terminal 1, 2 or 3 and read their output (tool calling).
- **Per-pane settings** (gear icon): font, font size, font color, window color and opacity — persisted across restarts.
- **Glassmorphism**: transparent window with native macOS vibrancy blur; each pane is tinted glass whose opacity you control.
- **Session restore**: Terminal 2 classically restores its zsh session (Apple's session mechanism) across app restarts; terminals 1 and 3 always start fresh.

## Prerequisites

- macOS (Apple Silicon or Intel)
- [Rust](https://www.rust-lang.org/tools/install), [Node.js](https://nodejs.org/) and [pnpm](https://pnpm.io/)

Or just run `./install.sh`, which installs whatever is missing and builds the app.

## Quick start

```bash
git clone <your-repo-url>
cd yterminal
./install.sh
```

The script installs missing prerequisites (rustup, Node.js via Homebrew, pnpm), asks for your OpenCode Zen API key, builds `yterminal.app` and offers to copy it to `/Applications`.

## Getting an OpenCode Zen API key

The AI pane talks to [OpenCode Zen](https://opencode.ai/zen), an AI gateway with curated coding models.

1. Sign in at [opencode.ai](https://opencode.ai) and open your workspace.
2. Create an API key under **API keys**.
3. Put it in `.env.local` (created from `.env.example`):

```bash
cp .env.example .env.local
# then edit .env.local:
VITE_OPENCODE_API_KEY=<your key>
VITE_OPENCODE_MODEL=deepseek-v4-flash-free
```

Model notes:

- The `*-free` models (e.g. `deepseek-v4-flash-free`) work **without a payment method**.
- Paid models like `claude-sonnet-5`, `gpt-5.5` or `gemini-3.1-pro` require billing to be set up in your OpenCode workspace.
- Full list: `curl -s https://opencode.ai/zen/v1/models -H "x-api-key: $KEY"`

> **Security note:** the key is baked into the app bundle at build time (`VITE_*` variables are embedded by Vite). This is fine for a personal build, but **do not distribute the built .app** — anyone with the bundle can extract your key. Changing key or model requires a rebuild.

## Manual build

```bash
pnpm install
pnpm tauri dev     # development
pnpm tauri build   # release bundle
```

The release bundle lands in `src-tauri/target/release/bundle/macos/yterminal.app`. `install.sh` additionally sets the display name ("Yakreiter AI Terminal") in the Info.plist and re-signs the bundle ad hoc — see the script if you want to do it by hand.

## Project structure

```
src-tauri/src/
  pty.rs            PTY sessions: spawn (login shell, locale/env hygiene), read, write, resize
  lib.rs            Tauri commands, one PTY per pane, vibrancy setup
src/
  components/
    Terminal.tsx    xterm.js pane wired to its PTY
    AiPanel.tsx     AI chat pane
    PaneFrame.tsx   pane chrome: header, settings popover, glass background
  lib/
    agent.ts        OpenCode Zen tool-calling loop (run_command / read_terminal)
    terminalBridge.ts  per-terminal output buffers + command capture
    settings.ts     per-pane settings, defaults, persistence
```

## License

MIT — original terminal core © 2026 Crynta, modifications © 2026 t0bi. See [LICENSE](./LICENSE).
