import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { EventEmitter } from "node:events";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Mock session discovery to avoid slow filesystem scans in tests.
vi.mock("../src/session-discovery.js", () => ({
  discoverSessions: vi.fn().mockResolvedValue([]),
}));

import { WsServer } from "../src/ws-server.js";

// Use a random high port to avoid conflicts.
function randomPort() {
  return 10000 + Math.floor(Math.random() * 50000);
}

describe("WsServer", () => {
  let server;
  let port;

  beforeEach(async () => {
    port = randomPort();
    server = new WsServer({ port });
    await server.start();
  });

  afterEach(async () => {
    await server.stop();
  });

  it("accepts WebSocket connections and sends state", async () => {
    const { WebSocket } = await import("ws");
    const ws = new WebSocket(`ws://localhost:${port}`);

    const msg = await new Promise((resolve) => {
      ws.on("message", (data) => {
        resolve(JSON.parse(data.toString()));
      });
    });

    expect(msg.type).toBe("state");
    expect(msg.payload).toHaveProperty("plan");
    expect(msg.payload).toHaveProperty("feed");
    expect(msg.payload).toHaveProperty("alerts");
    expect(msg.payload).toHaveProperty("healthScore");

    ws.close();
  });

  it("broadcasts events via pushEvent", async () => {
    const { WebSocket } = await import("ws");
    const ws = new WebSocket(`ws://localhost:${port}`);

    // Wait for the initial state message.
    await new Promise((resolve) => {
      ws.on("message", resolve);
    });

    // Now listen for the event broadcast.
    const eventPromise = new Promise((resolve) => {
      ws.on("message", (data) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === "event") resolve(msg);
      });
    });

    server.pushEvent({
      eventType: "test",
      summary: "Test event",
      timestamp: new Date().toISOString(),
    });

    const msg = await eventPromise;
    expect(msg.type).toBe("event");
    expect(msg.payload.summary).toBe("Test event");

    ws.close();
  });

  it("broadcasts narration from narrator", async () => {
    const narrator = new EventEmitter();
    server.attachNarrator(narrator);

    const { WebSocket } = await import("ws");
    const ws = new WebSocket(`ws://localhost:${port}`);

    await new Promise((resolve) => {
      ws.on("message", resolve);
    });

    const narrationPromise = new Promise((resolve) => {
      ws.on("message", (data) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === "narration") resolve(msg);
      });
    });

    narrator.emit("narration", { narration: "Working on tests" });

    const msg = await narrationPromise;
    expect(msg.payload.narration).toBe("Working on tests");

    ws.close();
  });

  it("new client receives state catchup on connect", async () => {
    const narrator = new EventEmitter();
    server.attachNarrator(narrator);

    // Push events before client connects.
    server.pushEvent({
      eventType: "e1",
      timestamp: new Date().toISOString(),
    });
    narrator.emit("narration", { narration: "First narration" });

    const { WebSocket } = await import("ws");
    const ws = new WebSocket(`ws://localhost:${port}`);

    const msg = await new Promise((resolve) => {
      ws.on("message", (data) => {
        resolve(JSON.parse(data.toString()));
      });
    });

    expect(msg.type).toBe("state");
    // Feed should contain the events pushed before this client connected.
    expect(msg.payload.feed.length).toBeGreaterThan(0);

    ws.close();
  });
});

describe("WsServer config/session handling", () => {
  let server;
  let port;
  let tmpDir;

  beforeEach(async () => {
    port = randomPort();
    tmpDir = mkdtempSync(join(tmpdir(), "ccsm-ws-"));
    server = new WsServer({
      port,
      config: { ui: { port: 7337 } },
      projectRoot: tmpDir,
    });
    await server.start();
  });

  afterEach(async () => {
    await server.stop();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("sends CONFIG on connect when config provided", async () => {
    const { WebSocket } = await import("ws");
    const ws = new WebSocket(`ws://localhost:${port}`);

    const messages = [];
    await new Promise((resolve) => {
      ws.on("message", (data) => {
        messages.push(JSON.parse(data.toString()));
        // Wait for state + config + sessions.
        if (messages.length >= 3) resolve();
      });
      setTimeout(resolve, 1000);
    });

    const configMsg = messages.find((m) => m.type === "config");
    expect(configMsg).toBeDefined();
    expect(configMsg.payload.ui.port).toBe(7337);

    ws.close();
  });

  it("sends SESSIONS on connect", async () => {
    const { WebSocket } = await import("ws");
    const ws = new WebSocket(`ws://localhost:${port}`);

    const messages = [];
    await new Promise((resolve) => {
      ws.on("message", (data) => {
        messages.push(JSON.parse(data.toString()));
        if (messages.find((m) => m.type === "sessions")) resolve();
      });
      // Session discovery reads file headers for titles, allow extra time.
      setTimeout(resolve, 5000);
    });

    const sessionsMsg = messages.find((m) => m.type === "sessions");
    expect(sessionsMsg).toBeDefined();
    expect(Array.isArray(sessionsMsg.payload)).toBe(true);

    ws.close();
  });

  it("handles CONFIG_UPDATE and broadcasts new config", async () => {
    const { WebSocket } = await import("ws");
    const ws = new WebSocket(`ws://localhost:${port}`);

    // Drain initial messages.
    await new Promise((resolve) => {
      let count = 0;
      ws.on("message", () => {
        count++;
        if (count >= 3) resolve();
      });
      setTimeout(resolve, 1000);
    });

    const configPromise = new Promise((resolve) => {
      ws.on("message", (data) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === "config") resolve(msg);
      });
    });

    // Send config update.
    ws.send(
      JSON.stringify({
        type: "config_update",
        payload: { ui: { port: 9999 } },
      }),
    );

    const msg = await configPromise;
    expect(msg.payload.ui.port).toBe(9999);

    ws.close();
  });

  it("calls onSessionSwitch callback for SESSION_SWITCH", async () => {
    // Create a fake session file.
    const sessionFile = join(tmpDir, "test-session.jsonl");
    writeFileSync(sessionFile, "");

    const switchCallback = vi.fn().mockResolvedValue(undefined);
    server.onSessionSwitch = switchCallback;

    const { WebSocket } = await import("ws");
    const ws = new WebSocket(`ws://localhost:${port}`);

    // Drain initial messages.
    await new Promise((resolve) => {
      let count = 0;
      ws.on("message", () => {
        count++;
        if (count >= 3) resolve();
      });
      setTimeout(resolve, 1000);
    });

    ws.send(
      JSON.stringify({
        type: "session_switch",
        payload: { path: sessionFile },
      }),
    );

    // Wait for callback to be invoked.
    await vi.waitFor(() => {
      expect(switchCallback).toHaveBeenCalledWith(sessionFile);
    });

    ws.close();
  });

  it("rejects concurrent session switches", async () => {
    const sessionFile = join(tmpDir, "test-session.jsonl");
    writeFileSync(sessionFile, "");

    // Slow callback to simulate in-progress switch.
    let resolveSwitch;
    const switchCallback = vi.fn().mockImplementation(
      () =>
        new Promise((r) => {
          resolveSwitch = r;
        }),
    );
    server.onSessionSwitch = switchCallback;

    const { WebSocket } = await import("ws");
    const ws = new WebSocket(`ws://localhost:${port}`);

    // Drain initial messages.
    await new Promise((resolve) => {
      let count = 0;
      ws.on("message", () => {
        count++;
        if (count >= 3) resolve();
      });
      setTimeout(resolve, 1000);
    });

    const resetMessages = [];
    ws.on("message", (data) => {
      const msg = JSON.parse(data.toString());
      if (msg.type === "session_reset") resetMessages.push(msg);
    });

    // First switch — will block.
    ws.send(
      JSON.stringify({
        type: "session_switch",
        payload: { path: sessionFile },
      }),
    );

    // Wait for callback to be called.
    await vi.waitFor(() => {
      expect(switchCallback).toHaveBeenCalledTimes(1);
    });

    // Second switch — should be rejected.
    ws.send(
      JSON.stringify({
        type: "session_switch",
        payload: { path: sessionFile },
      }),
    );

    await new Promise((r) => setTimeout(r, 100));

    // Only called once (second was rejected).
    expect(switchCallback).toHaveBeenCalledTimes(1);

    // Should get a rejection response.
    const rejection = resetMessages.find((m) => m.payload?.error);
    expect(rejection).toBeDefined();
    expect(rejection.payload.error).toMatch(/already in progress/i);

    // Resolve the first switch.
    resolveSwitch();

    ws.close();
  });

  it("resetSession broadcasts SESSION_RESET and fresh STATE", async () => {
    const { WebSocket } = await import("ws");
    const ws = new WebSocket(`ws://localhost:${port}`);

    // Drain initial messages.
    await new Promise((resolve) => {
      let count = 0;
      ws.on("message", () => {
        count++;
        if (count >= 3) resolve();
      });
      setTimeout(resolve, 1000);
    });

    const messages = [];
    ws.on("message", (data) => {
      messages.push(JSON.parse(data.toString()));
    });

    server.resetSession("/fake/new-session.jsonl");

    await new Promise((r) => setTimeout(r, 200));

    const resetMsg = messages.find((m) => m.type === "session_reset");
    expect(resetMsg).toBeDefined();

    const stateMsg = messages.find((m) => m.type === "state");
    expect(stateMsg).toBeDefined();
    expect(stateMsg.payload.feed).toEqual([]);
    expect(stateMsg.payload.plan).toBeNull();

    ws.close();
  });
});
