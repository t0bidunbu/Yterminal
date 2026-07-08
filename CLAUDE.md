# CLAUDE.md — Yterminal

Lokale macOS-App (Tauri v2 + React), kein Server-Deployment. Die Server-Ops-Regeln aus
der globalen `~/.claude/CLAUDE.md` (nginx `conf.d`, duale Zertifikate, Docker pro App)
**gelten hier nicht** — es gibt keinen nginx, kein Docker, keinen Server. Ebenso gelten
die Sdroid-Netcode-Regeln nicht (kein Multiplayer, kein Server-State).

## Was es ist

Glassmorphism-Terminal mit vier Panes: drei echte Shells (PTY via `portable-pty`) und
ein AI-Assistent, der per Tool-Calling Befehle in den Shells ausführen und ihre Ausgabe
lesen kann. Fork von [crynta/yt-video-terminal](https://github.com/crynta/yt-video-terminal)
(MIT).

- Repo: `~/Yterminal`, GitHub `t0bidunbu/Yterminal`, Branch `main`.
- Backend: Rust, Tauri v2 (`src-tauri/`), `portable-pty` für PTY-Sessions.
- Frontend: React 19, TypeScript (strict), Vite 7, Tailwind v4, xterm.js.
- Paketmanager: **pnpm** (nicht npm) — `pnpm-workspace.yaml` vorhanden, `packageManager` in `package.json` gepinnt.
- AI-Anbindung: OpenCode Zen (OpenAI-kompatibel) über `openai`-SDK, Requests laufen durch
  Tauris Rust-HTTP-Client (`@tauri-apps/plugin-http`), weil der Endpoint kein CORS sendet.

## Struktur

```
src-tauri/src/
  pty.rs     PTY-Sessions: spawn (Login-Shell, Locale/Env-Hygiene), read-Thread, write, resize
  lib.rs     Tauri-Commands (pty_spawn/pty_write/pty_resize), ein PTY pro Pane-Slot
src/
  components/
    Terminal.tsx   xterm.js-Pane, an sein PTY angebunden; ruft recordOutput() pro Chunk
    AiPanel.tsx    Chat-UI für den Assistenten
    PaneFrame.tsx  Pane-Chrome: Header, Settings-Popover, Glas-Hintergrund
  lib/
    agent.ts           Tool-Calling-Loop (max. 8 Schritte), Tools run_command/read_terminal
    terminalBridge.ts  Klartext-Puffer pro Terminal (ANSI-stripped), runCommand-Capture
    settings.ts        Pane-Settings, Default-Werte, localStorage-Persistenz + Migration
```

**Die zwei kritischen Nahtstellen** (dort zuerst testen, wenn sich an dieser Logik etwas
ändert):

1. **PTY-Bridge** (`pty.rs` ↔ `lib.rs` ↔ `terminalBridge.ts`): Rohbytes aus der Shell →
   Klartext-Puffer, den die KI lesen darf. Bug hier = Datenverlust/Fehlinterpretation
   dessen, was im Terminal passiert ist.
2. **AI-Tool-Calling-Loop** (`agent.ts`): Grenze zwischen LLM und echten Shells. Die KI
   erreicht Terminals **nie** direkt, nur über `run_command`/`read_terminal`, Terminal-ID
   wird auf 1/2/3 geklemmt (`termId()`), Loop bricht nach 8 Schritten zwangsweise ab.
   Bug hier = KI führt ungewollt Befehle im falschen Pane aus oder hängt sich in einer
   Endlosschleife auf.

## Quality Gates

ESLint und Vitest waren vor dieser Session **nicht** eingerichtet — beides frisch
bootstrapped:

- `eslint.config.js` — Flat Config, `typescript-eslint` (recommended) +
  `eslint-plugin-react-hooks` + `eslint-plugin-react-refresh`. `pnpm lint` läuft mit
  `--max-warnings=0`.
- `vitest.config.ts` — Node-Environment (kein jsdom, keine Component-Tests bisher, nur
  Logik-/Integrationstests). `pnpm test` = `vitest run`.
- Frontend-Tests: `src/lib/terminalBridge.test.ts`, `src/lib/agent.test.ts` — decken die
  TS-Hälfte der zwei Nahtstellen ab (ANSI-Stripping, Puffer-Cap, Quiet-Window-Resolve,
  Terminal-ID-Clamping, 8-Schritte-Abbruch). Keine echten Personendaten nötig/verwendet —
  Domäne hat keine Personen-Fixtures.
- Rust-Tests: `src-tauri/src/pty.rs` (`#[cfg(test)] mod tests`) — decken die Rust-Hälfte
  der PTY-Nahtstelle ab: Session-Env-Hygiene (`session_env` — Apple-Session-Restore vs.
  frische Panes, `TERM`/`LANG`-Defaults) und die Shell-/Home-Fallbacks. Dafür wurde die
  Entscheidungslogik in reine Funktionen (`session_env`, `shell_or_default`, `home_from`)
  von `spawn()` getrennt — kein echter PTY-Spawn im Test, verhaltensneutral. Lauf:
  `cargo test --manifest-path src-tauri/Cargo.toml`.
- `npx tsc --noEmit` und `pnpm build` (`tsc && vite build`) laufen sauber durch.
- **CI** (`.github/workflows/ci.yml`): zwei Jobs.
  - `frontend` — `lint` (0 Warnings) → `test` → `build`.
  - `rust` — `clippy -D warnings` → `cargo test`, mit Tauri-System-Deps auf dem
    Ubuntu-Runner. Kein `rustfmt`-Gate: das bestehende `lib.rs` ist nicht fmt-formatiert,
    und es umzuformatieren ist Out-of-Scope (neuer Code ist aber fmt-konform gehalten).
  Beide laufen bei jedem Push auf `main` und jedem PR.

**`p95 < 200ms` aus der globalen Datei passt hier nicht 1:1** — es gibt keinen
HTTP-Hot-Path. Die sinngemäße Entsprechung ist die interaktive Latenz
(Tastatureingabe→Terminal-Echo). Diese lässt sich in zwei Schichten zerlegen:

- **PTY-Unterschicht (Rust)** — gemessen per `src-tauri/examples/pty_latency.rs`
  (`cargo run --example pty_latency --release [iterations]`): Byte in den PTY-Master →
  Kernel-Echo über die Shell → zurückgelesen. Lokal auf macOS (1000 Samples):
  **p50 ≈ 0.02 ms, p95 ≈ 0.04 ms, max ≈ 3 ms** — rund 4000× unter dem 200-ms-Budget,
  praktisch vernachlässigbar.
- **Volle Kette (App)** — zusätzlich Tauri-IPC (JS↔Rust) + xterm.js-Rendering. Nur in
  der laufenden GUI-App messbar, **noch nicht gemessen**. Der Bench oben ist ein *Floor*,
  nicht das volle Budget: wenn interaktive Latenz je spürbar wird, liegt die Ursache hier,
  nicht in der PTY-Schicht.

Der Bench ist **bewusst kein CI-Gate** (Timing auf geteilten Runnern ist flaky) — er wird
manuell/lokal ausgeführt.

Befehle:

```bash
pnpm lint          # ESLint, 0 Warnings Pflicht
pnpm test          # Vitest
npx tsc --noEmit   # Typecheck
pnpm build         # tsc && vite build
cargo test --manifest-path src-tauri/Cargo.toml                       # Rust-Tests
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings  # Rust-Lint
cargo run --manifest-path src-tauri/Cargo.toml --example pty_latency --release  # Latenz-Bench
```

## Secrets — Abweichung von der globalen Regel

`VITE_OPENCODE_API_KEY` liegt in `.env.local` (gitignored, korrekt) — **aber** Vite
bäckt `VITE_*`-Variablen zur Build-Zeit ins Bundle ein (dokumentiert in `README.md`).
Der Key steckt also im gebauten `.app`. Das ist für den persönlichen Build tolerierbar,
aber: **gebaute `.app`-Bundles nicht weitergeben/veröffentlichen**, sonst ist der Key
extrahierbar. Key/Modell ändern erfordert einen Rebuild.

## Konventionen (beobachtet, nicht die globalen Chat-App-Regeln)

- Code/Kommentare Englisch (README, Quellcode) — anders als bei `Luplan chat`/`t-talk`
  gibt es hier **keine** Konvention "UI-Texte auf Deutsch"; die App hat kaum UI-Text.
  Vor Feature-Arbeit mit sichtbarem Text kurz erfragen, falls unklar.
  ⚠ ASSUMPTION: bisher keine UI-Strings mit Sprachbezug im Code gefunden.
- `services/`-Schicht-Pattern der Chat-Apps existiert hier nicht — Yterminal ist klein
  genug für direkte Module (`lib/agent.ts`, `lib/terminalBridge.ts`, `lib/settings.ts`).
  Keine Abstraktion nachrüsten, nur weil andere Projekte sie haben.
- Ein Git-Commit bisher ("Initial commit"), keine etablierte Commit-Message-Konvention
  in diesem Repo — Conventional Commits aus der globalen Datei ist eine sinnvolle
  Empfehlung, aber (noch) keine beobachtete Realität hier.
- Neue Dependency = kurze Begründung + vorher fragen (globale Regel #10 gilt
  unverändert, auch hier).
