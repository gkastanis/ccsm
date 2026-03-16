import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { loadConfig, saveConfig } from "../src/config.js";

describe("config", () => {
  let dir;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ccsm-config-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  describe("loadConfig", () => {
    it("returns defaults when no config file exists", () => {
      const cfg = loadConfig(dir);
      expect(cfg.ui.port).toBe(7337);
      expect(cfg.summarizer.enabled).toBe(false);
    });

    it("merges user config with defaults", () => {
      writeFileSync(
        join(dir, "ccsm.config.json"),
        JSON.stringify({ ui: { port: 9999 } }),
      );
      const cfg = loadConfig(dir);
      expect(cfg.ui.port).toBe(9999);
      expect(cfg.ui.feedHistory).toBe(20);
    });
  });

  describe("saveConfig", () => {
    it("creates config file from scratch", () => {
      const resolved = saveConfig(dir, { ui: { port: 8080 } });
      expect(resolved.ui.port).toBe(8080);
      expect(resolved.ui.feedHistory).toBe(20);

      const onDisk = JSON.parse(
        readFileSync(join(dir, "ccsm.config.json"), "utf-8"),
      );
      expect(onDisk.ui.port).toBe(8080);
    });

    it("preserves existing keys when patching", () => {
      writeFileSync(
        join(dir, "ccsm.config.json"),
        JSON.stringify({ ui: { port: 9999 }, cli: { narrate: true } }),
      );

      const resolved = saveConfig(dir, { ui: { feedHistory: 50 } });
      expect(resolved.ui.port).toBe(9999);
      expect(resolved.ui.feedHistory).toBe(50);
      expect(resolved.cli.narrate).toBe(true);
    });

    it("returns full resolved config merged with defaults", () => {
      const resolved = saveConfig(dir, {
        thresholds: { longRunningToolSec: 60 },
      });
      expect(resolved.thresholds.longRunningToolSec).toBe(60);
      expect(resolved.thresholds.largeOutputLines).toBe(200);
      expect(resolved.summarizer.enabled).toBe(false);
    });

    it("round-trips correctly", () => {
      saveConfig(dir, { summarizer: { batchTimeSec: 30 } });
      const loaded = loadConfig(dir);
      expect(loaded.summarizer.batchTimeSec).toBe(30);
      expect(loaded.summarizer.enabled).toBe(false);
    });

    it("atomic write does not leave .tmp file", async () => {
      saveConfig(dir, { ui: { port: 1234 } });
      const { existsSync } = await import("node:fs");
      expect(existsSync(join(dir, "ccsm.config.json.tmp"))).toBe(false);
      expect(existsSync(join(dir, "ccsm.config.json"))).toBe(true);
    });
  });
});
