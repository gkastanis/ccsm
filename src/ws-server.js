import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { SessionState } from "./session-state.js";
import { WsMessageType } from "./constants.js";
import { saveConfig } from "./config.js";
import { discoverSessions } from "./session-discovery.js";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const DASHBOARD_DIR = join(__dirname, "..", "dashboard", "dist");

const MIME_TYPES = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

/**
 * WebSocket server for the CCSM dashboard.
 * Serves static dashboard/dist/ in prod and relays events via WS.
 */
export class WsServer {
  #httpServer;
  #wss;
  #sessionState;
  #port;
  #config;
  #projectRoot;
  #currentSessionPath;
  #switching = false;
  #onSessionSwitch = null;
  #statusBroadcastCounter = 0;
  #lastAlertJson = "[]";

  /**
   * @param {object} [options]
   * @param {number} [options.port=7337] Server port.
   * @param {number} [options.feedHistory=20] Max feed entries.
   * @param {number} [options.loopDetectionWrites=3] Loop detector threshold.
   * @param {number} [options.driftConfidenceMin=0.5] Drift confidence threshold.
   * @param {object} [options.config] Current resolved config.
   * @param {string} [options.projectRoot] Project root path for config file.
   * @param {string} [options.sessionPath] Current session file path.
   */
  constructor(options = {}) {
    this.#port = options.port ?? 7337;
    this.#config = options.config ?? null;
    this.#projectRoot = options.projectRoot ?? process.cwd();
    this.#currentSessionPath = options.sessionPath ?? null;
    this.#sessionState = new SessionState({
      ...options,
      semanticIndex: options.semanticIndex ?? null,
    });

    this.#httpServer = createServer((req, res) => {
      this.#handleHttp(req, res);
    });

    this.#wss = new WebSocketServer({ server: this.#httpServer });

    this.#wss.on("connection", async (ws) => {
      // Send full state on connect.
      this.#send(ws, WsMessageType.STATE, this.#sessionState.getSnapshot());

      // Send current config.
      if (this.#config) {
        this.#send(ws, WsMessageType.CONFIG, this.#config);
      }

      // Send discovered sessions.
      const sessions = await this.#discoverSessionsWithActive();
      this.#send(ws, WsMessageType.SESSIONS, sessions);

      // Listen for client messages.
      ws.on("message", (data) => {
        try {
          const msg = JSON.parse(data.toString());
          this.#handleClientMessage(ws, msg.type, msg.payload);
        } catch {
          // Ignore malformed messages.
        }
      });
    });
  }

  /**
   * Register a callback for session switches.
   * @param {(newPath: string) => Promise<void>} fn
   */
  set onSessionSwitch(fn) {
    this.#onSessionSwitch = fn;
  }

  /** Start listening. */
  start() {
    return new Promise((resolve) => {
      this.#httpServer.listen(this.#port, () => resolve());
    });
  }

  /** Stop the server. */
  stop() {
    return new Promise((resolve) => {
      this.#wss.close();
      this.#httpServer.close(resolve);
    });
  }

  /** Get the port. */
  get port() {
    return this.#port;
  }

  /**
   * Push a single event into session state and broadcast to clients.
   * Also broadcasts alert changes and periodic status updates.
   */
  pushEvent(parsedEvent) {
    this.#sessionState.pushEvent(parsedEvent);
    if (!SessionState.isNoisy(parsedEvent)) {
      this.#broadcast(WsMessageType.EVENT, parsedEvent);
    }

    // Broadcast alerts when they change.
    const alertJson = JSON.stringify(this.#sessionState.alerts);
    if (alertJson !== this.#lastAlertJson) {
      this.#lastAlertJson = alertJson;
      this.#broadcast(WsMessageType.ALERT, {
        alerts: this.#sessionState.alerts,
      });
    }

    // Broadcast status (health/module) every 10 non-noisy events.
    this.#statusBroadcastCounter++;
    if (this.#statusBroadcastCounter >= 10) {
      this.#statusBroadcastCounter = 0;
      this.#broadcast(WsMessageType.ANALYSIS, {
        healthScore: this.#sessionState.healthScore,
        semanticMatchRate: this.#sessionState.semanticMatchRate,
        currentModule: this.#sessionState.currentModule,
      });
    }
  }

  /**
   * Attach narrator to relay narration, analysis, and plan updates.
   * @param {EventEmitter} narrator - Emits 'narration', 'analysis', 'plan-updated'.
   */
  attachNarrator(narrator) {
    narrator.on("narration", (result) => {
      this.#sessionState.pushNarration(result);
      this.#broadcast(WsMessageType.NARRATION, result);
    });

    narrator.on("analysis", (result) => {
      this.#sessionState.pushAnalysis(result);
      this.#broadcast(WsMessageType.ANALYSIS, {
        ...result,
        healthScore: this.#sessionState.healthScore,
        semanticMatchRate: this.#sessionState.semanticMatchRate,
        currentModule: this.#sessionState.currentModule,
      });
      // Broadcast updated alerts.
      this.#broadcast(WsMessageType.ALERT, {
        alerts: this.#sessionState.alerts,
      });
    });

    narrator.on("plan-updated", ({ plan }) => {
      this.#sessionState.setPlan(plan);
      this.#broadcast(WsMessageType.PLAN, plan);
    });
  }

  /** Set the initial plan and broadcast to all clients. */
  setPlan(plan) {
    if (!plan) return;
    this.#sessionState.setPlan(plan);
    this.#broadcast(WsMessageType.PLAN, plan);
  }

  /**
   * Reset session state after a switch.
   * Creates fresh SessionState, updates current path, broadcasts reset.
   */
  resetSession(newPath, options = {}) {
    this.#currentSessionPath = newPath;
    this.#sessionState = new SessionState(options);
    this.#broadcast(WsMessageType.SESSION_RESET, {});
    this.#broadcast(WsMessageType.STATE, this.#sessionState.getSnapshot());
    // Broadcast updated sessions list asynchronously.
    this.#discoverSessionsWithActive().then((sessions) => {
      this.#broadcast(WsMessageType.SESSIONS, sessions);
    });
  }

  /**
   * Update stored config reference (after saveConfig).
   */
  set config(cfg) {
    this.#config = cfg;
  }

  /** Handle incoming client messages. */
  async #handleClientMessage(ws, type, payload) {
    switch (type) {
      case WsMessageType.CONFIG_UPDATE: {
        if (!payload || typeof payload !== "object") return;
        const resolved = saveConfig(undefined, payload);
        this.#config = resolved;
        this.#broadcast(WsMessageType.CONFIG, resolved);
        break;
      }

      case WsMessageType.SESSION_SWITCH: {
        const newPath = payload?.path;
        if (!newPath || typeof newPath !== "string") return;
        if (!existsSync(newPath)) {
          this.#send(ws, WsMessageType.SESSION_RESET, {
            error: "Session file not found",
          });
          return;
        }
        if (this.#switching) {
          this.#send(ws, WsMessageType.SESSION_RESET, {
            error: "Switch already in progress",
          });
          return;
        }
        if (this.#onSessionSwitch) {
          this.#switching = true;
          try {
            await this.#onSessionSwitch(newPath);
          } finally {
            this.#switching = false;
          }
        }
        break;
      }

      default:
        break;
    }
  }

  /** Discover sessions and mark the active one. */
  async #discoverSessionsWithActive() {
    try {
      const sessions = await discoverSessions("~/.claude/projects");
      return sessions.map((s) => ({
        ...s,
        active: s.path === this.#currentSessionPath,
        lastModified: s.lastModified.toISOString(),
      }));
    } catch {
      return [];
    }
  }

  /** Broadcast a message to all connected clients. */
  #broadcast(type, payload) {
    const msg = JSON.stringify({ type, payload });
    for (const ws of this.#wss.clients) {
      if (ws.readyState === ws.OPEN) {
        ws.send(msg);
      }
    }
  }

  /** Send a message to a single client. */
  #send(ws, type, payload) {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ type, payload }));
    }
  }

  /** Serve static files from dashboard/dist/. */
  #handleHttp(req, res) {
    let urlPath = req.url.split("?")[0];
    if (urlPath === "/") urlPath = "/index.html";

    const filePath = join(DASHBOARD_DIR, urlPath);

    if (!existsSync(filePath)) {
      // SPA fallback: serve index.html for non-asset routes.
      const indexPath = join(DASHBOARD_DIR, "index.html");
      if (existsSync(indexPath)) {
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(readFileSync(indexPath));
        return;
      }
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    const ext = extname(filePath);
    const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
    res.writeHead(200, { "Content-Type": contentType });
    res.end(readFileSync(filePath));
  }
}
