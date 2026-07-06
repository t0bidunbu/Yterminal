#!/bin/bash
# Yakreiter AI Terminal — installer.
# Installs missing prerequisites (Rust, Node.js, pnpm), builds yterminal.app,
# sets its display name, re-signs it and optionally copies it to /Applications.
set -euo pipefail

cd "$(dirname "$0")"

bold() { printf '\033[1m%s\033[0m\n' "$*"; }
die()  { printf '\033[31merror: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(uname)" = "Darwin" ] || die "This installer targets macOS."

# --- Xcode command line tools (needed by rustc/clang) -----------------------
if ! xcode-select -p >/dev/null 2>&1; then
  bold "Installing Xcode command line tools (a dialog will open)..."
  xcode-select --install || true
  die "Re-run this script once the command line tools are installed."
fi

# --- Rust --------------------------------------------------------------------
if ! command -v cargo >/dev/null 2>&1 && [ ! -x "$HOME/.cargo/bin/cargo" ]; then
  bold "Installing Rust via rustup..."
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
fi
export PATH="$HOME/.cargo/bin:$PATH"
bold "Rust: $(rustc --version)"

# --- Node.js -----------------------------------------------------------------
if ! command -v node >/dev/null 2>&1; then
  if command -v brew >/dev/null 2>&1; then
    bold "Installing Node.js via Homebrew..."
    brew install node
  else
    die "Node.js is missing and Homebrew is not available. Install Node.js from https://nodejs.org and re-run."
  fi
fi
bold "Node.js: $(node --version)"

# --- pnpm --------------------------------------------------------------------
if ! command -v pnpm >/dev/null 2>&1; then
  bold "Installing pnpm via corepack..."
  corepack enable && corepack prepare pnpm@latest --activate || npm install -g pnpm
fi
bold "pnpm: $(pnpm --version)"

# --- OpenCode Zen API key ----------------------------------------------------
if [ ! -f .env.local ]; then
  cp .env.example .env.local
fi
if ! grep -q '^VITE_OPENCODE_API_KEY=.\+' .env.local; then
  bold "The AI pane needs an OpenCode Zen API key (https://opencode.ai/zen)."
  printf 'Paste your key (or press Enter to skip — the terminals work without it): '
  read -r ZEN_KEY
  if [ -n "$ZEN_KEY" ]; then
    sed -i '' "s|^VITE_OPENCODE_API_KEY=.*|VITE_OPENCODE_API_KEY=$ZEN_KEY|" .env.local
    bold "Key written to .env.local (git-ignored)."
  else
    bold "Skipped. Add it to .env.local later and re-run ./install.sh"
  fi
fi

# --- Build -------------------------------------------------------------------
bold "Installing dependencies..."
pnpm install

bold "Building yterminal.app (first build takes a few minutes)..."
pnpm tauri build

APP="src-tauri/target/release/bundle/macos/yterminal.app"
[ -d "$APP" ] || die "Build finished but $APP was not found."

# Display name + ad-hoc signature (plist edits invalidate the old signature).
/usr/libexec/PlistBuddy -c "Set :CFBundleDisplayName 'Yakreiter AI Terminal'" "$APP/Contents/Info.plist" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Add :CFBundleDisplayName string 'Yakreiter AI Terminal'" "$APP/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleName 'Yakreiter AI Terminal'" "$APP/Contents/Info.plist"
codesign --force --deep -s - "$APP"

bold "Built: $APP"

# --- Install to /Applications (optional) -------------------------------------
printf 'Copy to /Applications? [y/N] '
read -r COPY
if [ "${COPY:-n}" = "y" ] || [ "${COPY:-n}" = "Y" ]; then
  rm -rf /Applications/yterminal.app
  cp -R "$APP" /Applications/yterminal.app
  bold "Installed: /Applications/yterminal.app — starting it now."
  open /Applications/yterminal.app
else
  bold "Done. Start it with: open \"$APP\""
fi
