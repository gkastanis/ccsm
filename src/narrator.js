import { EventEmitter } from "node:events";
import { Batcher } from "./batcher.js";
import { narrate, analyze } from "./summarizer.js";
import { extractFilePaths } from "./events.js";
import { lookupFile } from "./semantic-indexer.js";
import { PlanStatus } from "./constants.js";
import { SessionState } from "./session-state.js";

const MAX_CONSECUTIVE_FAILURES = 5;
const CATCHING_UP_THRESHOLD = 2;
const DEFAULT_ANALYSIS_INTERVAL = 3;
const COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes

/**
 * Orchestrates plan tracking, event batching, and split summarization.
 *
 * Emits:
 *   'narration'    — { narration: string }
 *   'analysis'     — { planStepId, confidence, drift, driftReason }
 *   'catching-up'  — { pendingBatches }
 *   'plan-updated' — { plan }
 *   'disabled'     — { reason }
 */
export class Narrator extends EventEmitter {
  #batcher;
  #plan;
  #config;
  #inFlight = false;
  #queuedBatch = null;
  #narrationFailures = 0;
  #disabled = false;
  #cooldownTimer = null;
  #cooldownCount = 0;
  #slidingWindow = [];
  #contextWindowSize;
  #batchCounter = 0;
  #analysisInterval;
  #semanticIndex;
  #semanticMatches = 0;
  #semanticTotal = 0;

  constructor(plan, config = {}, semanticIndex = null) {
    super();
    this.#plan = plan ? deepClonePlan(plan) : null;
    this.#config = config;
    this.#semanticIndex = semanticIndex;
    this.#contextWindowSize = config.context_window_events ?? 10;
    this.#analysisInterval =
      config.analysisBatchInterval ?? DEFAULT_ANALYSIS_INTERVAL;

    this.#batcher = new Batcher({
      batchTimeSec: config.batchTimeSec ?? 15,
      batchEventCount: config.batchEventCount ?? 5,
    });

    this.#batcher.on("batch", (batch) => this.#handleBatch(batch));
  }

  /** Feed an event into the narrator pipeline. Skips noisy events. */
  pushEvent(event) {
    if (this.#disabled) return;
    if (SessionState.isNoisy(event)) return;

    this.#slidingWindow.push(event);
    if (this.#slidingWindow.length > this.#contextWindowSize) {
      this.#slidingWindow = this.#slidingWindow.slice(-this.#contextWindowSize);
    }

    this.#batcher.push(event);
  }

  /** Start the batching timer. */
  start() {
    this.#batcher.start();
  }

  /** Stop batching and clean up. */
  stop() {
    this.#batcher.stop();
    if (this.#cooldownTimer) {
      clearTimeout(this.#cooldownTimer);
      this.#cooldownTimer = null;
    }
  }

  /** Get the current plan with statuses. */
  getPlanDisplay() {
    return this.#plan ? deepClonePlan(this.#plan) : null;
  }

  /** Replace the plan entirely (e.g., when user starts a new task mid-session). */
  replacePlan(newPlan) {
    this.#plan = newPlan ? deepClonePlan(newPlan) : null;
    this.#batchCounter = 0;
    // Clear sliding window so old events don't cause false drift/off-plan alerts.
    this.#slidingWindow = [];
    this.emit("plan-updated", {
      plan: this.#plan ? deepClonePlan(this.#plan) : null,
    });
  }

  /** Whether the narrator has been disabled due to failures. */
  get isDisabled() {
    return this.#disabled;
  }

  /** Update plan step by ID. Returns new plan (immutable). */
  updateStepStatus(stepId, newStatus) {
    if (!this.#plan) return null;

    const updated = deepClonePlan(this.#plan);
    const step = updated.steps.find((s) => s.id === stepId);
    if (step) {
      step.status = newStatus;
    }
    this.#plan = updated;
    this.emit("plan-updated", { plan: deepClonePlan(this.#plan) });
    return this.#plan;
  }

  /** Advance plan to a given step. Completes prior, marks target as current. */
  advanceToStep(stepId) {
    if (!this.#plan) return;

    const updated = deepClonePlan(this.#plan);
    let foundTarget = false;

    for (const step of updated.steps) {
      if (step.id === stepId) {
        step.status = PlanStatus.CURRENT;
        foundTarget = true;
      } else if (!foundTarget) {
        if (
          step.status === PlanStatus.PENDING ||
          step.status === PlanStatus.CURRENT
        ) {
          step.status = PlanStatus.COMPLETED;
        }
      }
    }

    this.#plan = updated;
    this.emit("plan-updated", { plan: deepClonePlan(this.#plan) });
  }

  /** Get the current step ID. */
  get currentStepId() {
    if (!this.#plan) return null;
    const current = this.#plan.steps.find(
      (s) => s.status === PlanStatus.CURRENT,
    );
    return current?.id ?? null;
  }

  async #handleBatch(batch) {
    if (this.#disabled) return;

    if (this.#inFlight) {
      this.#queuedBatch = batch;
      const pendingBatches = 1 + (this.#queuedBatch ? 1 : 0);
      if (pendingBatches >= CATCHING_UP_THRESHOLD) {
        this.emit("catching-up", { pendingBatches });
      }
      return;
    }

    await this.#processBatch(batch);
  }

  async #processBatch(batch) {
    this.#inFlight = true;
    this.#batchCounter++;

    try {
      // Always run fast narration.
      const narrationResult = await narrate(batch, this.#config);

      if (narrationResult) {
        this.#narrationFailures = 0;
        this.emit("narration", narrationResult);
      } else {
        this.#narrationFailures++;
        if (this.#narrationFailures >= MAX_CONSECUTIVE_FAILURES) {
          this.#disable(
            "Summarizer disabled — falling back to raw events. Run with --narrate to retry.",
          );
          return;
        }
      }

      // Run analysis if: every Nth batch OR batch contains a file_write event.
      const shouldAnalyze =
        this.#batchCounter % this.#analysisInterval === 0 ||
        this.#batchContainsFileWrite(batch);

      if (shouldAnalyze) {
        const semanticContext = this.#buildSemanticContext(batch);
        const analysisResult = await analyze(
          batch,
          this.#plan,
          this.currentStepId,
          this.#config,
          semanticContext,
        );

        if (analysisResult) {
          // Track semantic match rate.
          if (semanticContext && semanticContext.length > 0) {
            this.#semanticTotal++;
            if (analysisResult.semantic_match) {
              this.#semanticMatches++;
            }
          }

          const semanticMatchRate =
            this.#semanticTotal > 0
              ? this.#semanticMatches / this.#semanticTotal
              : null;

          this.emit("analysis", { ...analysisResult, semanticMatchRate });

          // Advance plan if analysis identified a step.
          if (analysisResult.planStepId != null) {
            this.advanceToStep(analysisResult.planStepId);
          }
        }
        // Analysis failures are non-fatal — plan just doesn't update.
      }
    } catch {
      this.#narrationFailures++;
      if (this.#narrationFailures >= MAX_CONSECUTIVE_FAILURES) {
        this.#disable(
          "Summarizer disabled — falling back to raw events. Run with --narrate to retry.",
        );
      }
    } finally {
      this.#inFlight = false;
    }

    // Process queued batch if any.
    if (this.#queuedBatch && !this.#disabled) {
      const next = this.#queuedBatch;
      this.#queuedBatch = null;
      await this.#processBatch(next);
    }
  }

  /**
   * Check if a batch contains a file_write event (Write or Edit tool_use).
   */
  #batchContainsFileWrite(batch) {
    return batch.events.some((event) => {
      if (event.type !== "assistant") return false;
      const content = event.content;
      if (!Array.isArray(content)) return false;
      return content.some(
        (block) =>
          block.type === "tool_use" &&
          (block.name === "Write" || block.name === "Edit"),
      );
    });
  }

  /**
   * Build semantic context from batch events by extracting file paths and looking them up.
   * Returns at most 5 matches sorted by impact (high first).
   */
  #buildSemanticContext(batch) {
    if (!this.#semanticIndex) return null;

    const paths = new Set();
    for (const event of batch.events) {
      for (const p of extractFilePaths(event)) {
        paths.add(p);
      }
    }

    if (paths.size === 0) return null;

    const matches = [];
    for (const p of paths) {
      const match = lookupFile(this.#semanticIndex, p);
      if (match) matches.push(match);
    }

    if (matches.length === 0) return null;

    const impactOrder = { high: 0, medium: 1, low: 2 };
    return matches
      .sort(
        (a, b) =>
          (impactOrder[a.impactLevel] ?? 2) - (impactOrder[b.impactLevel] ?? 2),
      )
      .slice(0, 5);
  }

  #disable(reason) {
    this.#disabled = true;
    this.#batcher.stop();
    this.#cooldownCount++;
    const cooldownMin = Math.round(COOLDOWN_MS / 60000);
    this.emit("disabled", {
      reason: `${reason} Retrying in ${cooldownMin}m (attempt ${this.#cooldownCount}).`,
    });

    this.#cooldownTimer = setTimeout(() => {
      this.#cooldownTimer = null;
      this.#disabled = false;
      this.#narrationFailures = 0;
      this.#batcher.start();
      this.emit("resumed", { attempt: this.#cooldownCount });
    }, COOLDOWN_MS);
  }
}

/** Deep clone a plan object (immutable updates). */
function deepClonePlan(plan) {
  return {
    ...plan,
    steps: plan.steps.map((s) => ({ ...s })),
  };
}
