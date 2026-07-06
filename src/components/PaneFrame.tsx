import { useEffect, useRef, useState, type ReactNode } from "react";
import { FONT_OPTIONS, hexToRgba, type PaneSettings } from "../lib/settings";

export function PaneFrame({
  title,
  settings,
  onChange,
  children,
}: {
  title: string;
  settings: PaneSettings;
  onChange: (s: PaneSettings) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!popoverRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <section
      className="relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-white/10"
      style={{
        background: hexToRgba(settings.bgColor, settings.opacity),
        backdropFilter: settings.opacity < 1 ? "blur(24px) saturate(1.4)" : undefined,
        WebkitBackdropFilter: settings.opacity < 1 ? "blur(24px) saturate(1.4)" : undefined,
      }}
    >
      <header className="flex shrink-0 items-center justify-between border-b border-line/60 px-3 py-1.5">
        <span className="text-[12px] font-medium tracking-wide text-faint">{title}</span>
        <button
          onClick={() => setOpen((v) => !v)}
          aria-label={`${title} settings`}
          className="grid h-6 w-6 place-items-center rounded text-faint transition hover:text-ink"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </button>
      </header>

      {open && (
        <div
          ref={popoverRef}
          className="absolute right-2 top-9 z-10 w-64 space-y-3 rounded-lg border border-line bg-raised p-3 text-[13px] text-ink shadow-xl"
        >
          <label className="block space-y-1">
            <span className="text-faint">Schriftart</span>
            <select
              value={settings.fontFamily}
              onChange={(e) => onChange({ ...settings, fontFamily: e.target.value })}
              className="w-full rounded border border-line bg-base px-2 py-1 outline-none"
            >
              {[...new Set([...FONT_OPTIONS, settings.fontFamily])].map((f) => (
                <option key={f} value={f}>
                  {f.split(",")[0].replace(/"/g, "")}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-faint">Schriftgröße: {settings.fontSize}px</span>
            <input
              type="range"
              min={9}
              max={28}
              value={settings.fontSize}
              onChange={(e) => onChange({ ...settings, fontSize: Number(e.target.value) })}
              className="w-full"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-faint">
              Deckkraft: {Math.round(settings.opacity * 100)}%
              {settings.opacity < 1 ? " (Glas)" : ""}
            </span>
            <input
              type="range"
              min={10}
              max={100}
              value={Math.round(settings.opacity * 100)}
              onChange={(e) => onChange({ ...settings, opacity: Number(e.target.value) / 100 })}
              className="w-full"
            />
          </label>

          <div className="flex gap-3">
            <label className="flex flex-1 items-center justify-between gap-2">
              <span className="text-faint">Schrift</span>
              <input
                type="color"
                value={settings.fontColor}
                onChange={(e) => onChange({ ...settings, fontColor: e.target.value })}
                className="h-7 w-10 cursor-pointer rounded border border-line bg-base"
              />
            </label>
            <label className="flex flex-1 items-center justify-between gap-2">
              <span className="text-faint">Fenster</span>
              <input
                type="color"
                value={settings.bgColor}
                onChange={(e) => onChange({ ...settings, bgColor: e.target.value })}
                className="h-7 w-10 cursor-pointer rounded border border-line bg-base"
              />
            </label>
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1">{children}</div>
    </section>
  );
}
