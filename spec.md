# Claude Code Session Monitor (CCSM)

**Real-Time AI Session Intelligence & Drift Detection**

**Product Requirements & Architecture Specification**

PointBlank / Internal Tooling — Version 2.0 | March 2026

---

## 1. Overview

Claude Code Session Monitor (CCSM) is a lightweight real-time intelligence layer that runs alongside active Claude Code sessions. It reads the session's JSONL conversation log as it is written, uses a second Claude Code CLI instance to interpret agent actions, and renders a live visual dashboard that answers three questions at all times:

- **Where are we in the plan?**
- **Is Claude doing the right thing for this codebase?**
- **Should I intervene right now?**

CCSM is not a debugger or a logger. It is a situational awareness tool — the equivalent of a co-pilot screen that lets the developer keep their eyes on the work without losing track of what the agent is doing or where it is heading.

> **Core Design Philosophy**
>
> The monitor must cost less attention than it saves. Every element shown on screen should answer a question the developer would otherwise have to dig into the JSONL to answer themselves.

### 1.1 Problem Statement

Claude Code sessions can run for extended periods executing dozens of tool calls across multiple files and subsystems. Developers who initiate a session with a clear plan frequently experience:

- **Loss of situational awareness** — unable to tell at a glance whether the agent is on track or has drifted into unplanned territory
- **Missed intervention moments** — realising only after significant work has been done that the agent went in the wrong direction
- **Context mismatch** — agent making implementation choices that contradict established patterns documented in the codebase's semantic documentation
- **Cognitive overhead** — having to mentally track progress against a plan while simultaneously reviewing output

### 1.2 Opportunity

Every Claude Code session already produces a structured, machine-readable event stream in `.claude/projects/<hash>/conversations/*.jsonl`. This stream contains enough information to reconstruct exactly what the agent is doing, why, and how it maps to the original plan. Combined with the project's `docs/semantic/` folder, a lightweight monitor can provide three-way reasoning:

| Signal Source | What It Contains | What It Enables |
|---|---|---|
| Session JSONL | Live tool calls, agent messages, bash executions, file writes | Real-time narration of agent actions |
| Opening plan message | Developer's intended sequence of steps | Progress tracking and step attribution |
| docs/semantic/ | Developer's mental model of the codebase — modules, dependencies, patterns | Semantic drift detection and impact scoring |

---

## 2. System Architecture

### 2.1 Key Architectural Decision: Claude CLI as Summarizer

**CCSM does not use the Anthropic API directly.** Instead, it shells out to the `claude` CLI in non-interactive mode (`--print`) to perform all LLM summarization. This means:

- **No API key required** — runs entirely on the developer's existing Claude Code subscription
- **No external SDK dependency** — the Anthropic SDK is not part of the stack
- **Zero incremental cost** — summarization uses the same subscription as the primary session
- **Simpler architecture** — the "LLM Summarizer" is a shell exec call, not a code module

The trade-off is higher latency per summarization call (2–5 seconds versus ~300ms for a direct API call). CCSM compensates by batching events aggressively — accumulating 10–15 seconds of events before summarizing — rather than summarizing per-event. For a situational awareness tool, this cadence is more than sufficient.

### 2.2 Component Overview

CCSM consists of four loosely-coupled components:

| Component | Responsibility |
|---|---|
| **File Watcher** | Tails the active session JSONL file and emits raw events as new lines are appended |
| **Event Parser** | Decodes JSONL entries into typed events: `tool_call`, `bash_exec`, `file_write`, `agent_message`, `plan_step` |
| **CLI Summarizer** | Batches parsed events, writes them to a temp file, and invokes `claude --print` with a structured prompt to produce narration and analysis |
| **Dashboard UI** | Renders the live analysis as a React web app served locally on `localhost:7337` |

### 2.3 Data Flow

```
.claude/projects/<hash>/*.jsonl
    ↓  inotify / fs.watch (Node.js)
File Watcher (new line appended)
    ↓
Event Parser → typed event objects
    ↓  accumulate for 10-15s or N events
Event Batch (written to /tmp/ccsm-batch-<ts>.json)
    ↓
claude --print -p "Summarize this session batch..." < batch file
    ↓  parse structured JSON response
    ↓  WebSocket push
Dashboard UI  ← docs/semantic/ loaded at startup
```

### 2.4 CLI Summarizer Design

The summarizer invokes `claude --print` with a carefully structured prompt. Each invocation receives:

- The **original plan** (extracted from the session opening, cached at startup)
- The **current event batch** (10–15 seconds of accumulated events)
- **Relevant semantic docs** for modules being touched (inlined from `docs/semantic/` index)
- The **current plan step** being tracked (from last summarizer output)

The prompt instructs Claude to return a structured JSON object:

```json
{
  "narration": "Running PHPUnit tests on UserMigrationTest",
  "plan_step": 3,
  "plan_confidence": 0.91,
  "drift_detected": false,
  "drift_reason": null,
  "semantic_match": true,
  "impact_level": "medium",
  "flag": null
}
```

**Batching Strategy:**

Events are accumulated using a dual trigger — whichever fires first:

- **Time trigger:** 15 seconds since last summarization
- **Count trigger:** 5 new events accumulated
- **Priority trigger:** Immediate summarization if a `file_write` event targets a HIGH impact module

Between summarizer calls, the dashboard shows raw parsed events (file names, tool types) without narration, keeping the feed alive even during the batching window.

> **Latency Budget**
>
> Each CLI summarizer call is expected to take 2–5 seconds. The dashboard shows raw events in real time and annotates them with narration when the summarizer response arrives. If a summarizer call exceeds 10 seconds, it is killed and the batch is merged into the next cycle. A "Catching up..." indicator is shown if the summarizer falls more than 2 batches behind.

### 2.5 JSONL Event Types

The parser must handle the following Claude Code JSONL entry types:

| Event Type | Description & Fields |
|---|---|
| `tool_use` | Agent invoking a tool. Fields: tool name, input parameters. Maps to: file reads, bash commands, writes. |
| `tool_result` | Result returned to agent. Fields: output content, error flag. |
| `assistant` | Agent reasoning or natural language message. Used for intent extraction. |
| `user` | Developer message or injected context. First user message contains the plan. |

> **Schema Resilience**
>
> The JSONL format is an internal Claude Code implementation detail, not a guaranteed API contract. The parser must handle unknown event types gracefully by passing them through as `unknown` events (displayed in the feed with a generic icon). A version detection heuristic should check the first 5 entries of each session for expected field patterns and log a warning if the schema appears to have changed.

---

## 3. Dashboard Specification

### 3.1 Layout

The dashboard is a single-page React application with four persistent panels:

| Panel | Content |
|---|---|
| **Plan Progress** (top) | Visual checklist of plan steps with current step highlighted and completion status per step |
| **Live Feed** (left, ~60% width) | Scrolling narration of the last 20 agent actions with timestamps and impact badges |
| **Status** (right, ~40% width) | Semantic match score, drift alert zone, current file/module being touched, impact level |
| **Alert Bar** (bottom) | Persistent banner for active drift alerts, loop detection, or semantic violations |

### 3.2 Plan Progress Panel

Steps are extracted from the first user message of the session using a one-time `claude --print` call at startup. The panel shows:

- ✅ Completed steps (green)
- ⏳ Current step with animated pulse indicator (blue)
- ⬜ Pending steps (grey)
- ⚠️ Steps flagged as skipped or out of order (amber)

Step completion is inferred by the summarizer from tool results and agent messages — there is no explicit step-completion signal in the JSONL. Confidence threshold for step completion: 0.80.

**Manual Override:** The developer can edit the extracted steps at any time via the dashboard UI (click to edit, add, remove, reorder). This handles cases where the LLM misinterprets the plan. Edited steps are cached in `/tmp/ccsm-plan-<session-hash>.json` and used for subsequent summarizer calls.

### 3.3 Live Feed Panel

Each feed entry shows:

- **Timestamp** — relative (e.g. "12s ago"), not absolute
- **Action icon** — tool type symbol (📄 read, ✏️ write, 🔧 bash, 💬 message)
- **Narration** — one sentence from the CLI summarizer (blank until batch returns, then backfilled)
- **Impact badge** — LOW / MED / HIGH coloured chip based on semantic doc cross-reference

> **High-Impact Threshold**
>
> A file write or module touch is flagged HIGH impact when the affected module is referenced by 4 or more other modules in `docs/semantic/`. This threshold is configurable in `ccsm.config.json`.

### 3.4 Status Panel

The status panel shows persistent session context:

- **Session health score** — 0–100 rolling score. Computed as: `(plan_confidence × 0.4) + (semantic_match_rate × 0.3) + (drift_free_rate × 0.3)` over the last 10 summarizer cycles.
- **Current module** — the last file or module touched, with its semantic doc summary inline
- **Undocumented territory flag** — amber badge when Claude is modifying a file with no corresponding `docs/semantic/` entry
- **Loop detector** — fires if the same file has been written 3+ times in 15 tool calls AND the write was followed by a `tool_result` with an error flag (distinguishing thrashing from legitimate iterative development)

### 3.5 Alert Bar States

| Alert Type | Trigger Condition | Colour |
|---|---|---|
| **DRIFT** | LLM confidence that current action maps to any plan step drops below 0.50 | Amber |
| **OFF-PLAN** | LLM classifies action as unrelated to all plan steps | Red |
| **LOOP** | Same file written 3+ times in 15 tool calls with intervening errors | Red |
| **UNDOCUMENTED** | File touched has no semantic doc entry | Amber |
| **HIGH IMPACT** | Module with 4+ dependents being modified | Orange |

---

## 4. Semantic Documentation Integration

### 4.1 docs/semantic/ Index

At startup, CCSM scans the project's `docs/semantic/` folder and builds an in-memory index mapping file paths to their semantic doc entries. Supported formats: Markdown (.md), YAML (.yml/.yaml), JSON (.json).

For each semantic doc entry, the index stores:

- Canonical file or module path
- Short description (first paragraph or `description:` field)
- List of modules it depends on
- List of modules that depend on it (reverse index, computed at startup)
- Tags or categories if present

> **Graceful Degradation**
>
> If `docs/semantic/` does not exist or is empty, CCSM runs in narration-only mode. Semantic match scores, impact levels, and undocumented territory flags are all disabled. The plan progress panel and live feed continue to function normally.

### 4.2 Three-Way Reasoning

When the summarizer processes an event batch that touches a file, it cross-references three sources:

| Source | Question Asked |
|---|---|
| **Plan** | Is this action part of a planned step? Which one? What is the confidence? |
| **Semantic doc for touched file** | Does Claude's action align with the documented purpose of this module? |
| **Semantic docs for dependent modules** | How many other modules could be affected by this change? Is this a high-risk touch? |

The summarizer prompt explicitly asks Claude to flag cases where the primary session's implementation approach contradicts the patterns described in the semantic doc — for example, bypassing a documented service layer, or writing directly to a table that semantic docs describe as owned by a specific module.

---

## 5. Implementation Specification

### 5.1 Technology Stack

| Layer | Technology |
|---|---|
| File watcher | Node.js (`chokidar`) — cross-platform fs.watch abstraction |
| Event bus | Node.js `EventEmitter` — in-process, zero overhead |
| CLI Summarizer | `child_process.execFile('claude', ['--print', '-p', prompt])` — no SDK dependency |
| WebSocket server | `ws` (Node.js) — pushes events to dashboard |
| Dashboard | React 18 + Vite + Tailwind CSS — served at `localhost:7337` |
| Semantic index | In-memory JS object — rebuilt at startup, watched for changes |
| Config | `ccsm.config.json` in project root |

### 5.2 ccsm.config.json

```json
{
  "summarizer": {
    "claude_binary": "claude",
    "batch_time_seconds": 15,
    "batch_event_count": 5,
    "max_call_timeout_seconds": 10,
    "context_window_events": 10
  },
  "session": {
    "project_path": ".",
    "semantic_docs_path": "docs/semantic",
    "claude_session_path": ".claude/projects"
  },
  "thresholds": {
    "drift_confidence_min": 0.50,
    "step_complete_confidence_min": 0.80,
    "high_impact_dependent_count": 4,
    "loop_detection_writes": 3,
    "loop_detection_window": 15
  },
  "ui": {
    "port": 7337,
    "feed_history": 20
  }
}
```

### 5.3 CLI Summarizer Prompt Template

The following prompt is passed to `claude --print` for each event batch:

```
You are a session monitor analysing a Claude Code session in progress.

## Plan
{plan_text}

## Current Step
Step {current_step} of {total_steps}

## Semantic Context
{relevant_semantic_docs}

## Event Batch
{batch_json}

Respond ONLY with a JSON object, no markdown fences, no explanation:
{
  "narration": "one sentence describing what the agent is doing",
  "plan_step": <integer, which step this maps to, or null>,
  "plan_confidence": <float 0-1, confidence this maps to a plan step>,
  "drift_detected": <boolean>,
  "drift_reason": <string or null>,
  "semantic_match": <boolean>,
  "impact_level": "low" | "medium" | "high",
  "flag": null | "DRIFT" | "OFF-PLAN" | "LOOP" | "UNDOCUMENTED" | "HIGH_IMPACT"
}
```

### 5.4 Startup Sequence

When launched via `npx ccsm` or `node ccsm/index.js`:

1. Load `ccsm.config.json` from project root (use defaults if absent)
2. Locate the most recently modified JSONL file in `.claude/projects/`
3. Parse all existing events to reconstruct session state
4. Extract plan steps via a one-time `claude --print` call on the first user message
5. Present extracted steps in terminal for developer confirmation (5-second auto-accept timeout)
6. Scan `docs/semantic/` and build in-memory index
7. Start WebSocket server on configured port
8. Start file watcher on the session JSONL
9. Open dashboard in default browser at `localhost:7337`

### 5.5 Post-Session Replay Mode

CCSM can be run against a completed session JSONL to replay the session at configurable speed. This is useful for team review and post-mortem analysis. In replay mode:

- Events are fed to the summarizer in accelerated batches (5x real speed by default, configurable)
- The dashboard shows a timeline scrubber
- Drift events and alerts are preserved and highlighted
- A session summary report can be exported as Markdown

> **Future: Remotion Integration**
>
> Replay mode is the intended integration point for Remotion video rendering. A completed session replay can be recorded at 1x speed and rendered as a shareable video artifact for async team review, client demos, or audit trails. This is explicitly deferred from v1 scope.

---

## 6. Implementation Phases

| Phase | Scope | Deliverable |
|---|---|---|
| **Phase 1 — Core Watcher** | File watcher + JSONL parser + raw event log in terminal | `npx ccsm` prints live event stream with typed events |
| **Phase 2 — CLI Narration** | CLI summarizer integration + plan extraction + batching logic + narration | Terminal shows narrated feed with plan progress |
| **Phase 3 — Dashboard** | React UI + WebSocket + all panels + plan step editor | Full browser dashboard at `localhost:7337` |
| **Phase 4 — Semantic Layer** | `docs/semantic/` indexing + impact scoring + drift detection + three-way reasoning | Full three-way reasoning active |
| **Phase 5 — Replay & Export** | Replay mode + timeline scrubber + session summary Markdown export | Post-session analysis tool |

---

## 7. Non-Goals & Constraints

- **Not a Claude Code replacement** — CCSM is read-only. It never injects messages, modifies the session, or interrupts Claude Code.
- **Not a logger** — CCSM does not persist its own data. The source of truth is always the JSONL file Claude Code writes.
- **Not real-time intervention** — CCSM surfaces information; the developer decides whether and when to interrupt the session.
- **No API key required** — All LLM calls go through `claude --print` using the developer's existing subscription. No Anthropic SDK, no API credits.
- **No cloud dependency** — All processing runs locally. The only external communication is the `claude` CLI's own connection to Anthropic's servers.
- **No authentication layer** — Dashboard is localhost-only. No auth required in v1.

---

## 8. Open Questions

- **JSONL schema stability** — How frequently does Claude Code's JSONL format change between versions? Should CCSM pin to a known schema version and fail gracefully on mismatch?
- **Claude CLI `--print` throughput** — During a busy session, the summarizer may fire every 15 seconds. Does running a second `claude --print` process concurrently with an active Claude Code session cause rate limiting or resource contention?
- **Semantic doc format** — Should CCSM define a canonical schema for `docs/semantic/` entries, or remain format-agnostic?
- **Multi-session support** — Should the dashboard support switching between concurrent Claude Code sessions in v1?
- **Plan extraction accuracy** — Plans are freeform text. The manual override (§3.2) mitigates bad extraction, but prompt engineering for step extraction needs validation across real sessions before Phase 3.
- **Subscription usage impact** — Each summarizer call consumes Claude Code usage quota. At ~4 calls/minute over a 30-minute session, that's ~120 calls. Is this within acceptable usage for Pro/Team subscriptions?
