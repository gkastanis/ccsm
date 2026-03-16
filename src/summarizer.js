import { spawn } from "node:child_process";
import { summarize } from "./events.js";

/**
 * Build the fast narration prompt (no plan context, lightweight).
 */
export function buildNarrationPrompt(batch) {
  const eventLines = batch.events
    .map((e) => summarize(e) ?? "unknown event")
    .join("\n");

  return [
    "You are a session narrator for Claude Code (an AI coding assistant).",
    "You receive a batch of session events summarized as one-line descriptions.",
    "Each line describes an action Claude took: reading files, editing code, running commands, searching, etc.",
    "",
    "Your job: Write 1-2 concise sentences describing what Claude is currently working on.",
    "Focus on the high-level goal, not individual tool calls.",
    "Use present tense, active voice. Be specific about file names and features when mentioned.",
    "",
    'Return ONLY valid JSON: {"narration":"Your 1-2 sentence summary here."}',
    "",
    "Events:",
    eventLines,
  ].join("\n");
}

/**
 * Build the analytical prompt (includes plan context and optional semantic context).
 */
export function buildAnalysisPrompt(
  batch,
  plan,
  currentStep,
  semanticContext = null,
) {
  const eventLines = batch.events
    .map((e) => summarize(e) ?? "unknown event")
    .join("\n");

  const planContext = plan
    ? `Current plan step: #${currentStep ?? "?"}\nPlan: ${JSON.stringify(plan.steps)}\n\n`
    : "";

  const semanticBlock = semanticContext?.length
    ? `\nSemantic context:\n${semanticContext.map((s) => `- ${s.featureId}: ${s.logicIds.map((l) => l.id).join(",")} (${s.dependentCount} dependents, impact: ${s.impactLevel})`).join("\n")}\n`
    : "";

  return [
    "You are a session analyst for Claude Code (an AI coding assistant).",
    "You receive a batch of session events (one-line summaries of tool calls and actions) plus an implementation plan.",
    "",
    "Your job:",
    "1. Identify which plan step the current work relates to (by step ID).",
    "2. Assess whether Claude has drifted from the plan (e.g., working on something unrelated, yak-shaving, or stuck in a loop).",
    "3. If semantic context is provided, check whether the files being touched are documented features.",
    "",
    "Return ONLY valid JSON with these fields:",
    '{"planStepId":N|null,"confidence":0.0-1.0,"drift":false,"driftReason":null,"semantic_match":true|false,"impact_level":"low"|"medium"|"high"}',
    "",
    "- planStepId: The plan step number the events most relate to, or null if unclear.",
    "- confidence: How confident you are in the step match (0.0-1.0).",
    "- drift: true if events diverge from the plan (wrong files, unrelated work, repetitive failures).",
    "- driftReason: Brief explanation if drift=true, null otherwise.",
    "- semantic_match: true if the touched files correspond to documented features in the semantic context.",
    "- impact_level: 'high' if many dependents, 'medium' if some, 'low' if few/none.",
    "",
    planContext,
    semanticBlock,
    "Events:",
    eventLines,
  ].join("\n");
}

/**
 * Parse a narration response. Expects { narration: string }.
 */
export function parseNarrationResponse(stdout) {
  return parseJsonResponse(stdout, "narration");
}

/**
 * Parse an analysis response. Expects { planStepId, confidence, drift, driftReason }.
 */
export function parseAnalysisResponse(stdout) {
  const parsed = parseJsonResponse(stdout, "confidence");
  if (!parsed) return null;
  // Ensure required fields have defaults.
  return {
    planStepId: parsed.planStepId ?? null,
    confidence: parsed.confidence ?? 0,
    drift: parsed.drift ?? false,
    driftReason: parsed.driftReason ?? null,
    semantic_match: parsed.semantic_match ?? false,
    impact_level: parsed.impact_level ?? "low",
  };
}

/**
 * Shared subprocess spawner for claude --print.
 * @returns {Promise<string|null>} stdout or null on failure/timeout.
 */
export function spawnClaude(binary, prompt, timeoutMs, model = null) {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;

    // Strip Claude Code env vars to allow nested claude invocations.
    const env = { ...process.env };
    delete env.CLAUDECODE;
    delete env.CLAUDE_CODE_ENTRYPOINT;

    const args = [
      "--print",
      "--no-session-persistence",
      "--dangerously-skip-permissions",
      "-p",
      prompt,
    ];
    if (model) {
      args.unshift("--model", model);
    }

    console.error(
      `[ccsm] Spawning: ${binary} ${args.slice(0, 3).join(" ")} ... (prompt ${prompt.length} chars)`,
    );

    const child = spawn(binary, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env,
      cwd: "/tmp", // Avoid loading project CLAUDE.md — speeds up startup significantly.
    });

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill("SIGTERM");
        console.error(`[ccsm] Summarizer timeout after ${timeoutMs}ms`);
        resolve(null);
      }
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      stderr += text;
      // Log stderr lines in real-time for diagnostics.
      for (const line of text.split("\n").filter(Boolean)) {
        console.error(`[ccsm] claude stderr: ${line.slice(0, 200)}`);
      }
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        const reason = stderr.trim().slice(0, 200) || `exit code ${code}`;
        console.error(`[ccsm] Summarizer failed: ${reason}`);
      }
      resolve(code === 0 ? stdout : null);
    });

    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      console.error(`[ccsm] Summarizer spawn error: ${err.message}`);
      resolve(null);
    });
  });
}

/**
 * Fast narration call — every batch.
 * @returns {Promise<{ narration: string }|null>}
 */
export async function narrate(batch, config = {}) {
  const binary = config.claude_binary ?? "claude";
  const model = config.model ?? "haiku";
  const timeoutMs = (config.max_call_timeout_seconds ?? 30) * 1000;
  const prompt = buildNarrationPrompt(batch);

  console.error(
    `[ccsm] Narrate: ${batch.events.length} events, ${prompt.length} chars, model=${model}, timeout=${timeoutMs}ms`,
  );
  const stdout = await spawnClaude(binary, prompt, timeoutMs, model);
  if (!stdout) return null;

  const result = parseNarrationResponse(stdout);
  if (!result) {
    console.error(
      `[ccsm] Narrate: unparseable response: ${stdout.slice(0, 200)}`,
    );
  }
  return result;
}

/**
 * Analytical call — periodic, with plan context.
 * @returns {Promise<{ planStepId: number|null, confidence: number, drift: boolean, driftReason: string|null }|null>}
 */
export async function analyze(
  batch,
  plan,
  currentStep,
  config = {},
  semanticContext = null,
) {
  const binary = config.claude_binary ?? "claude";
  const model = config.model ?? "haiku";
  const timeoutMs = (config.max_call_timeout_seconds ?? 30) * 1000;
  const prompt = buildAnalysisPrompt(batch, plan, currentStep, semanticContext);

  const stdout = await spawnClaude(binary, prompt, timeoutMs, model);
  if (!stdout) return null;

  return parseAnalysisResponse(stdout);
}

/**
 * Parse JSON from stdout, checking for a required field.
 * Tries direct parse, then fenced code block extraction.
 */
function parseJsonResponse(stdout, requiredField) {
  const trimmed = stdout.trim();

  // Try direct JSON parse.
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && requiredField in parsed) return parsed;
  } catch {
    // Fall through to fenced extraction.
  }

  // Extract from fenced code block.
  const fenceMatch = trimmed.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
  if (fenceMatch) {
    try {
      const parsed = JSON.parse(fenceMatch[1].trim());
      if (parsed && requiredField in parsed) return parsed;
    } catch {
      // Fall through.
    }
  }

  return null;
}
