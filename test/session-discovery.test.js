import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { discoverSessions } from "../src/session-discovery.js";

describe("discoverSessions", () => {
  let baseDir;

  beforeEach(() => {
    baseDir = mkdtempSync(join(tmpdir(), "ccsm-discover-"));
  });

  afterEach(() => {
    rmSync(baseDir, { recursive: true, force: true });
  });

  it("returns empty array for missing directory", async () => {
    const result = await discoverSessions("/nonexistent/path");
    expect(result).toEqual([]);
  });

  it("discovers .jsonl files in project subdirectories", async () => {
    const projectDir = join(baseDir, "-home-user-myproject");
    mkdirSync(projectDir);
    writeFileSync(join(projectDir, "abc-123.jsonl"), "");

    const result = await discoverSessions(baseDir);
    expect(result).toHaveLength(1);
    expect(result[0].sessionId).toBe("abc-123");
    expect(result[0].projectName).toBe("myproject");
  });

  it("extracts title from first user message", async () => {
    const projectDir = join(baseDir, "-home-user-myproject");
    mkdirSync(projectDir);

    const lines = [
      JSON.stringify({ type: "progress", data: {} }),
      JSON.stringify({
        type: "user",
        message: {
          role: "user",
          content: "Fix the login bug in auth module",
        },
      }),
    ];
    writeFileSync(join(projectDir, "session-1.jsonl"), lines.join("\n"));

    const result = await discoverSessions(baseDir);
    expect(result[0].title).toBe("Fix the login bug in auth module");
  });

  it("truncates long titles to 80 characters", async () => {
    const projectDir = join(baseDir, "-home-user-myproject");
    mkdirSync(projectDir);

    const longText = "A".repeat(100);
    const lines = [
      JSON.stringify({
        type: "user",
        message: { role: "user", content: longText },
      }),
    ];
    writeFileSync(join(projectDir, "session-1.jsonl"), lines.join("\n"));

    const result = await discoverSessions(baseDir);
    expect(result[0].title).toHaveLength(80);
    expect(result[0].title).toMatch(/\.\.\.$/);
  });

  it("skips XML/system preamble lines in content", async () => {
    const projectDir = join(baseDir, "-home-user-myproject");
    mkdirSync(projectDir);

    const content = "<system-reminder>stuff</system-reminder>\nActual user request here";
    const lines = [
      JSON.stringify({
        type: "user",
        message: { role: "user", content },
      }),
    ];
    writeFileSync(join(projectDir, "session-1.jsonl"), lines.join("\n"));

    const result = await discoverSessions(baseDir);
    expect(result[0].title).toBe("Actual user request here");
  });

  it("returns null title for empty session files", async () => {
    const projectDir = join(baseDir, "-home-user-myproject");
    mkdirSync(projectDir);
    writeFileSync(join(projectDir, "session-1.jsonl"), "");

    const result = await discoverSessions(baseDir);
    expect(result[0].title).toBeNull();
  });

  it("returns null title when no user messages exist", async () => {
    const projectDir = join(baseDir, "-home-user-myproject");
    mkdirSync(projectDir);

    const lines = [
      JSON.stringify({ type: "progress", data: {} }),
      JSON.stringify({ type: "assistant", message: { role: "assistant", content: "Hello" } }),
    ];
    writeFileSync(join(projectDir, "session-1.jsonl"), lines.join("\n"));

    const result = await discoverSessions(baseDir);
    expect(result[0].title).toBeNull();
  });
});
