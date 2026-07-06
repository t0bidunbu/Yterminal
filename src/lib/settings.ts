export type PaneId = "t1" | "t2" | "t3" | "ai";

export type PaneSettings = {
  fontFamily: string;
  fontSize: number;
  fontColor: string;
  bgColor: string;
  /** 0..1 — below 1 the pane becomes tinted glass (backdrop blur). */
  opacity: number;
};

export const FONT_OPTIONS = [
  '"JetBrains Mono", monospace',
  '"SF Mono", monospace',
  "Menlo, monospace",
  "Monaco, monospace",
  '"Courier New", monospace',
  '"Fira Code", monospace',
];

const DEFAULT_PANE: PaneSettings = {
  fontFamily: FONT_OPTIONS[0],
  fontSize: 14,
  fontColor: "#cdd6f4",
  bgColor: "#11111b",
  opacity: 0.55,
};

export const DEFAULT_SETTINGS: Record<PaneId, PaneSettings> = {
  t1: { ...DEFAULT_PANE, fontSize: 17 },
  t2: { ...DEFAULT_PANE, fontSize: 17 },
  t3: { ...DEFAULT_PANE, fontSize: 17 },
  ai: { ...DEFAULT_PANE },
};

export function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

const STORAGE_KEY = "yterminal-pane-settings";

export function loadSettings(): Record<PaneId, PaneSettings> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const stored = JSON.parse(raw) as Partial<Record<PaneId, Partial<PaneSettings>>> & {
      _v?: number;
    };
    const out = {} as Record<PaneId, PaneSettings>;
    (Object.keys(DEFAULT_SETTINGS) as PaneId[]).forEach((k) => {
      out[k] = { ...DEFAULT_SETTINGS[k], ...(stored[k] ?? {}) };
    });
    // One-time migration: the default terminal font size changed from 14 to 17.
    if ((stored._v ?? 1) < 2) {
      (["t1", "t2", "t3"] as PaneId[]).forEach((k) => {
        if (out[k].fontSize === 14) out[k].fontSize = 17;
      });
    }
    return out;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(all: Record<PaneId, PaneSettings>): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...all, _v: 2 }));
}
