import { useMemo, useState } from "react";
import { useWebSocket } from "./hooks/useWebSocket.js";
import { useSessionState } from "./hooks/useSessionState.js";
import { WS_MSG } from "./lib/constants.js";
import PlanProgress from "./components/PlanProgress.jsx";
import LiveFeed from "./components/LiveFeed.jsx";
import AlertBar from "./components/AlertBar.jsx";
import StatusPanel from "./components/StatusPanel.jsx";
import SettingsPanel from "./components/SettingsPanel.jsx";

function getWsUrl() {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws`;
}

export default function App() {
  const { state, handleMessage } = useSessionState();
  const wsUrl = useMemo(getWsUrl, []);
  const { connected, send } = useWebSocket(wsUrl, handleMessage);
  const [settingsOpen, setSettingsOpen] = useState(false);

  function handleSaveConfig(patch) {
    send(WS_MSG.CONFIG_UPDATE, patch);
  }

  function handleSwitchSession(path) {
    send(WS_MSG.SESSION_SWITCH, { path });
  }

  function handleRefreshSessions() {
    // Re-request sessions by reconnecting — or send a custom message.
    // For now, sessions refresh on connect and after switch.
  }

  return (
    <div className="h-screen flex flex-col relative font-sans">
      {/* Disconnect overlay */}
      {!connected && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-gray-950/80 backdrop-blur-sm">
          <div className="text-center">
            <div className="text-2xl mb-2">Reconnecting...</div>
            <div className="text-sm text-gray-400">
              Connection to CCSM server lost
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="flex items-center justify-between px-4 py-2 border-b border-gray-800 bg-gray-900/50">
        <div className="flex items-center gap-3">
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              connected
                ? "bg-green-400 status-dot-glow text-green-400"
                : "bg-red-400 status-dot-glow text-red-400"
            }`}
          />
          <h1 className="text-sm font-bold tracking-wider text-gray-200">
            CCSM
          </h1>
          <span className="text-xs text-gray-500">
            Continuous Code Sync Monitor
          </span>
        </div>
        <div className="flex items-center gap-3">
          {state.currentModule && (
            <span className="text-xs px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 font-mono">
              {state.currentModule}
            </span>
          )}
          <button
            onClick={() => setSettingsOpen(true)}
            className="text-gray-400 hover:text-gray-200 transition-colors"
            aria-label="Open settings"
            title="Settings"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 20 20"
              fill="currentColor"
              className="w-4 h-4"
            >
              <path
                fillRule="evenodd"
                d="M7.84 1.804A1 1 0 018.82 1h2.36a1 1 0 01.98.804l.331 1.652a6.993 6.993 0 011.929 1.115l1.598-.54a1 1 0 011.186.447l1.18 2.044a1 1 0 01-.205 1.251l-1.267 1.113a7.047 7.047 0 010 2.228l1.267 1.113a1 1 0 01.206 1.25l-1.18 2.045a1 1 0 01-1.187.447l-1.598-.54a6.993 6.993 0 01-1.929 1.115l-.33 1.652a1 1 0 01-.98.804H8.82a1 1 0 01-.98-.804l-.331-1.652a6.993 6.993 0 01-1.929-1.115l-1.598.54a1 1 0 01-1.186-.447l-1.18-2.044a1 1 0 01.205-1.251l1.267-1.114a7.05 7.05 0 010-2.227L1.821 7.773a1 1 0 01-.206-1.25l1.18-2.045a1 1 0 011.187-.447l1.598.54A6.993 6.993 0 017.51 3.456l.33-1.652zM10 13a3 3 0 100-6 3 3 0 000 6z"
                clipRule="evenodd"
              />
            </svg>
          </button>
        </div>
      </header>

      {/* Plan progress — horizontal pills */}
      <PlanProgress plan={state.plan} />

      {/* Main split: Feed (62%) + Status (38%) */}
      <div className="flex-1 flex min-h-0">
        <main className="basis-[62%] overflow-hidden border-r border-gray-800">
          <LiveFeed feed={state.feed} />
        </main>
        <aside className="basis-[38%] overflow-hidden">
          <StatusPanel
            healthScore={state.healthScore}
            currentModule={state.currentModule}
            alerts={state.alerts}
            semanticMatchRate={state.semanticMatchRate}
            latestNarration={state.latestNarration}
            feed={state.feed}
          />
        </aside>
      </div>

      {/* Alert bar */}
      <AlertBar alerts={state.alerts} />

      {/* Settings panel */}
      {settingsOpen && (
        <SettingsPanel
          config={state.config}
          sessions={state.sessions}
          onSaveConfig={handleSaveConfig}
          onSwitchSession={handleSwitchSession}
          onRefreshSessions={handleRefreshSessions}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
