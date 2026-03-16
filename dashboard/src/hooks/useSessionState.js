import { useReducer, useCallback } from "react";
import { WS_MSG } from "../lib/constants.js";

const initialState = {
  plan: null,
  feed: [],
  alerts: [],
  healthScore: 0,
  semanticMatchRate: null,
  currentModule: null,
  latestNarration: null,
  config: null,
  sessions: [],
};

const MAX_FEED = 50;

function reducer(state, action) {
  switch (action.type) {
    case WS_MSG.STATE:
      return {
        ...state,
        plan: action.payload.plan ?? state.plan,
        feed: action.payload.feed ?? state.feed,
        alerts: action.payload.alerts ?? state.alerts,
        healthScore: action.payload.healthScore ?? state.healthScore,
        semanticMatchRate:
          action.payload.semanticMatchRate ?? state.semanticMatchRate,
        currentModule: action.payload.currentModule ?? state.currentModule,
      };

    case WS_MSG.EVENT:
      return {
        ...state,
        feed: consolidateFeedEntry(state.feed, action.payload).slice(-MAX_FEED),
      };

    case WS_MSG.NARRATION:
      return {
        ...state,
        latestNarration: action.payload.narration ?? null,
        feed: [
          ...state.feed,
          {
            ...action.payload,
            eventType: "narration",
            timestamp: new Date().toISOString(),
          },
        ].slice(-MAX_FEED),
      };

    case WS_MSG.ANALYSIS:
      return {
        ...state,
        healthScore: action.payload.healthScore ?? state.healthScore,
        semanticMatchRate:
          action.payload.semanticMatchRate ?? state.semanticMatchRate,
        currentModule: action.payload.currentModule ?? state.currentModule,
      };

    case WS_MSG.PLAN:
      return {
        ...state,
        plan: action.payload,
      };

    case WS_MSG.ALERT:
      return {
        ...state,
        alerts: action.payload.alerts ?? action.payload,
      };

    case WS_MSG.CONFIG:
      return {
        ...state,
        config: action.payload,
      };

    case WS_MSG.SESSIONS:
      return {
        ...state,
        sessions: action.payload,
      };

    case WS_MSG.SESSION_RESET:
      return {
        ...state,
        plan: null,
        feed: [
          {
            eventType: "session_start",
            summary: "New session started",
            timestamp: new Date().toISOString(),
          },
        ],
        alerts: [],
        healthScore: 0,
        semanticMatchRate: null,
        currentModule: null,
        latestNarration: null,
        // Preserve config and sessions.
      };

    default:
      return state;
  }
}

/**
 * Consolidate a new feed entry into the existing feed.
 * - Bash progress heartbeats: replace the previous heartbeat for the same command.
 * - Duplicate Bash tool_use invocations: replace the last one with the same command.
 * - Everything else: append normally.
 */
function consolidateFeedEntry(feed, entry) {
  // Bash progress heartbeats — replace last matching bash progress.
  if (entry.eventType === "progress" && entry.summary?.startsWith("bash:")) {
    const lastIdx = findLastIndex(
      feed,
      (e) => e.eventType === "progress" && e.summary?.startsWith("bash:"),
    );
    if (lastIdx !== -1) {
      const updated = [...feed];
      updated[lastIdx] = entry;
      return updated;
    }
  }

  // Duplicate Bash tool_use — same command, replace previous.
  if (entry.eventType === "assistant" && entry.toolName === "Bash") {
    const lastIdx = findLastIndex(
      feed,
      (e) =>
        e.eventType === "assistant" &&
        e.toolName === "Bash" &&
        e.summary === entry.summary,
    );
    if (lastIdx !== -1) {
      const updated = [...feed];
      updated[lastIdx] = entry;
      return updated;
    }
  }

  return [...feed, entry];
}

function findLastIndex(arr, predicate) {
  for (let i = arr.length - 1; i >= 0; i--) {
    if (predicate(arr[i])) return i;
  }
  return -1;
}

/**
 * Manages dashboard session state from WebSocket messages.
 */
export function useSessionState() {
  const [state, dispatch] = useReducer(reducer, initialState);

  const handleMessage = useCallback((msg) => {
    if (msg && msg.type) {
      dispatch({ type: msg.type, payload: msg.payload ?? msg });
    }
  }, []);

  return { state, handleMessage };
}
