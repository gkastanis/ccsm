import { useState, useEffect } from "react";

const RESTART_KEYS = new Set(["ui.port"]);

const SECTION_ORDER = ["cli", "summarizer", "session", "thresholds", "ui"];

/**
 * Slide-out settings panel with Config and Sessions tabs.
 */
export default function SettingsPanel({
  config,
  sessions,
  onSaveConfig,
  onSwitchSession,
  onRefreshSessions,
  onClose,
}) {
  const [activeTab, setActiveTab] = useState("config");
  const [formState, setFormState] = useState({});
  const [dirty, setDirty] = useState(false);
  const [restartNeeded, setRestartNeeded] = useState(false);

  // Sync form state when config changes from server.
  useEffect(() => {
    if (config) {
      setFormState(structuredClone(config));
      setDirty(false);
      setRestartNeeded(false);
    }
  }, [config]);

  function handleChange(section, key, value) {
    setFormState((prev) => ({
      ...prev,
      [section]: {
        ...prev[section],
        [key]: value,
      },
    }));
    setDirty(true);
    if (RESTART_KEYS.has(`${section}.${key}`)) {
      setRestartNeeded(true);
    }
  }

  function handleSave() {
    if (!config) return;
    // Compute diff: only send changed sections/keys.
    const patch = {};
    for (const section of SECTION_ORDER) {
      if (!formState[section]) continue;
      for (const [key, value] of Object.entries(formState[section])) {
        if (config[section] && config[section][key] !== value) {
          if (!patch[section]) patch[section] = {};
          patch[section][key] = value;
        }
      }
    }
    if (Object.keys(patch).length > 0) {
      onSaveConfig(patch);
      setDirty(false);
    }
  }

  function handleReset() {
    if (config) {
      setFormState(structuredClone(config));
      setDirty(false);
      setRestartNeeded(false);
    }
  }

  // Group sessions by project.
  const sessionsByProject = new Map();
  for (const s of sessions) {
    const group = sessionsByProject.get(s.projectName) ?? [];
    group.push(s);
    sessionsByProject.set(s.projectName, group);
  }

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 z-40 bg-black/50" onClick={onClose} />

      {/* Panel */}
      <div className="fixed right-0 top-0 bottom-0 z-50 w-[400px] bg-gray-900 border-l border-gray-700 flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-800">
          <h2 className="text-sm font-bold text-gray-200">Settings</h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-200 text-lg leading-none"
            aria-label="Close settings"
          >
            &times;
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-gray-800">
          <button
            className={`flex-1 px-4 py-2 text-xs font-medium ${
              activeTab === "config"
                ? "text-indigo-300 border-b-2 border-indigo-400"
                : "text-gray-400 hover:text-gray-200"
            }`}
            onClick={() => setActiveTab("config")}
          >
            Config
          </button>
          <button
            className={`flex-1 px-4 py-2 text-xs font-medium ${
              activeTab === "sessions"
                ? "text-indigo-300 border-b-2 border-indigo-400"
                : "text-gray-400 hover:text-gray-200"
            }`}
            onClick={() => setActiveTab("sessions")}
          >
            Sessions
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-4 py-3">
          {activeTab === "config" && (
            <ConfigTab formState={formState} onChange={handleChange} />
          )}
          {activeTab === "sessions" && (
            <SessionsTab
              sessionsByProject={sessionsByProject}
              onSwitchSession={onSwitchSession}
              onRefresh={onRefreshSessions}
            />
          )}
        </div>

        {/* Footer (config tab only) */}
        {activeTab === "config" && (
          <div className="border-t border-gray-800 px-4 py-3 space-y-2">
            {restartNeeded && (
              <div className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded px-2 py-1">
                Some changes require a restart to take effect.
              </div>
            )}
            <div className="flex gap-2">
              <button
                onClick={handleSave}
                disabled={!dirty}
                className="flex-1 px-3 py-1.5 text-xs font-medium rounded bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Save
              </button>
              <button
                onClick={handleReset}
                disabled={!dirty}
                className="px-3 py-1.5 text-xs font-medium rounded border border-gray-600 text-gray-300 hover:bg-gray-800 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Reset
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

/** Renders config sections as collapsible fieldsets. */
function ConfigTab({ formState, onChange }) {
  const [collapsed, setCollapsed] = useState({});

  function toggleSection(section) {
    setCollapsed((prev) => ({ ...prev, [section]: !prev[section] }));
  }

  return (
    <div className="space-y-3">
      {SECTION_ORDER.map((section) => {
        const values = formState[section];
        if (!values || typeof values !== "object") return null;
        const isCollapsed = collapsed[section];

        return (
          <fieldset key={section} className="border border-gray-700 rounded">
            <legend
              className="px-2 text-xs font-medium text-gray-300 cursor-pointer select-none"
              onClick={() => toggleSection(section)}
            >
              {isCollapsed ? "\u25B6" : "\u25BC"} {section}
            </legend>
            {!isCollapsed && (
              <div className="px-3 py-2 space-y-2">
                {Object.entries(values).map(([key, value]) => (
                  <ConfigField
                    key={key}
                    section={section}
                    name={key}
                    value={value}
                    onChange={onChange}
                  />
                ))}
              </div>
            )}
          </fieldset>
        );
      })}
    </div>
  );
}

/** Auto-renders the right input type for a config value. */
function ConfigField({ section, name, value, onChange }) {
  if (typeof value === "boolean") {
    return (
      <label className="flex items-center justify-between text-xs text-gray-300">
        <span>{name}</span>
        <input
          type="checkbox"
          checked={value}
          onChange={(e) => onChange(section, name, e.target.checked)}
          className="accent-indigo-500"
        />
      </label>
    );
  }

  if (typeof value === "number") {
    return (
      <label className="flex items-center justify-between text-xs text-gray-300">
        <span>{name}</span>
        <input
          type="number"
          value={value}
          onChange={(e) => onChange(section, name, Number(e.target.value))}
          className="w-20 px-1.5 py-0.5 bg-gray-800 border border-gray-600 rounded text-gray-200 text-right text-xs"
        />
      </label>
    );
  }

  if (value === null) return null;

  return (
    <label className="flex items-center justify-between text-xs text-gray-300">
      <span>{name}</span>
      <input
        type="text"
        value={value ?? ""}
        onChange={(e) => onChange(section, name, e.target.value)}
        className="w-40 px-1.5 py-0.5 bg-gray-800 border border-gray-600 rounded text-gray-200 text-xs"
      />
    </label>
  );
}

/** Sessions tab: grouped by project with active highlight. */
function SessionsTab({ sessionsByProject, onSwitchSession, onRefresh }) {
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button
          onClick={onRefresh}
          className="text-xs text-gray-400 hover:text-gray-200 border border-gray-600 rounded px-2 py-0.5"
        >
          Refresh
        </button>
      </div>

      {sessionsByProject.size === 0 && (
        <div className="text-xs text-gray-500">No sessions discovered.</div>
      )}

      {[...sessionsByProject.entries()].map(([project, group]) => (
        <div key={project}>
          <div className="text-xs font-medium text-gray-300 mb-1">
            {project}
          </div>
          <div className="space-y-1">
            {group.map((s) => (
              <button
                key={s.path ?? s.sessionId}
                onClick={() => !s.active && onSwitchSession(s.path)}
                className={`w-full text-left px-2 py-1.5 rounded text-xs transition-colors ${
                  s.active
                    ? "bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 cursor-default"
                    : "bg-gray-800 text-gray-300 hover:bg-gray-700 border border-transparent"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    {s.title ??
                      (s.sessionId ? s.sessionId.slice(0, 8) : "unknown")}
                  </span>
                  {s.active && (
                    <span className="text-[10px] text-indigo-400 font-medium shrink-0">
                      ACTIVE
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between mt-0.5 text-gray-500">
                  <span>{formatAge(s.lastModified)}</span>
                  <span>{formatSize(s.sizeBytes)}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function formatAge(dateStr) {
  if (!dateStr) return "";
  const seconds = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function formatSize(bytes) {
  if (bytes == null) return "";
  return `${(bytes / 1024).toFixed(0)}KB`;
}
