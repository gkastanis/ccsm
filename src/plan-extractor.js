import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PlanStatus } from "./constants.js";

/** Markers that indicate a plan-like user message. */
const PLAN_MARKERS = [
  "implement the following plan",
  "implement this plan",
  "this session is being continued from a previous conversation",
];

const PLAN_PROMPT = [
  "You are reading the first user message from a Claude Code session.",
  "Extract the user's task into numbered implementation steps.",
  'Return ONLY a JSON array of objects with "id" (number) and "text" (string) fields.',
  'Example: [{"id":1,"text":"Create database schema"},{"id":2,"text":"Add API endpoints"}]',
  "If the text is not a task description or is too vague, return an empty array: []",
  "Do NOT include meta-instructions, system prompts, or XML tags as steps — only the actual task.",
].join(" ");

const PLAN_PROMPT_FINGERPRINT = "Return ONLY a JSON array of objects";

/**
 * Generate a deterministic cache key from a session path.
 */
export function planCacheKey(sessionPath) {
  return createHash("sha256").update(sessionPath).digest("hex").slice(0, 16);
}

/**
 * Load a cached plan from /tmp.
 * Returns null if cache miss, invalid, or textFingerprint mismatch.
 */
export function loadCachedPlan(sessionPath, textFingerprint = null) {
  const cachePath = join(
    tmpdir(),
    `ccsm-plan-${planCacheKey(sessionPath)}.json`,
  );
  try {
    const raw = readFileSync(cachePath, "utf-8");
    const parsed = JSON.parse(raw);
    if (!parsed?.steps || !Array.isArray(parsed.steps)) return null;
    // Invalidate cache if the source text has changed or cache has no fingerprint.
    if (textFingerprint && parsed._textFingerprint !== textFingerprint) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Save a plan to the /tmp cache, including a fingerprint of the source text.
 */
export function savePlanCache(sessionPath, plan, textFingerprint = null) {
  const cachePath = join(
    tmpdir(),
    `ccsm-plan-${planCacheKey(sessionPath)}.json`,
  );
  try {
    mkdirSync(tmpdir(), { recursive: true });
    const data = textFingerprint
      ? { ...plan, _textFingerprint: textFingerprint }
      : plan;
    writeFileSync(cachePath, JSON.stringify(data), "utf-8");
  } catch {
    // Cache write failure is non-fatal.
  }
}

/**
 * Parse the claude --print response into plan steps.
 */
export function parsePlanResponse(stdout) {
  const trimmed = stdout.trim();

  // Try direct JSON parse.
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) return normalizeSteps(parsed);
  } catch {
    // Fall through to fenced extraction.
  }

  // Extract from fenced code block.
  const fenceMatch = trimmed.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
  if (fenceMatch) {
    try {
      const parsed = JSON.parse(fenceMatch[1].trim());
      if (Array.isArray(parsed)) return normalizeSteps(parsed);
    } catch {
      // Fall through.
    }
  }

  return null;
}

/**
 * Normalize raw step objects into plan step format.
 */
function normalizeSteps(rawSteps) {
  const steps = rawSteps
    .filter((s) => s && typeof s.text === "string")
    .map((s, i) => ({
      id: typeof s.id === "number" ? s.id : i + 1,
      text: s.text,
      status: PlanStatus.PENDING,
    }));

  return steps.length > 0 ? steps : null;
}

/**
 * Extract a plan from user text by calling `claude --print`.
 * Blocks the main thread — acceptable for one-time startup.
 *
 * NOTE: If Phase 3 adds plan re-extraction, convert to async spawn.
 */
export function extractPlan(userText, config = {}) {
  // Guard: reject if userText already contains a plan extraction prompt (avoids recursive nesting).
  if (userText.includes(PLAN_PROMPT_FINGERPRINT)) {
    return null;
  }

  const binary = config.claude_binary ?? "claude";
  const model = config.model ?? "haiku";
  // Plan extraction is one-time at startup — use 5x the normal timeout.
  const baseTimeout = config.max_call_timeout_seconds ?? 30;
  const timeout = baseTimeout * 5 * 1000;

  // Strip system reminder XML tags and truncate to avoid sending huge prompts.
  const cleaned = userText
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "")
    .trim();
  const truncated = cleaned.length > 2000 ? cleaned.slice(0, 2000) : cleaned;

  const prompt = `${PLAN_PROMPT}\n\nTask:\n${truncated}`;

  try {
    // Strip Claude Code env vars to allow nested claude invocations.
    const env = { ...process.env };
    delete env.CLAUDECODE;
    delete env.CLAUDE_CODE_ENTRYPOINT;

    const args = [
      "--model",
      model,
      "--print",
      "--no-session-persistence",
      "--dangerously-skip-permissions",
      "-p",
      prompt,
    ];
    const stdout = execFileSync(binary, args, {
      encoding: "utf-8",
      timeout,
      env,
      cwd: "/tmp", // Avoid loading project CLAUDE.md — speeds up startup significantly.
      stdio: ["ignore", "pipe", "pipe"],
    });

    const steps = parsePlanResponse(stdout);
    if (!steps) return null;

    return {
      steps,
      extractedAt: new Date().toISOString(),
      source: "claude-print",
    };
  } catch {
    return null;
  }
}

/**
 * Generate a short fingerprint for plan source text.
 */
export function textFingerprint(text) {
  return createHash("sha256").update(text).digest("hex").slice(0, 12);
}

/**
 * Pre-scan a session JSONL file for the last user message that looks like a new plan.
 * Uses fast string matching to avoid parsing every line as JSON.
 * Returns the extracted user text or null if no plan-like message is found.
 */
export function scanForLatestPlanText(sessionPath) {
  let content;
  try {
    content = readFileSync(sessionPath, "utf-8");
  } catch {
    return null;
  }

  let lastPlanText = null;
  let lastExitPlanText = null;

  for (const line of content.split("\n")) {
    if (!line) continue;
    const lower = line.toLowerCase();

    // Check for ExitPlanMode tool calls (accepted plans from plan mode).
    if (lower.includes("exitplanmode")) {
      try {
        const event = JSON.parse(line);
        if (event.type === "assistant") {
          const blocks = event.message?.content;
          if (Array.isArray(blocks)) {
            const exit = blocks.find(
              (b) => b.type === "tool_use" && b.name === "ExitPlanMode",
            );
            if (exit?.input?.plan) {
              lastExitPlanText = exit.input.plan;
            }
          }
        }
      } catch {
        // Skip unparseable lines.
      }
      continue;
    }

    // Check for plan markers in user messages.
    const hasMarker = PLAN_MARKERS.some((m) => lower.includes(m));
    if (!hasMarker) continue;

    try {
      const event = JSON.parse(line);
      if (event.type !== "user") continue;
      const msg = event.message;
      if (!msg) continue;
      const c = msg.content;
      const text =
        typeof c === "string"
          ? c
          : Array.isArray(c)
            ? (c.find((b) => b.type === "text")?.text ?? null)
            : null;
      if (
        text &&
        PLAN_MARKERS.some((m) => text.slice(0, 500).toLowerCase().includes(m))
      ) {
        lastPlanText = text;
      }
    } catch {
      // Skip unparseable lines.
    }
  }

  // ExitPlanMode is the most authoritative plan source (user explicitly accepted it).
  return lastExitPlanText || lastPlanText;
}
