# CCSM — Claude Code Session Monitor

Real-time JSONL session monitor with React dashboard. ESM, Node >=18, vitest.

## Module Index

```
CORE|src/constants.js|EventType,WsMessageType,AlertType,AlertLevel,PlanStatus,FilterMode,DefaultConfig|tech/CORE_01_Constants.md
  L1-9:enums(EventType,ProgressSubtype,ColorMap,WsMessageType,AlertType,AlertLevel,DefaultConfig,PlanStatus,FilterMode)
WTCH|src/watcher.js|Watcher class — chokidar tail, byte offset, truncation detection|tech/WTCH_01_Watcher.md
  L1:constructor|L2:start|L3:stop|L4:#read(truncation+emit)
PARS|src/parser.js|parseEvent(),detectVersion() — JSONL→typed objects|tech/PARS_01_Parser.md
  L1:parseEvent|L2:detectVersion
EVNT|src/events.js|extractText,extractThinking,extractToolUses,extractUsage,extractFilePaths,summarize|tech/EVNT_01_Events.md
  L1:extractText|L2:extractThinking|L3:extractToolUses|L4:extractUsage|L5:extractFilePaths|L6:summarize
BTCH|src/batcher.js|Batcher class — time(30s)/count(10) flush, emits 'batch'|tech/BTCH_01_Batcher.md
  L1:constructor|L2:push|L3:start|L4:stop|L5:flush|L6:pending getter
NARR|src/narrator.js|Narrator class — orchestrates batcher+summarizer, plan steps, context window, cooldown-retry|tech/NARR_01_Narrator.md
  L1:constructor|L2:pushEvent(noisy filter)|L3:start|L4:stop|L5:getPlanDisplay|L6:updateStepStatus|L7:advanceToStep
  L8:#buildSemanticContext|L9:#processBatch|L10:#disable(cooldown→retry 5m)
SUMM|src/summarizer.js|narrate(),analyze() — spawns `claude --print`, prompt builders, JSON parsers|tech/SUMM_01_Summarizer.md
  L1:buildNarrationPrompt|L2:buildAnalysisPrompt|L3:parseNarrationResponse|L4:parseAnalysisResponse
  L5:spawnClaude|L6:narrate|L7:analyze
FMT |src/formatter.js|format(),formatPlan(),formatNarration(),formatAnalysis() — ANSI terminal output|tech/FMT_01_Formatter.md
  L1:format|L2:formatPlan|L3:formatNarration|L4:formatAnalysis
SESS|src/session-state.js|SessionState class — ring-buffer feed, health window, alert map, noisy filter, event-based health, semantic module detection|tech/SESS_01_SessionState.md
  L1:constructor|L2:pushEvent(errors+module)|L3:pushNarration|L4:pushAnalysis(alerts)|L5:setPlan|L6:getSnapshot|L7:isNoisy
WS  |src/ws-server.js|WsServer class — HTTP+WS on :7337, broadcasts events/narration/analysis/alerts, periodic status|tech/WS_01_WsServer.md
  L1:constructor|L2:start|L3:stop|L4:pushEvent(alerts+status)|L5:attachNarrator|L6:setPlan|L7:resetSession
  L8:config_update handler|L9:session_switch handler|L10:#handleHttp|L11:#broadcast
DISC|src/session-discovery.js|discoverSessions() — walks ~/.claude/projects/, extracts titles, sorts by mtime|tech/DISC_01_Discovery.md
  L1:discoverSessions
CONF|src/config.js|loadConfig(),saveConfig() — deep-merge with DefaultConfig, atomic write, PACKAGE_ROOT|tech/CONF_01_Config.md
  L1:loadConfig|L2:saveConfig
PLAN|src/plan-extractor.js|extractPlan() via claude --print, /tmp cache by session SHA256|tech/PLAN_01_PlanExtractor.md
  L1:planCacheKey|L2:loadCachedPlan|L3:savePlanCache|L4:parsePlanResponse|L5:extractPlan
SIDX|src/semantic-indexer.js|buildSemanticIndex(),lookupFile(),getDependents() — docs/semantic/tech/*.md→fileMap|tech/SIDX_01_SemanticIndexer.md
  L1:buildSemanticIndex|L2:lookupFile|L3:getDependents
LOOP|src/loop-detector.js|LoopDetector class — detects write→error→write cycles, fires LOOP alert|tech/LOOP_01_LoopDetector.md
  L1:constructor|L2:push|L3:getLoopingFiles|L4:reset
HLTH|src/health-calculator.js|computeHealthScore() — 0-100, two/three-factor formula, event error rate fallback|tech/HLTH_01_HealthCalc.md
  L1:computeHealthScore
DASH|dashboard/src/|React+Tailwind dashboard — components, hooks, state reducer|tech/DASH_01_Dashboard.md
  L1-8:components(App,LiveFeed,FeedEntry,DetailPane,PlanProgress,StatusPanel,AlertBar,SettingsPanel)
  L9:useWebSocket|L10:useSessionState|L11:consolidateFeedEntry|L12:formatRelative|L13:constants
ENTR|index.js|CLI entry — flag parsing, session discovery, pipeline wiring, auto-switch|tech/ENTR_01_Entry.md
  L1:CLI flags+config|L2:main|L3:runDiscover|L4:tailSession|L5:initNarrator
  L6:switchSession|L7:auto-switch|L8:looksLikeInteractiveSession|L9:shutdown
```

## Dashboard (`dashboard/src/`)

```
APP |App.jsx|Root layout: header, plan progress, feed+status split, alerts, settings overlay
FEED|components/LiveFeed.jsx|Scrolling event list, sticky auto-scroll, bottom overlay when detached
FENT|components/FeedEntry.jsx|Single row: timestamp+icon+summary, click→DetailPane
DTLP|components/DetailPane.jsx|Expanded: tool inputs/results, usage, markdown via react-markdown
PLPR|components/PlanProgress.jsx|Horizontal pills: green=done, blue=current(pulse), gray=pending
STPN|components/StatusPanel.jsx|Health score bar, summary (narration or event fallback), module badge, flags, semantic match %
ALRT|components/AlertBar.jsx|Bottom bar: colored alert pills with icons+elapsed
SETT|components/SettingsPanel.jsx|Slide-out: config editor + session switcher
HBDG|components/HealthBadge.jsx|Color-coded health score indicator
PSTP|components/PlanStep.jsx|Individual plan step pill with status icon
WSCK|hooks/useWebSocket.js|WS connection, exponential backoff (1s→30s), send()
SRED|hooks/useSessionState.js|useReducer state machine, consolidateFeedEntry() dedup
CNST|lib/constants.js|ICON_MAP, STATUS_ICON, ALERT_COLORS, WS_MSG enum
TIME|lib/timeFormat.js|formatRelative() — ISO→"5s ago"
```

## Key Patterns

- **EventEmitter pipeline**: Watcher emits `'line'` → parser → batcher emits `'batch'` → narrator emits `'narration'`/`'analysis'`
- **Immutable state**: SessionState returns new snapshots via `getSnapshot()`, never mutates in place
- **Ring buffers**: Feed capped at `feedHistory` (default 20), health window at 10 events
- **Cooldown-retry**: Narrator disables after 5 consecutive failures, retries after 5 minutes
- **Event-based health**: Health score works without narrator using event error rate as fallback
- **Semantic module detection**: SessionState detects current module from file paths via semantic index
- **No API key needed**: Uses `claude --print --no-session-persistence --dangerously-skip-permissions`

## Data Flow

```
JSONL file → Watcher('line') → parseEvent() → extractors → Batcher('batch')
  → Narrator → summarizer.narrate()/analyze() → EventEmitter
  → WsServer.broadcast() → WebSocket → useWebSocket hook → useSessionState reducer → React
```

## Constants & Enums (src/constants.js)

- `EventType`: user, assistant, tool_use, tool_result, progress, error, system, summary
- `ProgressSubtype`: api_request, bash, edit, read, write, glob, grep, web_search
- `WsMessageType`: state, event, narration, analysis, plan, alert, config, config_update, sessions, session_switch, session_reset
- `AlertType`: DRIFT, OFF_PLAN, LOOP, UNDOCUMENTED, HIGH_IMPACT
- `AlertLevel`: info, warning, error
- `PlanStatus`: pending, active, done, skipped
- `FilterMode`: default, verbose, quiet
- `DefaultConfig`: Full default config object (cli, summarizer, session, thresholds, ui sections)

## After Modifying

- **Constants changed**: Grep for the constant name across `src/` and `dashboard/src/` — dashboard has its own `WS_MSG` mirror in `dashboard/src/lib/constants.js`
- **Event shape changed**: Update `parser.js`, `events.js`, and corresponding tests
- **WS message type added**: Update `WsMessageType` in `src/constants.js`, `WS_MSG` in `dashboard/src/lib/constants.js`, reducer in `useSessionState.js`
- **Config key added**: Update `DefaultConfig` in `src/constants.js`, `loadConfig()` in `src/config.js`, `SettingsPanel.jsx` if user-editable
- **New alert type**: Update `AlertType` enum, `ALERT_COLORS` in dashboard constants, `AlertBar.jsx` rendering

## Commands

```bash
npm test              # 184 tests, vitest
npm run test:watch    # Watch mode
npm start             # Terminal-only monitoring
npm run start:ui      # Terminal + dashboard on :7337
npm run build:dashboard  # Rebuild React dashboard

# Dashboard dev (hot reload)
cd dashboard && npm run dev
```

## Config

`ccsm.config.json` in the CCSM package directory (not project root). All optional, deep-merged with `DefaultConfig`. Only store overrides — don't duplicate defaults.

Sections: `cli` (flags), `summarizer` (batch timing, model, timeouts), `session` (paths, discovery), `thresholds` (alerts, loop detection), `ui` (port, filter mode, feed size).

## Test Files

```
test/batcher.test.js          test/parser.test.js
test/config.test.js           test/plan-extractor.test.js
test/events.test.js           test/semantic-indexer.test.js
test/formatter.test.js        test/session-discovery.test.js
test/health-calculator.test.js test/session-state.test.js
test/loop-detector.test.js    test/session-switch.test.js
test/narrator.test.js         test/summarizer.test.js
                              test/ws-server.test.js
```
