#!/usr/bin/env node

import chalk from "chalk";
import { parseEvent, detectVersion } from "./src/parser.js";
import {
  extractText,
  summarize,
  extractToolUses,
  extractFilePaths,
} from "./src/events.js";
import {
  format,
  formatPlan,
  formatNarration,
  formatAnalysis,
} from "./src/formatter.js";
import { Watcher } from "./src/watcher.js";
import { discoverSessions } from "./src/session-discovery.js";
import { loadConfig } from "./src/config.js";
import { FilterMode, EventType } from "./src/constants.js";
import { Narrator } from "./src/narrator.js";
import {
  extractPlan,
  loadCachedPlan,
  savePlanCache,
  scanForLatestPlanText,
  textFingerprint,
} from "./src/plan-extractor.js";
import { buildSemanticIndex } from "./src/semantic-indexer.js";
import { createInterface } from "node:readline";
import { execFile } from "node:child_process";
import { EventEmitter } from "node:events";
import { dirname } from "node:path";
import { open } from "node:fs/promises";
import chokidar from "chokidar";

const config = loadConfig();

// Parse CLI args — flags override config values.
const args = process.argv.slice(2);
const cliDefaults = config.cli ?? {};
const verbose = args.includes("--verbose");
const quiet = args.includes("--quiet");
const discover = args.includes("--discover") || cliDefaults.discover;
const narrate = args.includes("--narrate") || cliDefaults.narrate;
const ui = args.includes("--ui") || cliDefaults.ui;
const openBrowser = args.includes("--open") || cliDefaults.open;
const projectRootIdx = args.indexOf("--project-root");
const projectRoot =
  projectRootIdx !== -1 && args[projectRootIdx + 1]
    ? args[projectRootIdx + 1]
    : (config.session.projectRoot ?? process.cwd());
const filterMode = verbose
  ? FilterMode.VERBOSE
  : quiet
    ? FilterMode.QUIET
    : config.ui.filterMode === "verbose"
      ? FilterMode.VERBOSE
      : config.ui.filterMode === "quiet"
        ? FilterMode.QUIET
        : FilterMode.DEFAULT;

// Stats tracking.
let eventsProcessed = 0;
let parseFailures = 0;
let unknownTypes = 0;

async function main() {
  if (discover) {
    await runDiscover();
    return;
  }

  const filePath = args.find((a) => !a.startsWith("--"));
  if (!filePath) {
    // Auto-discover — prefer sessions from the current project.
    const sessions = await discoverSessions(config.session.baseDir);
    if (sessions.length === 0) {
      console.error(
        chalk.red("No session files found. Provide a path or use --discover."),
      );
      process.exit(1);
    }
    const projectHash = projectRoot.replace(/\//g, "-");
    const projectSessions = sessions.filter(
      (s) => s.projectHash === projectHash,
    );
    const pick = projectSessions.length > 0 ? projectSessions[0] : sessions[0];
    if (projectSessions.length > 0) {
      console.log(
        chalk.dim(
          `[ccsm] Found session for current project: ${pick.projectName}`,
        ),
      );
    }
    await tailSession(pick.path);
    return;
  }

  await tailSession(filePath);
}

async function runDiscover() {
  const sessions = await discoverSessions(config.session.baseDir);
  if (sessions.length === 0) {
    console.log(chalk.yellow("No session files found."));
    return;
  }

  // Group by project.
  const byProject = new Map();
  for (const s of sessions) {
    const group = byProject.get(s.projectName) ?? [];
    group.push(s);
    byProject.set(s.projectName, group);
  }

  let index = 1;
  const indexMap = new Map();
  for (const [project, group] of byProject) {
    console.log(chalk.bold.cyan(`\n${project}`));
    for (const s of group) {
      const age = timeAgo(s.lastModified);
      const size = (s.sizeBytes / 1024).toFixed(0);
      const title = s.title
        ? chalk.white(
            s.title.length > 50 ? s.title.slice(0, 47) + "..." : s.title,
          )
        : chalk.dim(s.sessionId.slice(0, 8));
      console.log(
        `  ${chalk.yellow(String(index).padStart(2))}. ${title}  ${chalk.dim(age)}  ${chalk.dim(size + "KB")}`,
      );
      indexMap.set(index, s);
      index++;
    }
  }

  console.log("");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise((resolve) =>
    rl.question(chalk.green("Select session [1]: "), resolve),
  );
  rl.close();

  const selected = indexMap.get(parseInt(answer, 10) || 1);
  if (!selected) {
    console.error(chalk.red("Invalid selection."));
    process.exit(1);
  }

  await tailSession(selected.path);
}

async function tailSession(filePath) {
  const uiLabel = ui ? ` | UI: port ${config.ui.port ?? 7337}` : "";
  console.log(chalk.dim(`Tailing: ${filePath}`));
  console.log(
    chalk.dim(
      `Filter: ${filterMode}${narrate ? " | Narration: ON" : ""}${uiLabel} | Ctrl+C to quit\n`,
    ),
  );

  // Load semantic docs index.
  const semanticDocsPath = config.session.semanticDocsPath ?? "docs/semantic";
  const semanticIndex = buildSemanticIndex(projectRoot, semanticDocsPath);
  if (semanticIndex) {
    console.log(
      chalk.green(
        `[ccsm] Semantic docs: ${semanticIndex.featureMap.size} features indexed`,
      ),
    );
  } else {
    console.log(
      chalk.dim("[ccsm] No semantic docs — running without semantic context"),
    );
  }

  // Pre-scan for the latest plan-like user message (avoids stale cache on restart).
  let latestPlanText = narrate ? scanForLatestPlanText(filePath) : null;
  if (latestPlanText) {
    console.log(
      chalk.dim("[ccsm] Found plan-like message in session history."),
    );
  }

  // Mutable session state — reassigned on session switch.
  let currentSessionPath = filePath;
  let watcher = new Watcher(filePath, { fromStart: true });
  let eventBus = new EventEmitter();
  let narrator = null;
  let planExtracted = false;
  let firstUserText = null;
  const versionCheckEvents = [];

  // WebSocket server for dashboard UI.
  let wsServer = null;
  let dirWatcher = null;
  if (ui) {
    const { WsServer } = await import("./src/ws-server.js");
    wsServer = new WsServer({
      port: config.ui.port ?? 7337,
      feedHistory: config.ui.feedHistory ?? 20,
      loopDetectionWrites: config.thresholds.loopDetectionWrites ?? 3,
      driftConfidenceMin: config.thresholds.driftConfidenceMin ?? 0.5,
      config,
      projectRoot,
      sessionPath: filePath,
      semanticIndex,
    });
    await wsServer.start();
    console.log(
      chalk.green(`[ccsm] Dashboard: http://localhost:${wsServer.port}`),
    );

    // Forward events to WS server for the initial session.
    eventBus.on("event", (e) => wsServer.pushEvent(e));

    if (openBrowser) {
      const url = `http://localhost:${wsServer.port}`;
      const opener = process.platform === "darwin" ? "open" : "xdg-open";
      execFile(opener, [url], () => {});
    }

    // Session switch handler.
    const switchSession = async (newPath) => {
      console.log(chalk.dim(`[ccsm] Switching session to: ${newPath}`));

      // --- TEARDOWN ---
      if (narrator) {
        narrator.stop();
        narrator.removeAllListeners();
      }
      watcher.removeAllListeners();
      await watcher.stop();
      eventBus.removeAllListeners();

      // --- RESET STATE ---
      narrator = null;
      planExtracted = false;
      firstUserText = null;
      eventsProcessed = 0;
      parseFailures = 0;
      unknownTypes = 0;
      currentSessionPath = newPath;
      latestPlanText = narrate ? scanForLatestPlanText(newPath) : null;

      // --- REBUILD ---
      watcher = new Watcher(newPath, { fromStart: true });
      eventBus = new EventEmitter();
      watcher.on("line", handleLine);
      watcher.on("error", handleError);
      watcher.on("truncated", handleTruncated);

      // Forward events to WS server immediately (before narrator is ready).
      eventBus.on("event", (e) => wsServer.pushEvent(e));

      wsServer.resetSession(newPath, {
        feedHistory: config.ui.feedHistory ?? 20,
        loopDetectionWrites: config.thresholds.loopDetectionWrites ?? 3,
        driftConfidenceMin: config.thresholds.driftConfidenceMin ?? 0.5,
        semanticIndex,
      });
      await watcher.start();

      console.log(chalk.green(`[ccsm] Session switched: ${newPath}`));
    };
    wsServer.onSessionSwitch = switchSession;

    // Auto-switch: watch project sessions directory for new .jsonl files.
    // Only switch to files that look like real interactive sessions (contain a
    // user message), not summarizer/agent sub-sessions.
    const projectSessionDir = dirname(filePath);
    let switchDebounce = null;
    dirWatcher = chokidar.watch(projectSessionDir, {
      ignoreInitial: true,
      depth: 0,
    });
    dirWatcher.on("add", (newFile) => {
      if (!newFile.endsWith(".jsonl")) return;
      if (newFile === currentSessionPath) return;

      clearTimeout(switchDebounce);
      switchDebounce = setTimeout(async () => {
        // Check if this looks like a real session (has a user message).
        const isReal = await looksLikeInteractiveSession(newFile);
        if (!isReal) return;

        console.log(
          chalk.green(`[ccsm] Auto-switching to new session: ${newFile}`),
        );
        switchSession(newFile);
      }, 1500);
    });
  }

  /** Re-extract plan from new text and push to narrator + dashboard. */
  function reextractPlan(text) {
    console.log(chalk.dim("[ccsm] New plan detected — re-extracting..."));
    const fp = textFingerprint(text);
    const plan = extractPlan(text, config.summarizer);
    if (plan) {
      savePlanCache(currentSessionPath, plan, fp);
      narrator.replacePlan(plan);
      if (wsServer) {
        wsServer.setPlan(plan);
      }
    }
  }

  /** Process a single JSONL line. */
  function handleLine(line) {
    eventsProcessed++;
    const event = parseEvent(line);

    if (!event) {
      parseFailures++;
      return;
    }

    if (event.type === "unknown") unknownTypes++;

    // Emit enriched event for WS server.
    if (wsServer) {
      const tools = extractToolUses(event);
      const filePaths = extractFilePaths(event);
      eventBus.emit("event", {
        uuid: event.uuid,
        eventType: event.type,
        timestamp: event.timestamp,
        summary: summarize(event),
        toolName: tools[0]?.name ?? null,
        filePath: filePaths[0] ?? null,
        isError:
          event.type === "user" &&
          Array.isArray(event.content) &&
          event.content.some((b) => b.type === "tool_result" && b.is_error),
        // Detail pane data — content blocks, usage, and progress data.
        content: event.content ?? null,
        usage: event.usage ?? null,
        progressData: event._raw?.data ?? null,
      });
    }

    // Version detection on first 5 events.
    if (versionCheckEvents.length < 5) {
      versionCheckEvents.push(event);
      if (versionCheckEvents.length === 5) {
        const { warnings } = detectVersion(versionCheckEvents);
        for (const w of warnings) {
          console.log(chalk.yellow(`WARNING: ${w}`));
        }
      }
    }

    // Plan extraction: capture first user text for narration mode.
    if (narrate && event.type === EventType.USER) {
      const text = extractText(event);
      if (text && !planExtracted && !firstUserText) {
        // Initial plan extraction — use pre-scanned latest plan text if available.
        firstUserText = text;
        planExtracted = true;
        const planText = latestPlanText || firstUserText;
        const result = initNarrator(
          currentSessionPath,
          planText,
          semanticIndex,
        );
        narrator = result.narrator;
        if (wsServer && narrator) {
          wsServer.attachNarrator(narrator);
          if (result.plan) {
            wsServer.setPlan(result.plan);
          }
        }
      } else if (text && narrator && looksLikeNewPlan(text)) {
        // Live mid-session plan change from user message.
        latestPlanText = text;
        reextractPlan(text);
      }
    }

    // Detect ExitPlanMode — user accepted a new plan via plan mode.
    if (narrate && narrator && event.type === EventType.ASSISTANT) {
      const planText = extractExitPlanText(event);
      if (planText) {
        latestPlanText = planText;
        reextractPlan(planText);
      }
    }

    // Forward events to narrator.
    if (narrator) {
      narrator.pushEvent(event);
    }

    const output = format(event, filterMode);
    if (output) console.log(output);
  }

  /** Handle watcher errors. */
  function handleError(err) {
    console.error(chalk.red(`Watcher error: ${err.message}`));
  }

  /** Handle file truncation. */
  function handleTruncated() {
    console.log(chalk.yellow("File truncated — resetting."));
  }

  // Wire up watcher events.
  watcher.on("line", handleLine);
  watcher.on("error", handleError);
  watcher.on("truncated", handleTruncated);

  // Clean shutdown with force-exit fallback.
  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) {
      process.exit(1);
    }
    shuttingDown = true;

    // Force exit after 3 seconds if graceful shutdown hangs.
    setTimeout(() => process.exit(1), 3000).unref();

    try {
      if (narrator) narrator.stop();
    } catch {}
    try {
      if (dirWatcher) await dirWatcher.close();
    } catch {}
    try {
      if (wsServer) await wsServer.stop();
    } catch {}
    try {
      await watcher.stop();
    } catch {}

    console.log(
      chalk.dim(
        `\nStats: ${eventsProcessed} events, ${parseFailures} parse failures, ${unknownTypes} unknown types`,
      ),
    );
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await watcher.start();
}

/**
 * Initialize the narrator with plan extraction.
 * Tries cache first, falls back to claude --print.
 */
function initNarrator(sessionPath, userText, semanticIndex) {
  const fp = textFingerprint(userText);
  let plan = loadCachedPlan(sessionPath, fp);

  if (!plan) {
    console.log(chalk.dim("[ccsm] Extracting plan from user message..."));
    plan = extractPlan(userText, config.summarizer);
    if (plan) {
      savePlanCache(sessionPath, plan, fp);
    }
  }

  if (plan) {
    const planDisplay = formatPlan(plan);
    if (planDisplay) {
      console.log("");
      console.log(planDisplay);
      console.log("");
    }
  } else {
    console.log(
      chalk.dim("[ccsm] No plan extracted — narrating without plan tracking."),
    );
  }

  const narrator = new Narrator(plan, config.summarizer, semanticIndex);

  narrator.on("narration", (result) => {
    const output = formatNarration(result);
    if (output) console.log(output);
  });

  narrator.on("analysis", (result) => {
    const output = formatAnalysis(result);
    if (output) console.log(output);
  });

  narrator.on("catching-up", ({ pendingBatches }) => {
    console.log(
      chalk.dim(`[ccsm] Catching up... (${pendingBatches} batches pending)`),
    );
  });

  narrator.on("plan-updated", ({ plan: updatedPlan }) => {
    const planDisplay = formatPlan(updatedPlan);
    if (planDisplay) {
      console.log("");
      console.log(planDisplay);
      console.log("");
    }
  });

  narrator.on("disabled", ({ reason }) => {
    console.log(chalk.red(`[ccsm] ${reason}`));
  });

  narrator.on("resumed", ({ attempt }) => {
    console.log(
      chalk.green(`[ccsm] Summarizer retrying (attempt ${attempt})...`),
    );
  });

  narrator.start();
  return { narrator, plan };
}

/**
 * Extract plan text from an ExitPlanMode tool_use in an assistant event.
 * Returns the plan string or null.
 */
function extractExitPlanText(event) {
  const blocks = event.content;
  if (!Array.isArray(blocks)) return null;
  const exit = blocks.find(
    (b) => b.type === "tool_use" && b.name === "ExitPlanMode",
  );
  return exit?.input?.plan ?? null;
}

/**
 * Detect user messages that signal a new plan/task mid-session.
 * Triggers on explicit plan markers or context compaction continuations.
 */
function looksLikeNewPlan(text) {
  const lower = text.slice(0, 500).toLowerCase();
  return (
    lower.startsWith("implement the following plan") ||
    lower.startsWith("implement this plan") ||
    lower.includes(
      "this session is being continued from a previous conversation",
    )
  );
}

function timeAgo(date) {
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

/**
 * Check if a new JSONL file looks like an interactive user session.
 * Reads the first 32KB and looks for a user-type event with message content.
 * Summarizer/agent sub-sessions typically only contain queue-operation or
 * progress events without user messages.
 */
async function looksLikeInteractiveSession(filePath) {
  let fh;
  try {
    fh = await open(filePath, "r");
    const buf = Buffer.alloc(32768);
    const { bytesRead } = await fh.read(buf, 0, 32768, 0);
    if (bytesRead === 0) return false;

    const chunk = buf.toString("utf8", 0, bytesRead);
    const lines = chunk.split("\n").slice(0, 20);

    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const event = JSON.parse(line);
        if (event.type === "user" && event.message?.content) return true;
      } catch {
        continue;
      }
    }
  } catch {
    return false;
  } finally {
    await fh?.close();
  }
  return false;
}

main().catch((err) => {
  console.error(chalk.red(err.message));
  process.exit(1);
});
