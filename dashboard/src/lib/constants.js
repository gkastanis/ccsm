/** Icon map for tool names. */
export const ICON_MAP = Object.freeze({
  Read: "\uD83D\uDCC4",
  Write: "\u270F\uFE0F",
  Edit: "\u270F\uFE0F",
  Bash: "\uD83D\uDCBB",
  Glob: "\uD83D\uDD0D",
  Grep: "\uD83D\uDD0D",
  Agent: "\uD83E\uDD16",
  WebFetch: "\uD83C\uDF10",
  WebSearch: "\uD83C\uDF10",
});

/** Status icons for plan steps. */
export const STATUS_ICON = Object.freeze({
  completed: "\u2705",
  current: "\u23F3",
  pending: "\u2B1C",
  skipped: "\u26A0\uFE0F",
});

/** Alert color classes. */
export const ALERT_COLORS = Object.freeze({
  amber: "bg-amber-500/20 text-amber-300 border-amber-500/40",
  orange: "bg-orange-500/20 text-orange-300 border-orange-500/40",
  red: "bg-red-500/20 text-red-300 border-red-500/40",
});

/** WebSocket message types. */
export const WS_MSG = Object.freeze({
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
