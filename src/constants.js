/**
 * CCSM shared constants — event types, color map, defaults.
 */

export const EventType = Object.freeze({
  PROGRESS: "progress",
  USER: "user",
  ASSISTANT: "assistant",
  SYSTEM: "system",
  FILE_HISTORY: "file-history-snapshot",
  QUEUE_OP: "queue-operation",
  LAST_PROMPT: "last-prompt",
  UNKNOWN: "unknown",
});

export const ProgressSubtype = Object.freeze({
  HOOK: "hook_progress",
  AGENT: "agent_progress",
  BASH: "bash_progress",
});

/** chalk color names keyed by event type. */
export const ColorMap = Object.freeze({
  [EventType.USER]: "cyan",
  [EventType.ASSISTANT]: "green",
  [EventType.SYSTEM]: "dim",
  [EventType.FILE_HISTORY]: "dim",
  [EventType.LAST_PROMPT]: "dim",
  [EventType.QUEUE_OP]: "blue",
  [EventType.UNKNOWN]: "red",
  // Progress subtypes.
  tool_use: "yellow",
  [ProgressSubtype.HOOK]: "dim",
  [ProgressSubtype.AGENT]: "magenta",
  [ProgressSubtype.BASH]: "gray",
});

/** WebSocket message types. */
export const WsMessageType = Object.freeze({
  STATE: "state",
  EVENT: "event",
  NARRATION: "narration",
  ANALYSIS: "analysis",
  PLAN: "plan",
  ALERT: "alert",
  CONFIG: "config",
  CONFIG_UPDATE: "config_update",
  SESSIONS: "sessions",
  SESSION_SWITCH: "session_switch",
  SESSION_RESET: "session_reset",
});

/** Alert types for dashboard. */
export const AlertType = Object.freeze({
  DRIFT: "drift",
  OFF_PLAN: "off_plan",
  LOOP: "loop",
  UNDOCUMENTED: "undocumented",
  HIGH_IMPACT: "high_impact",
});

/** Alert severity levels. */
export const AlertLevel = Object.freeze({
  AMBER: "amber",
  ORANGE: "orange",
  RED: "red",
});

/** Plan step status enum. */
export const PlanStatus = Object.freeze({
  PENDING: "pending",
  CURRENT: "current",
  COMPLETED: "completed",
  SKIPPED: "skipped",
});

/** Filter mode enum. */
export const FilterMode = Object.freeze({
  DEFAULT: "default",
  VERBOSE: "verbose",
  QUIET: "quiet",
});

/** Default configuration matching PRD v2 ccsm.config.json schema. */
export const DefaultConfig = Object.freeze({
  summarizer: {
    enabled: false,
    batchTimeSec: 30,
    batchEventCount: 10,
    claude_binary: "claude",
    model: "haiku",
    max_call_timeout_seconds: 60,
    context_window_events: 10,
    analysisBatchInterval: 3,
  },
  session: {
    baseDir: "~/.claude/projects",
    excludeSubagents: true,
    maxDiscoverResults: 10,
    semanticDocsPath: "docs/semantic",
    projectRoot: null,
  },
  cli: {
    narrate: false,
    ui: false,
    open: false,
    discover: false,
  },
  thresholds: {
    longRunningToolSec: 30,
    largeOutputLines: 200,
    contextWindowWarnPct: 80,
    driftConfidenceMin: 0.5,
    loopDetectionWrites: 3,
    loopDetectionWindow: 15,
  },
  ui: {
    filterMode: "default",
    timestampFormat: "HH:mm:ss",
    maxSummaryLen: 120,
    port: 7337,
    feedHistory: 20,
  },
});
