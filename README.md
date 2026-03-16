# CCSM — Claude Code Session Monitor

Real-time monitoring dashboard for [Claude Code](https://docs.anthropic.com/en/docs/claude-code) sessions. Watches the JSONL event stream as Claude works, optionally narrates activity using a second Claude instance, and serves a live React dashboard over WebSocket.

**See what Claude Code is doing — without reading the JSONL yourself.**

## Why

Claude Code sessions can run for extended periods executing dozens of tool calls across multiple files. CCSM answers three questions at a glance:

- **Where are we in the plan?** — Tracks implementation steps and shows progress
- **Is Claude doing the right thing?** — Health score, drift detection, loop alerts
- **Should I intervene?** — Alerts surface when things go off track

> The monitor must cost less attention than it saves.

## Features

- **Live event feed** — every tool call, edit, and response as it happens
- **AI narration** — batches events and generates plain-English summaries
- **Health scoring** — 0–100 score based on confidence, drift, and error rate
- **Plan tracking** — extracts implementation plans and shows step-by-step progress
- **Alerts** — drift detection, loop detection (write→error→write), undocumented changes, high-impact file edits
- **Session discovery** — finds all active Claude Code sessions, supports switching
- **Semantic awareness** — maps file paths to your project's documentation to show which module is being worked on
- **No API key needed** — uses `claude --print` CLI, not the API

## Quick Start

```bash
# Clone and install
git clone https://github.com/gkastanis/ccsm.git
cd ccsm && npm install

# Run in terminal (auto-discovers most recent session)
npm start

# Run with React dashboard on :7337
npm run start:ui

# Build dashboard (first time only)
npm run build:dashboard
```

Or install globally:

```bash
npm install -g .
ccsm              # terminal mode
ccsm --ui         # with dashboard
```

## CLI Flags

| Flag | Description |
|------|-------------|
| `--narrate` | Enable AI narration via `claude --print` |
| `--ui` | Start WebSocket server + serve dashboard on `:7337` |
| `--open` | Auto-open browser when `--ui` is active |
| `--discover` | Interactive session picker grouped by project |
| `--verbose` | Show all events (no filtering) |
| `--quiet` | Show only tools and errors |
| `--project-root <path>` | Set project root for semantic doc lookup |

## Architecture

```
~/.claude/projects/<hash>/*.jsonl
         │
         ▼  (chokidar fs watch)
    ┌──────────┐
    │ watcher   │  Tails JSONL, emits 'line' events
    └────┬─────┘
         ▼
    ┌──────────┐
    │ parser    │  Parses JSON → typed event objects
    └────┬─────┘
         ▼
    ┌──────────┐
    │ events    │  Extracts text, tools, files, usage, summaries
    └────┬─────┘
         ▼
    ┌──────────┐
    │ batcher   │  Groups events by time (30s) or count (10)
    └────┬─────┘
         ▼
    ┌──────────┐
    │ narrator  │  Orchestrates narration + analysis
    └────┬─────┘
         ▼
    ┌──────────┐
    │summarizer │  Shells out to `claude --print` (Haiku)
    └────┬─────┘
         ▼
    ┌──────────┐
    │ ws-server │  HTTP + WebSocket on :7337
    └────┬─────┘
         ▼
    ┌──────────┐
    │ dashboard │  React + Tailwind live UI
    └──────────┘
```

The system is an **EventEmitter pipeline**. Each stage transforms data and emits it to the next. The dashboard connects via WebSocket and maintains state through a React reducer.

### Core Modules (`src/`)

| Module | Purpose |
|--------|---------|
| `constants.js` | Shared enums: `EventType`, `WsMessageType`, `AlertType`, `AlertLevel`, etc. |
| `watcher.js` | Tails a JSONL file via chokidar, tracks byte offset, handles truncation |
| `parser.js` | Parses raw JSONL lines into typed event objects; schema version detection |
| `events.js` | Content extraction: text, thinking, tool uses, usage stats, file paths |
| `batcher.js` | Accumulates events, flushes on time interval or count threshold |
| `narrator.js` | Orchestrates batcher + summarizer; manages plan steps, context window, cooldown-retry |
| `summarizer.js` | Builds prompts and spawns `claude --print` for narration and analysis |
| `formatter.js` | ANSI-colored terminal output for events, plans, narration, analysis |
| `session-state.js` | Ring-buffer feed, health window, alert map, noisy-event filter |
| `ws-server.js` | HTTP server (serves dashboard build) + WebSocket broadcast |
| `session-discovery.js` | Walks `~/.claude/projects/` to find session files, extracts titles |
| `config.js` | Deep-merges `ccsm.config.json` with defaults; atomic config save |
| `plan-extractor.js` | Extracts numbered plan steps from conversations via `claude --print`; caches in `/tmp` |
| `semantic-indexer.js` | Parses semantic docs into file→feature lookup; dependency graph |
| `loop-detector.js` | Detects write→error→write cycles per file; fires LOOP alerts |
| `health-calculator.js` | Computes 0–100 health score from confidence, drift-free rate, semantic match |

### Dashboard (`dashboard/src/`)

| Component | Purpose |
|-----------|---------|
| `App.jsx` | Root layout: header, plan progress, feed/status split, alerts, settings |
| `LiveFeed.jsx` | Scrolling event list with sticky auto-scroll and bottom overlay |
| `FeedEntry.jsx` | Single feed row: timestamp + tool icon + summary; expandable |
| `DetailPane.jsx` | Expanded view: tool inputs/results, usage stats, markdown content |
| `PlanProgress.jsx` | Horizontal pill row showing plan steps with color-coded status |
| `StatusPanel.jsx` | Health score, narration summary, module badge, semantic match % |
| `AlertBar.jsx` | Bottom bar of colored alert pills with icons and elapsed time |
| `SettingsPanel.jsx` | Slide-out config editor + session switcher |
| `useWebSocket.js` | WebSocket connection with exponential backoff reconnect |
| `useSessionState.js` | Reducer-based state machine for all WS message types |

## Configuration

Create `ccsm.config.json` next to the package. All fields optional — only include what you want to override.

```jsonc
{
  "cli": {
    "narrate": true,           // Enable AI narration
    "ui": true,                // Start dashboard server
    "open": true,              // Auto-open browser
    "discover": true           // Show session picker
  },
  "summarizer": {
    "batchTimeSec": 30,        // Seconds between forced flushes
    "batchEventCount": 10,     // Events before early flush
    "model": "haiku",          // Model for narration/analysis
    "max_call_timeout_seconds": 60,
    "analysisBatchInterval": 3 // Analysis every Nth batch
  },
  "session": {
    "baseDir": "~/.claude/projects",
    "excludeSubagents": true,
    "maxDiscoverResults": 10,
    "semanticDocsPath": "docs/semantic",
    "projectRoot": "/path/to/project"
  },
  "thresholds": {
    "longRunningToolSec": 30,
    "largeOutputLines": 200,
    "contextWindowWarnPct": 80,
    "driftConfidenceMin": 0.50,
    "loopDetectionWrites": 3,
    "loopDetectionWindow": 15
  },
  "ui": {
    "filterMode": "default",   // "default" | "verbose" | "quiet"
    "port": 7337,
    "feedHistory": 20,
    "maxSummaryLen": 120
  }
}
```

## Alerts

| Alert | Level | Trigger |
|-------|-------|---------|
| `DRIFT` | warning | Narration confidence drops |
| `OFF_PLAN` | warning | Confidence below threshold |
| `LOOP` | error | Write→error→write cycle detected (3+ writes to same file) |
| `UNDOCUMENTED` | warning | Modified files not in semantic docs |
| `HIGH_IMPACT` | warning | Modified file has 4+ dependents in semantic index |

## Health Score

0–100 score displayed in the dashboard status panel.

- **With narrator + semantic docs**: `confidence × 0.4 + semanticMatchRate × 0.3 + driftFreeRate × 0.3`
- **With narrator only**: `confidence × 0.6 + driftFreeRate × 0.4`
- **Without narrator**: `(1 - eventErrorRate) × 100` — falls back to tracking errors from events directly

## Semantic Docs Integration

If your project has semantic documentation (markdown files mapping business logic to code), CCSM can use it to:

- Detect which module Claude is currently working in
- Flag undocumented file changes
- Identify high-impact edits (files with many dependents)
- Show semantic match percentage in the dashboard

Set `session.projectRoot` and `session.semanticDocsPath` in config, or use `--project-root`.

## Testing

```bash
npm test            # 184 tests across 15 test files
npm run test:watch  # Watch mode
```

## Requirements

- **Node.js >= 18**
- **Claude Code CLI** — required for `--narrate` mode (uses `claude --print`)

## Key Design Decisions

- **EventEmitter pipeline** — each stage is independent and testable
- **Immutable state** — `SessionState.getSnapshot()` returns new objects, never mutates
- **Ring buffers** — feed capped at 20 entries, health window at 10 events
- **Cooldown-retry** — narrator disables after 5 consecutive failures, retries after 5 minutes
- **No API key** — shells out to `claude --print` so auth is handled by the CLI

## License

MIT — see [LICENSE](LICENSE) for details.
