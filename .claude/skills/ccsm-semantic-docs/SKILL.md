---
name: ccsm-semantic-docs
description: |
  Generate or update semantic documentation for CCSM (Claude Code Session Monitor) that maps business logic to JavaScript code. Creates machine-parseable docs at ccsm/docs/semantic/ with logic-to-code mappings, data flow diagrams, and module specs. Use this skill proactively whenever someone asks to document CCSM, generate semantic docs for CCSM, update CCSM documentation, or map CCSM business logic to code. Also use when someone says "/semantic-docs" or "/discover" within the CCSM project context.
---

# CCSM Semantic Documentation Generator

Generate structured Knowledge Graph documentation mapping CCSM's business logic to its JavaScript implementation. The output follows the same semantic docs format used by the parent timan project, adapted for a Node.js/ESM codebase.

## When to Run

- First time: generates all docs from scratch
- After adding new modules, features, or significant logic changes
- When onboarding a new developer or AI agent to the CCSM codebase

## What It Produces

```
ccsm/docs/semantic/
├── 00_BUSINESS_INDEX.md        # Master feature index
├── tech/
│   ├── WTCH_01_Watcher.md      # One per feature
│   ├── PARS_01_Parser.md
│   ├── EVNT_01_Events.md
│   ├── BTCH_01_Batcher.md
│   ├── NARR_01_Narrator.md
│   ├── SUMM_01_Summarizer.md
│   ├── FMT_01_Formatter.md
│   ├── SESS_01_SessionState.md
│   ├── WS_01_WsServer.md
│   ├── DISC_01_Discovery.md
│   ├── CONF_01_Config.md
│   ├── PLAN_01_PlanExtractor.md
│   ├── SIDX_01_SemanticIndexer.md
│   ├── LOOP_01_LoopDetector.md
│   ├── HLTH_01_HealthCalc.md
│   └── DASH_01_Dashboard.md
└── schemas/
    ├── event.json               # Parsed event shape
    ├── config.json              # DefaultConfig schema
    ├── ws-message.json          # WebSocket message shapes
    └── session-snapshot.json    # SessionState.getSnapshot() shape
```

## Step-by-Step Process

### Step 1: Scan the Codebase

Read all source files to understand current state:

```
# Core pipeline
Read ccsm/src/constants.js          # All enums and DefaultConfig
Read ccsm/src/watcher.js            # File tailing
Read ccsm/src/parser.js             # JSONL parsing
Read ccsm/src/events.js             # Content extraction
Read ccsm/src/batcher.js            # Event batching
Read ccsm/src/narrator.js           # Orchestration
Read ccsm/src/summarizer.js         # Claude CLI integration
Read ccsm/src/formatter.js          # Terminal output
Read ccsm/src/session-state.js      # Dashboard state
Read ccsm/src/ws-server.js          # WebSocket server
Read ccsm/src/session-discovery.js  # Session finder
Read ccsm/src/config.js             # Config loading
Read ccsm/src/plan-extractor.js     # Plan extraction
Read ccsm/src/semantic-indexer.js   # Semantic doc reader
Read ccsm/src/loop-detector.js      # Loop detection
Read ccsm/src/health-calculator.js  # Health scoring
Read ccsm/index.js                  # CLI entry point

# Dashboard
Read ccsm/dashboard/src/App.jsx
Read ccsm/dashboard/src/components/*.jsx
Read ccsm/dashboard/src/hooks/*.js
Read ccsm/dashboard/src/lib/*.js
```

### Step 2: Assign Logic IDs

For each module, assign sequential Logic IDs to every public function/method. The format is `FEATURE-L#` where FEATURE is the 3-4 letter code from the module index.

Use the feature codes from CCSM's CLAUDE.md module index:

| Code | Module | Source File |
|------|--------|-------------|
| WTCH | Watcher | `src/watcher.js` |
| PARS | Parser | `src/parser.js` |
| EVNT | Events | `src/events.js` |
| BTCH | Batcher | `src/batcher.js` |
| NARR | Narrator | `src/narrator.js` |
| SUMM | Summarizer | `src/summarizer.js` |
| FMT | Formatter | `src/formatter.js` |
| SESS | SessionState | `src/session-state.js` |
| WS | WsServer | `src/ws-server.js` |
| DISC | Discovery | `src/session-discovery.js` |
| CONF | Config | `src/config.js` |
| PLAN | PlanExtractor | `src/plan-extractor.js` |
| SIDX | SemanticIndexer | `src/semantic-indexer.js` |
| LOOP | LoopDetector | `src/loop-detector.js` |
| HLTH | HealthCalc | `src/health-calculator.js` |
| DASH | Dashboard | `dashboard/src/` |
| ENTR | Entry | `index.js` |

### Step 3: Generate 00_BUSINESS_INDEX.md

Use the template in `references/business-index-template.md`. Key sections:

1. **Domain Context** — what CCSM does, key data types
2. **Feature Registry** — table of all features with IDs and tech doc paths
3. **Data Flow Overview** — the pipeline from JSONL to dashboard
4. **High-Level User Stories** — what users can do with CCSM

### Step 4: Generate Tech Specs

For each feature, create `tech/{CODE}_01_{Name}.md` with these sections:

1. **Logic-to-Code Mapping Table** — the critical section

   | Logic ID | Business Rule | Component Type | File Path | Function | Complexity |
   |----------|--------------|----------------|-----------|----------|------------|

   Component types for CCSM (not Drupal types):
   - `Class` — ES6 class with constructor
   - `Function` — exported function
   - `Hook` — React hook (useXxx)
   - `Component` — React JSX component
   - `Constant` — exported enum/config object
   - `EventHandler` — EventEmitter listener
   - `Middleware` — WebSocket message handler

2. **Code Structure** — directory tree with key files marked ⭐
3. **Data Structure Schema** — JSON shapes for inputs/outputs
4. **Execution Flow** — Mermaid flowchart
5. **Dependencies** — npm packages and internal module imports
6. **Edge Cases & Constraints**
7. **Related Features** — cross-references with Logic IDs

### Step 5: Generate Schemas

Extract key data shapes as JSON Schema Draft-07:

- `event.json` — the parsed event object from `parser.js`
- `config.json` — `DefaultConfig` from `constants.js`
- `ws-message.json` — WebSocket message envelope and payload types
- `session-snapshot.json` — `SessionState.getSnapshot()` return shape

### Step 6: Update CLAUDE.md Index

After generating docs, update the CCSM `CLAUDE.md` module index to include Logic ID ranges per feature, matching the compressed format used by the parent project:

```
WTCH|src/watcher.js|Watcher class — chokidar tail, byte offset, truncation detection
  L1:constructor+start|L2:handleChange|L3:readNewLines|L4:stop
```

## Formatting Rules

These rules ensure AI agents can parse the docs deterministically:

1. **YAML frontmatter** on every file (`type`, `feature_id`, `related_files`)
2. **Logic IDs** in format `FEATURE-L#` (e.g., `WTCH-L1`, `PARS-L3`)
3. **Absolute paths** from project root (e.g., `src/watcher.js`, not `./src/watcher.js`)
4. **JSON for data shapes** — embedded in fenced code blocks
5. **Mermaid for flows** — keep diagrams focused (under 15 nodes)
6. **Complexity ratings**: Low (pure data transform), Medium (branching logic), High (async/external calls/state)
7. **Human review warning** at top of every generated file

## Semantic Tags for Node.js

Instead of Drupal's `#LogicType:*` tags, use these for column headers:

- `#LogicType:EventEmitter` — event emission/subscription
- `#LogicType:Transform` — data parsing, extraction, formatting
- `#LogicType:IO` — file system, subprocess, network
- `#LogicType:State` — state management, ring buffers, accumulators
- `#LogicType:Validation` — input checking, schema detection

## Verification

After generation, verify:
- [ ] Every exported function has a Logic ID
- [ ] All file paths resolve to actual files (`ls` them)
- [ ] Logic ID ranges in CLAUDE.md match the tech specs
- [ ] JSON schemas match actual runtime shapes (check against test fixtures)
- [ ] `npm test` still passes (docs generation shouldn't touch source code)
