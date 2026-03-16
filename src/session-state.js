import { LoopDetector } from "./loop-detector.js";
import { computeHealthScore } from "./health-calculator.js";
import { lookupFile } from "./semantic-indexer.js";
import {
  AlertType,
  AlertLevel,
  EventType,
  ProgressSubtype,
} from "./constants.js";

const DEFAULT_FEED_HISTORY = 20;
const DEFAULT_HEALTH_WINDOW = 10;

/**
 * State accumulator for the dashboard.
 * Maintains plan, feed ring buffer, health window, alerts, and loop detection.
 */
export class SessionState {
  #plan = null;
  #feed = [];
  #feedMax;
  #healthWindow = [];
  #healthWindowSize;
  #alerts = new Map();
  #loopDetector;
  #thresholds;
  #semanticMatchRate = null;
  #currentModule = null;
  #semanticIndex = null;
  #eventTotal = 0;
  #eventErrors = 0;

  /**
   * @param {object} [options]
   * @param {number} [options.feedHistory=20] Max feed entries.
   * @param {number} [options.healthWindowSize=10] Max health cycles.
   * @param {number} [options.loopDetectionWrites=3] Write threshold for loop detection.
   * @param {number} [options.driftConfidenceMin=0.5] Min confidence before drift alert.
   */
  constructor(options = {}) {
    this.#feedMax = options.feedHistory ?? DEFAULT_FEED_HISTORY;
    this.#healthWindowSize = options.healthWindowSize ?? DEFAULT_HEALTH_WINDOW;
    this.#loopDetector = new LoopDetector(options.loopDetectionWrites ?? 3);
    this.#thresholds = {
      driftConfidenceMin: options.driftConfidenceMin ?? 0.5,
    };
    this.#semanticIndex = options.semanticIndex ?? null;
  }

  /**
   * Push a parsed event into the feed and loop detector.
   * Noisy events (hooks, file history, system metadata) are excluded from the feed
   * but still processed for loop detection.
   */
  pushEvent(parsedEvent) {
    if (!SessionState.isNoisy(parsedEvent)) {
      this.#feed.push(parsedEvent);
      if (this.#feed.length > this.#feedMax) {
        this.#feed = this.#feed.slice(-this.#feedMax);
      }

      // Track event error rate for health fallback.
      this.#eventTotal++;
      if (parsedEvent.isError) {
        this.#eventErrors++;
      }
    }

    // Feed loop detector if this is a write or error event.
    if (parsedEvent.filePath) {
      if (parsedEvent.toolName === "Write" || parsedEvent.toolName === "Edit") {
        this.#loopDetector.push({
          filePath: parsedEvent.filePath,
          isWrite: true,
          isError: false,
        });
      }
      if (parsedEvent.isError) {
        this.#loopDetector.push({
          filePath: parsedEvent.filePath,
          isWrite: false,
          isError: true,
        });
      }

      // Detect module from file path using semantic index.
      if (this.#semanticIndex) {
        const match = lookupFile(this.#semanticIndex, parsedEvent.filePath);
        if (match) {
          this.#currentModule = match.featureId;
        }
      }
    }

    // Update loop alerts.
    this.#updateLoopAlerts();
  }

  /**
   * Store narration result.
   */
  pushNarration(result) {
    if (!result) return;
    this.#feed.push({
      eventType: "narration",
      narration: result.narration,
      timestamp: new Date().toISOString(),
    });
    if (this.#feed.length > this.#feedMax) {
      this.#feed = this.#feed.slice(-this.#feedMax);
    }
  }

  /**
   * Process analysis result — updates health window and checks for drift/off-plan alerts.
   */
  pushAnalysis(result) {
    if (!result) return;

    this.#healthWindow.push({
      confidence: result.confidence ?? 0,
      driftFree: !result.drift,
    });
    if (this.#healthWindow.length > this.#healthWindowSize) {
      this.#healthWindow = this.#healthWindow.slice(-this.#healthWindowSize);
    }

    // Drift alert.
    if (result.drift) {
      this.#setAlert(
        AlertType.DRIFT,
        AlertLevel.AMBER,
        result.driftReason ?? "Drift detected",
      );
    } else {
      this.#clearAlert(AlertType.DRIFT);
    }

    // Off-plan alert — only after 3+ consecutive low-confidence analyses.
    // A single low result during replay or plan transitions shouldn't alert.
    const recentLow =
      this.#healthWindow.length >= 3 &&
      this.#healthWindow
        .slice(-3)
        .every((h) => h.confidence < this.#thresholds.driftConfidenceMin);
    if (recentLow) {
      const avg = Math.round(
        (this.#healthWindow.slice(-3).reduce((s, h) => s + h.confidence, 0) /
          3) *
          100,
      );
      this.#setAlert(
        AlertType.OFF_PLAN,
        AlertLevel.AMBER,
        `Low confidence: ${avg}%`,
      );
    } else {
      this.#clearAlert(AlertType.OFF_PLAN);
    }

    // Semantic tracking.
    if (result.semanticMatchRate != null) {
      this.#semanticMatchRate = result.semanticMatchRate;
    }

    // Update current module from semantic_match.
    if (result.semantic_match && result.featureName) {
      this.#currentModule = result.featureName;
    }

    // Undocumented alert: semantic_match is false on a write event.
    if (result.semantic_match === false && result.hasFileWrite) {
      this.#setAlert(
        AlertType.UNDOCUMENTED,
        AlertLevel.AMBER,
        "Editing undocumented file",
      );
    } else {
      this.#clearAlert(AlertType.UNDOCUMENTED);
    }

    // High impact alert.
    if (result.impact_level === "high") {
      this.#setAlert(
        AlertType.HIGH_IMPACT,
        AlertLevel.ORANGE,
        "High-impact module change",
      );
    } else {
      this.#clearAlert(AlertType.HIGH_IMPACT);
    }
  }

  /**
   * Replace the plan. Clears drift/off-plan alerts and health window
   * since old analysis results no longer apply.
   */
  setPlan(plan) {
    this.#plan = plan;
    this.#healthWindow = [];
    this.#clearAlert(AlertType.DRIFT);
    this.#clearAlert(AlertType.OFF_PLAN);
  }

  /**
   * Get the full state snapshot for a new client connection.
   */
  getSnapshot() {
    return {
      plan: this.#plan,
      feed: [...this.#feed],
      alerts: [...this.#alerts.values()],
      healthScore: this.healthScore,
      semanticMatchRate: this.#semanticMatchRate,
      currentModule: this.#currentModule,
    };
  }

  /** Get current health score. Falls back to event error rate when no analysis cycles. */
  get healthScore() {
    const eventErrorRate =
      this.#eventTotal > 0 ? this.#eventErrors / this.#eventTotal : null;
    return computeHealthScore(
      this.#healthWindow,
      this.#healthWindowSize,
      this.#semanticMatchRate,
      eventErrorRate,
    );
  }

  /** Get current semantic match rate. */
  get semanticMatchRate() {
    return this.#semanticMatchRate;
  }

  /** Get current module name. */
  get currentModule() {
    return this.#currentModule;
  }

  /** Get current alerts. */
  get alerts() {
    return [...this.#alerts.values()];
  }

  /**
   * Returns true for events that should be excluded from the feed.
   * Hook progress, file history snapshots, system metadata, and stop hook summaries
   * are noise that clutters the live feed without adding value.
   */
  static isNoisy(event) {
    const { eventType, summary } = event;

    // File history snapshots.
    if (eventType === EventType.FILE_HISTORY) return true;

    // Hook progress events (PreToolUse, PostToolUse, etc.).
    if (eventType === EventType.PROGRESS && summary?.startsWith("hook:")) {
      return true;
    }

    // Agent progress heartbeats (ID-only, no prompt). Keep the first one with the prompt.
    if (eventType === EventType.PROGRESS && summary?.startsWith("agent:")) {
      const content = summary.slice(7).trim();
      // If the content looks like an agent ID (hex string), it's a heartbeat.
      if (/^[a-f0-9]{10,}$/.test(content)) return true;
    }

    // Bash progress heartbeats — keep only if they have meaningful output.
    if (
      eventType === EventType.PROGRESS &&
      summary?.startsWith("bash running")
    ) {
      return true;
    }

    // System metadata events (turn_duration, stop hook summaries).
    if (eventType === EventType.SYSTEM) return true;

    // Tool results with raw IDs — the actual tool output is already shown via the assistant event.
    if (
      eventType === EventType.USER &&
      summary?.startsWith("tool_result for ")
    ) {
      return true;
    }

    return false;
  }

  #setAlert(type, level, message) {
    this.#alerts.set(type, {
      type,
      level,
      message,
      timestamp: new Date().toISOString(),
    });
  }

  #clearAlert(type) {
    this.#alerts.delete(type);
  }

  #updateLoopAlerts() {
    const looping = this.#loopDetector.getLoopingFiles();
    if (looping.length > 0) {
      this.#setAlert(
        AlertType.LOOP,
        AlertLevel.RED,
        `Write loop detected: ${looping.join(", ")}`,
      );
    } else {
      this.#clearAlert(AlertType.LOOP);
    }
  }
}
