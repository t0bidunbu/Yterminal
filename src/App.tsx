import { useEffect, useState } from "react";
import { TerminalView } from "./components/Terminal";
import { AiPanel } from "./components/AiPanel";
import { PaneFrame } from "./components/PaneFrame";
import { loadSettings, saveSettings, type PaneId, type PaneSettings } from "./lib/settings";
import "./App.css";

function App() {
  const [settings, setSettings] = useState(loadSettings);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  const update = (pane: PaneId) => (s: PaneSettings) =>
    setSettings((all) => ({ ...all, [pane]: s }));

  return (
    <div className="app-grid">
      <PaneFrame title="Terminal 1" settings={settings.t1} onChange={update("t1")}>
        <TerminalView id={1} settings={settings.t1} />
      </PaneFrame>
      <PaneFrame title="Terminal 2" settings={settings.t2} onChange={update("t2")}>
        <TerminalView id={2} settings={settings.t2} />
      </PaneFrame>
      <PaneFrame title="Terminal 3" settings={settings.t3} onChange={update("t3")}>
        <TerminalView id={3} settings={settings.t3} />
      </PaneFrame>
      <PaneFrame title="Assistant" settings={settings.ai} onChange={update("ai")}>
        <AiPanel settings={settings.ai} />
      </PaneFrame>
    </div>
  );
}

export default App;
