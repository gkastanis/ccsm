import { describe, it, expect, vi } from "vitest";
import { writeFileSync, unlinkSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  planCacheKey,
  parsePlanResponse,
  loadCachedPlan,
  savePlanCache,
  extractPlan,
  textFingerprint,
  scanForLatestPlanText,
} from "../src/plan-extractor.js";
import { PlanStatus } from "../src/constants.js";

describe("planCacheKey", () => {
  it("returns deterministic hash for same path", () => {
    const a = planCacheKey("/home/user/.claude/sessions/abc.jsonl");
    const b = planCacheKey("/home/user/.claude/sessions/abc.jsonl");
    expect(a).toBe(b);
  });

  it("returns different hash for different paths", () => {
    const a = planCacheKey("/path/a.jsonl");
    const b = planCacheKey("/path/b.jsonl");
    expect(a).not.toBe(b);
  });

  it("returns 16-character hex string", () => {
    const key = planCacheKey("/any/path");
    expect(key).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("parsePlanResponse", () => {
  it("parses plain JSON array", () => {
    const input = '[{"id":1,"text":"Step one"},{"id":2,"text":"Step two"}]';
    const result = parsePlanResponse(input);
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({
      id: 1,
      text: "Step one",
      status: PlanStatus.PENDING,
    });
    expect(result[1]).toEqual({
      id: 2,
      text: "Step two",
      status: PlanStatus.PENDING,
    });
  });

  it("parses fenced JSON code block", () => {
    const input =
      'Here are the steps:\n```json\n[{"id":1,"text":"Do thing"}]\n```\nDone.';
    const result = parsePlanResponse(input);
    expect(result).toHaveLength(1);
    expect(result[0].text).toBe("Do thing");
  });

  it("parses fenced code block without json tag", () => {
    const input = '```\n[{"id":1,"text":"Generic fence"}]\n```';
    const result = parsePlanResponse(input);
    expect(result).toHaveLength(1);
  });

  it("returns null for non-JSON response", () => {
    expect(parsePlanResponse("I cannot parse this task.")).toBeNull();
  });

  it("returns null for empty array", () => {
    expect(parsePlanResponse("[]")).toBeNull();
  });

  it("returns null for array of invalid objects", () => {
    expect(parsePlanResponse('[{"foo":"bar"}]')).toBeNull();
  });

  it("assigns sequential IDs when missing", () => {
    const input = '[{"text":"First"},{"text":"Second"}]';
    const result = parsePlanResponse(input);
    expect(result[0].id).toBe(1);
    expect(result[1].id).toBe(2);
  });
});

describe("extractPlan guard", () => {
  it("returns null when userText contains plan prompt fingerprint", () => {
    const loopText =
      'Return ONLY a JSON array of objects with "id" and "text" fields.\n\nTask:\nBuild a widget';
    const result = extractPlan(loopText, { claude_binary: "false" });
    expect(result).toBeNull();
  });
});

describe("plan cache round-trip", () => {
  const testPath = "/tmp/ccsm-test-session-" + Date.now() + ".jsonl";

  it("returns null for cache miss", () => {
    expect(loadCachedPlan("/nonexistent/path.jsonl")).toBeNull();
  });

  it("saves and loads plan from cache", () => {
    const plan = {
      steps: [{ id: 1, text: "Test step", status: PlanStatus.PENDING }],
      extractedAt: new Date().toISOString(),
      source: "test",
    };

    savePlanCache(testPath, plan);
    const loaded = loadCachedPlan(testPath);

    expect(loaded).not.toBeNull();
    expect(loaded.steps).toHaveLength(1);
    expect(loaded.steps[0].text).toBe("Test step");

    // Cleanup.
    try {
      unlinkSync(join(tmpdir(), `ccsm-plan-${planCacheKey(testPath)}.json`));
    } catch {
      // Ignore cleanup errors.
    }
  });

  it("invalidates cache when text fingerprint changes", () => {
    const plan = {
      steps: [{ id: 1, text: "Old plan", status: PlanStatus.PENDING }],
      extractedAt: new Date().toISOString(),
      source: "test",
    };

    savePlanCache(testPath, plan, "aaa111bbb222");
    // Same fingerprint: cache hit.
    expect(loadCachedPlan(testPath, "aaa111bbb222")).not.toBeNull();
    // Different fingerprint: cache miss.
    expect(loadCachedPlan(testPath, "ccc333ddd444")).toBeNull();
    // No fingerprint requested: cache hit (caller doesn't care).
    expect(loadCachedPlan(testPath)).not.toBeNull();

    // Old cache without fingerprint: miss when fingerprint is requested.
    savePlanCache(testPath, plan);
    expect(loadCachedPlan(testPath, "any_fingerprint")).toBeNull();
    expect(loadCachedPlan(testPath)).not.toBeNull();

    try {
      unlinkSync(join(tmpdir(), `ccsm-plan-${planCacheKey(testPath)}.json`));
    } catch {
      // Ignore cleanup errors.
    }
  });
});

describe("textFingerprint", () => {
  it("returns deterministic 12-char hex string", () => {
    const a = textFingerprint("Implement the following plan: do stuff");
    const b = textFingerprint("Implement the following plan: do stuff");
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{12}$/);
  });

  it("differs for different text", () => {
    const a = textFingerprint("plan A");
    const b = textFingerprint("plan B");
    expect(a).not.toBe(b);
  });
});

describe("scanForLatestPlanText", () => {
  it("returns null for missing file", () => {
    expect(scanForLatestPlanText("/nonexistent/file.jsonl")).toBeNull();
  });

  it("returns null when no plan markers found", () => {
    const dir = mkdtempSync(join(tmpdir(), "ccsm-scan-"));
    const file = join(dir, "test.jsonl");
    writeFileSync(
      file,
      [
        JSON.stringify({ type: "user", message: { content: "fix the bug" } }),
        JSON.stringify({ type: "user", message: { content: "add a test" } }),
      ].join("\n"),
    );

    expect(scanForLatestPlanText(file)).toBeNull();
  });

  it("returns the last plan-like user message", () => {
    const dir = mkdtempSync(join(tmpdir(), "ccsm-scan-"));
    const file = join(dir, "test.jsonl");
    writeFileSync(
      file,
      [
        JSON.stringify({
          type: "user",
          message: {
            content:
              "Implement the following plan:\n# Old Plan\n1. Do old thing",
          },
        }),
        JSON.stringify({
          type: "assistant",
          message: { content: [{ type: "text", text: "Working..." }] },
        }),
        JSON.stringify({
          type: "user",
          message: { content: "fix a typo" },
        }),
        JSON.stringify({
          type: "user",
          message: {
            content:
              "Implement the following plan:\n# New Plan\n1. Do new thing",
          },
        }),
      ].join("\n"),
    );

    const result = scanForLatestPlanText(file);
    expect(result).toContain("New Plan");
    expect(result).not.toContain("Old Plan");
  });

  it("detects context compaction markers", () => {
    const dir = mkdtempSync(join(tmpdir(), "ccsm-scan-"));
    const file = join(dir, "test.jsonl");
    writeFileSync(
      file,
      [
        JSON.stringify({
          type: "user",
          message: { content: "original task" },
        }),
        JSON.stringify({
          type: "user",
          message: {
            content:
              "This session is being continued from a previous conversation that ran out of context. Build the new feature.",
          },
        }),
      ].join("\n"),
    );

    const result = scanForLatestPlanText(file);
    expect(result).toContain("continued from a previous conversation");
  });

  it("extracts plan from ExitPlanMode tool call", () => {
    const dir = mkdtempSync(join(tmpdir(), "ccsm-scan-"));
    const file = join(dir, "test.jsonl");
    writeFileSync(
      file,
      [
        JSON.stringify({
          type: "user",
          message: { content: "Implement the following plan:\n# Old Plan" },
        }),
        JSON.stringify({
          type: "assistant",
          message: {
            content: [
              {
                type: "tool_use",
                name: "ExitPlanMode",
                id: "toolu_01",
                input: {
                  plan: "# New Plan\n1. Build the widget\n2. Add tests",
                },
              },
            ],
          },
        }),
      ].join("\n"),
    );

    const result = scanForLatestPlanText(file);
    expect(result).toContain("New Plan");
    expect(result).not.toContain("Old Plan");
  });

  it("prefers ExitPlanMode over user message markers", () => {
    const dir = mkdtempSync(join(tmpdir(), "ccsm-scan-"));
    const file = join(dir, "test.jsonl");
    writeFileSync(
      file,
      [
        JSON.stringify({
          type: "assistant",
          message: {
            content: [
              {
                type: "tool_use",
                name: "ExitPlanMode",
                id: "toolu_01",
                input: { plan: "# ExitPlan version" },
              },
            ],
          },
        }),
        JSON.stringify({
          type: "user",
          message: {
            content:
              "This session is being continued from a previous conversation. Do something.",
          },
        }),
      ].join("\n"),
    );

    const result = scanForLatestPlanText(file);
    // ExitPlanMode takes priority over compaction markers.
    expect(result).toContain("ExitPlan version");
  });
});
