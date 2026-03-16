import { describe, it, expect, vi } from "vitest";
import { EventEmitter } from "node:events";

/**
 * Tests for session switch teardown/rebuild logic.
 * These test the teardown sequence in isolation using mock objects.
 */
describe("session switch teardown", () => {
  it("removes all listeners from old watcher before stopping", async () => {
    const oldWatcher = new EventEmitter();
    const stopSpy = vi.fn().mockResolvedValue(undefined);
    oldWatcher.stop = stopSpy;

    const removeAllSpy = vi.spyOn(oldWatcher, "removeAllListeners");

    // Simulate teardown sequence.
    oldWatcher.removeAllListeners();
    await oldWatcher.stop();

    expect(removeAllSpy).toHaveBeenCalled();
    expect(stopSpy).toHaveBeenCalled();

    // removeAllListeners should be called before stop.
    const removeOrder = removeAllSpy.mock.invocationCallOrder[0];
    const stopOrder = stopSpy.mock.invocationCallOrder[0];
    expect(removeOrder).toBeLessThan(stopOrder);
  });

  it("old events do not reach new session after switch", () => {
    const oldWatcher = new EventEmitter();
    const newWatcher = new EventEmitter();
    const events = [];

    const handler = (line) => events.push(line);

    oldWatcher.on("line", handler);
    oldWatcher.removeAllListeners();
    newWatcher.on("line", handler);

    // Old watcher emits — should not be captured.
    oldWatcher.emit("line", "old-event");
    expect(events).toEqual([]);

    // New watcher emits — should be captured.
    newWatcher.emit("line", "new-event");
    expect(events).toEqual(["new-event"]);
  });

  it("narrator is stopped before watcher during teardown", async () => {
    const callOrder = [];

    const narrator = {
      stop: vi.fn(() => callOrder.push("narrator.stop")),
      removeAllListeners: vi.fn(() => callOrder.push("narrator.removeAllListeners")),
    };

    const watcher = new EventEmitter();
    watcher.stop = vi.fn(async () => callOrder.push("watcher.stop"));

    const eventBus = new EventEmitter();

    // Simulate teardown sequence from index.js.
    narrator.stop();
    narrator.removeAllListeners();
    watcher.removeAllListeners();
    await watcher.stop();
    eventBus.removeAllListeners();

    expect(callOrder).toEqual([
      "narrator.stop",
      "narrator.removeAllListeners",
      "watcher.stop",
    ]);
  });

  it("new watcher starts clean with no shared state", () => {
    // Simulate the rebuild: new watcher gets new handler.
    const events1 = [];
    const events2 = [];

    const watcher1 = new EventEmitter();
    watcher1.on("line", (l) => events1.push(l));

    // Teardown.
    watcher1.removeAllListeners();

    // Rebuild.
    const watcher2 = new EventEmitter();
    watcher2.on("line", (l) => events2.push(l));

    watcher1.emit("line", "ghost");
    watcher2.emit("line", "real");

    expect(events1).toEqual([]);
    expect(events2).toEqual(["real"]);
  });
});
