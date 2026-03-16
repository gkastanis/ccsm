import chalk from "chalk";
import {
  EventType,
  ProgressSubtype,
  ColorMap,
  FilterMode,
  PlanStatus,
} from "./constants.js";
import { summarize } from "./events.js";

const PLAN_ICONS = Object.freeze({
  [PlanStatus.COMPLETED]: "\u2705",
  [PlanStatus.CURRENT]: "\u23F3",
  [PlanStatus.PENDING]: "\u2B1C",
  [PlanStatus.SKIPPED]: "\u26A0\uFE0F",
});

/**
 * Format a timestamp string into HH:MM:SS.
 */
function formatTime(ts) {
  if (!ts) return "??:??:??";
  try {
    const d = new Date(ts);
    return d.toLocaleTimeString("en-GB", { hour12: false });
  } catch {
    return "??:??:??";
  }
}

/**
 * Resolve the chalk color function for an event.
 */
function colorFor(event) {
  // Tool use gets special color.
  if (event.type === EventType.ASSISTANT) {
    const content = event.content;
    if (Array.isArray(content) && content.some((b) => b.type === "tool_use")) {
      return chalk[ColorMap.tool_use] ?? chalk.yellow;
    }
  }

  // Progress subtypes.
  if (event.type === EventType.PROGRESS && event.progressType) {
    const c = ColorMap[event.progressType];
    if (c) return chalk[c] ?? chalk.white;
  }

  const c = ColorMap[event.type];
  return c ? (chalk[c] ?? chalk.white) : chalk.white;
}

/**
 * Derive the display label for an event.
 */
function labelFor(event) {
  if (event.type === EventType.PROGRESS) {
    if (event.progressType === ProgressSubtype.HOOK) return "hook";
    if (event.progressType === ProgressSubtype.AGENT) return "agent";
    if (event.progressType === ProgressSubtype.BASH) return "bash";
    return "progress";
  }
  if (event.type === EventType.UNKNOWN) return "unknown";
  return event.type;
}

/**
 * Check if an event should be displayed under the given filter mode.
 */
function shouldDisplay(event, mode) {
  if (mode === FilterMode.VERBOSE) return true;

  if (mode === FilterMode.QUIET) {
    // Only user text and assistant text (not tool_use only).
    if (event.type === EventType.USER) {
      const content = event.content;
      if (typeof content === "string") return true;
      if (Array.isArray(content)) return content.some((b) => b.type === "text");
      return false;
    }
    if (event.type === EventType.ASSISTANT) {
      return (
        Array.isArray(event.content) &&
        event.content.some((b) => b.type === "text")
      );
    }
    return false;
  }

  // Default mode: skip hooks, file-history, and last-prompt.
  if (event.type === EventType.FILE_HISTORY) return false;
  if (event.type === EventType.LAST_PROMPT) return false;
  if (
    event.type === EventType.PROGRESS &&
    event.progressType === ProgressSubtype.HOOK
  ) {
    return false;
  }

  return true;
}

/**
 * Format an event into an ANSI-colored terminal string.
 * Returns null if the event should be filtered out.
 */
export function format(event, mode = FilterMode.DEFAULT) {
  if (!event) return null;
  if (!shouldDisplay(event, mode)) return null;

  const time = formatTime(event.timestamp);
  const label = labelFor(event).padEnd(10);
  const summary = summarize(event);
  const colorFn = colorFor(event);

  return `${chalk.dim(time)} ${colorFn(`[${label.trim()}]`.padEnd(12))} ${colorFn(summary)}`;
}

/**
 * Format a plan for terminal display.
 * Each step shows a status icon + step text.
 */
export function formatPlan(plan) {
  if (!plan?.steps?.length) return null;

  const lines = [chalk.bold.cyan("Plan:")];
  for (const step of plan.steps) {
    const icon = PLAN_ICONS[step.status] ?? PLAN_ICONS[PlanStatus.PENDING];
    const text =
      step.status === PlanStatus.CURRENT
        ? chalk.bold(step.text)
        : step.status === PlanStatus.COMPLETED
          ? chalk.dim(step.text)
          : step.text;
    lines.push(`  ${icon} ${step.id}. ${text}`);
  }
  return lines.join("\n");
}

/**
 * Format a narration result for terminal display.
 */
export function formatNarration(result) {
  if (!result?.narration) return null;

  const prefix = chalk.magenta("[narrate]");
  return `${prefix} ${result.narration}`;
}

/**
 * Format an analysis result for terminal display.
 */
export function formatAnalysis(result) {
  if (!result) return null;

  const prefix = chalk.blue("[analysis]");
  const confidence =
    result.confidence != null
      ? chalk.dim(` (${Math.round(result.confidence * 100)}%)`)
      : "";
  const step = result.planStepId != null ? ` step #${result.planStepId}` : "";
  const drift = result.drift
    ? chalk.yellow(` [drift: ${result.driftReason ?? "detected"}]`)
    : "";

  return `${prefix}${step}${confidence}${drift}`;
}
